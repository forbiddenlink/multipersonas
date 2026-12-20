import { assertSomePersonaRan } from "./run-outcome.js";
import * as os from "node:os";
import * as path from "node:path";
import * as fs from "node:fs";
import * as Sentry from "@sentry/node";
import { scrubEvent } from "personaudit/security/sentry-scrub";
import { type SupabaseClient } from "@supabase/supabase-js";
import { type TestResult } from "personaudit/orchestrator";
import type { gradeScan } from "personaudit/grader";
import {
  assertScanIsolation, createScanOutputDir, runJobProcess, ScanCleanupError, scanIsolationFromEnv, type ScanIsolation,
} from "./job-process.js";
import { readScanArtifact } from "./scan-artifact.js";
import { killSwitchEnabled, positiveEnvInt } from "./config.js";
import { runPollingLoop, type ClaimOutcome } from "./polling.js";
import { notifyGradeFinished } from "./grade-notify.js";
import {
  GRADE_PERSONA_ID, gradePersonaPlan, summarizeGradePersona, type GradePersonaSummary,
} from "./grade-persona.js";
import { persistGradeResult, saveHistoryRun, withRunId, writeJobState } from "./job-write.js";
import { createWorkerClient } from "./database.js";
import { clampFindingCategory, clampSeverity } from "personaudit/domain/vocab";

// --- config ---------------------------------------------------------------
// The worker runs personas against URLs strangers supply via POST /api/audit, so
// it must never execute an irreversible "Place Order" / "Confirm Payment" /
// "Delete Account" click on someone else's live site. The engine's action guard is
// opt-in/off-by-default for the CLI (operator owns the target); force it on here so
// the hosted path is safe by construction, regardless of deploy env. The hosted
// worker must not allow a deployment variable to disable this safeguard. See
// src/security/action-guard.ts and src/agent/orchestrator.ts.
process.env.MP_BLOCK_DESTRUCTIVE_ACTIONS = "1";
process.env.AUDIT_REQUIRE_EGRESS_PROXY = "1";

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const POLL_MS = positiveEnvInt(process.env.WORKER_POLL_MS, 3000);
// Only consecutive empty claims back off. Never pause the worker or slow busy drain.
// Setting the maximum equal to POLL_MS restores the fixed polling cadence.
const IDLE_POLL_MAX_MS = Math.max(POLL_MS, positiveEnvInt(process.env.WORKER_IDLE_POLL_MAX_MS, 15_000));
// In-process cap on a single run. A hung Playwright navigation must not freeze the
// whole (single-worker) queue. Terminate the scan process tree before marking
// the job failed or acknowledging completion.
const JOB_TIMEOUT_MS = positiveEnvInt(process.env.WORKER_JOB_TIMEOUT_SECONDS, 300) * 1000;
// The optional free-grade persona walk runs after the grade is already saved, so this only
// bounds how long it can hold the worker; it can never fail or delay the grade itself.
const GRADE_PERSONA_TIMEOUT_MS = positiveEnvInt(process.env.WORKER_GRADE_PERSONA_TIMEOUT_SECONDS, 120) * 1000;
// Backstop for a CRASHED worker (where the in-process timeout never fires): the reaper
// only touches jobs stuck well past the in-process cap, so it never races a run the
// worker is itself about to time out.
const REAP_AFTER_SECONDS = positiveEnvInt(process.env.WORKER_REAP_AFTER_SECONDS, 600);
const MAX_ATTEMPTS = positiveEnvInt(process.env.WORKER_MAX_ATTEMPTS, 3);
// Reap independently of queue idleness: a continuously busy worker must still
// recover jobs a crashed sibling left behind.
const REAP_INTERVAL_MS = positiveEnvInt(process.env.WORKER_REAP_INTERVAL_SECONDS, 60) * 1000;
// Optional alert sink (Slack-compatible incoming webhook) — a lightweight paging path
// alongside Sentry. No-op when unset.
const ALERT_WEBHOOK = process.env.WORKER_ALERT_WEBHOOK;

// Error tracking. No-op until SENTRY_DSN is set on the host, so this ships safely disabled.
// Use the same error-event scrubber as the web app.
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.RAILWAY_ENVIRONMENT_NAME ?? process.env.NODE_ENV ?? "production",
    release: process.env.RAILWAY_GIT_COMMIT_SHA,
    tracesSampleRate: 0.1,
    beforeSend: (event) => scrubEvent(event),
  });
}

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error(
    "[worker] SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required. Exiting.",
  );
  process.exit(1);
}

// SEC-001: scans (and their Chromium) run as a separate uid that cannot read this process's
// environment or memory, where the service-role key lives. The image entrypoint configures it
// and requires it; prove the split on this host before claiming any work.
function loadScanIsolation(): ScanIsolation | null {
  try {
    const isolation = scanIsolationFromEnv();
    if (isolation) {
      assertScanIsolation(isolation);
      console.log(`[worker] scans run as uid ${isolation.uid}, isolated from the worker's credentials`);
    }
    return isolation;
  } catch (e) {
    console.error(`[worker] ${e instanceof Error ? e.message : String(e)}. Exiting.`);
    process.exit(1);
  }
}

const SCAN_ISOLATION = loadScanIsolation();

const supabase: SupabaseClient = createWorkerClient(SUPABASE_URL, SERVICE_KEY);

async function logWorkerEvent(
  job: Pick<AuditJob, "id" | "kind" | "project_id" | "user_id">,
  action: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await supabase.from("audit_events").insert({
    actor_user_id: job.user_id,
    action,
    resource_type: "audit_job",
    resource_id: job.id,
    metadata: {
      kind: job.kind,
      projectId: job.project_id,
      ...metadata,
    },
  });
  if (error) console.error(`[worker] audit event failed for ${job.id}: ${error.message}`);
}

// --- types (local; the job row + the client-facing response shape) ---------
interface AuditJob {
  task_definition?: unknown;
  id: string;
  user_id: string | null;
  url: string;
  persona_ids: string[];
  status: string;
  project_id: string | null;
  reserved_calls: number;
  kind: string;
  caller_key: string | null;
  attempts?: number;
}

/** Send an alert to WORKER_ALERT_WEBHOOK if configured. Best-effort and never throws —
 * an alert-path failure must not take down the worker. */
async function notify(text: string): Promise<void> {
  if (!ALERT_WEBHOOK) return;
  try {
    await fetch(ALERT_WEBHOOK, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `[personaudit worker] ${text}` }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (e) {
    console.error("[worker] alert webhook failed:", e instanceof Error ? e.message : e);
  }
}

/**
 * Stable message safe to return on public capability URLs (grade token / job poll).
 * Full exception text is logged + sent to Sentry; never write paths/DNS details to the DB.
 */
function publicJobError(e: unknown): string {
  const message = e instanceof Error ? e.message : "";
  if (/exceeded \d+ms/i.test(message) || /timed? ?out/i.test(message)) {
    return "The scan timed out. Try again, or try a smaller site.";
  }
  if (/no valid personas/i.test(message)) {
    return "No valid personas were configured for this audit.";
  }
  return "The scan failed. Please try again.";
}

// Graceful shutdown: on a container redeploy (SIGTERM) or Ctrl-C (SIGINT), stop
// claiming new work and let the current job finish (or hit its timeout) rather than
// being SIGKILLed mid-run and stranded. The reaper covers a hard kill.
const shutdown = new AbortController();
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    if (shutdown.signal.aborted) return;
    shutdown.abort();
    console.log(`[worker] ${sig} received — finishing current job, then exiting.`);
  });
}

// Last-resort crash handlers. The job and loop try/catch blocks report their own
// failures, but a throw or rejected promise OUTSIDE them (module init, a stray timer,
// an unawaited promise) would otherwise vanish with no Sentry signal. Capture, alert,
// flush, then exit so the process manager restarts a clean worker instead of one left
// in a half-dead state.
const onFatal = (evt: string) => (err: unknown) => {
  const detail = err instanceof Error ? err.message : String(err);
  console.error(`[worker] ${evt}:`, detail);
  Sentry.captureException(err, { tags: { fatal: evt } });
  void (async () => {
    try {
      await notify(`worker ${evt}: ${detail}`);
      await Sentry.flush(2000);
    } finally {
      process.exit(1);
    }
  })();
};
process.on("uncaughtException", onFatal("uncaughtException"));
process.on("unhandledRejection", onFatal("unhandledRejection"));

/** Build the client-facing response (no file paths), mirroring the old inline route. */
function toResponse(result: TestResult) {
  return {
    url: result.url,
    task: result.task ?? null,
    scanCoverage: result.scanCoverage ?? null,
    taskOutcomes: result.task ? result.personas.map((pr) => ({
      personaId: pr.persona.id,
      evidence: pr.agentResult.taskEvidence ?? { status: "inconclusive" as const, pageUrl: result.url, stepIndex: null },
    })) : [],
    taskSuccess: result.taskSuccess,
    personas: result.personas.map((pr) => ({
      id: pr.persona.id,
      name: pr.persona.name,
      description: pr.persona.description,
      scanCoverage: pr.agentResult.scanCoverage ?? null,
      goalCompleted: pr.agentResult.goalCompleted,
      totalSteps: pr.agentResult.totalSteps,
      statesReached: pr.agentResult.pagesVisited.length,
      findings: pr.agentResult.findings.map((f) => ({
        severity: f.severity,
        category: f.category,
        title: f.title,
        description: f.description,
        recommendation: f.recommendation,
        location: f.pageUrl,
      })),
    })),
    axeFindings: result.axeFindings.map((f) => ({
      severity: f.severity,
      title: f.title,
      description: f.description,
      recommendation: f.recommendation,
      // seenOn holds every state the defect was de-duped across; fall back to
      // pageUrl for the (rare) finding that never went through that grouping.
      location: f.seenOn && f.seenOn.length > 0 ? f.seenOn.join(", ") : f.pageUrl,
      // Carried for the Report export (VPAT-lite): the axe rule id + its WCAG tags
      // let the report cite success criteria. null for the odd finding lacking them.
      ruleId: f.ruleId ?? null,
      wcagTags: f.wcagTags ?? null,
      // CSS selector — same identity key the CLI baseline gate uses (ruleId|target).
      target: f.target ?? null,
    })),
    conflicts: result.conflicts.map((c) => ({
      description: c.description,
      suggestion: c.suggestion,
    })),
  };
}

type AuditResponse = ReturnType<typeof toResponse>;

/** Persist history for a signed-in user's job: one test_run + its findings, with the
 * axe-vs-persona source split. A run is only completed after every finding is durable;
 * otherwise a missing write could be mistaken for a clean audit.
 * `projectId` links the run to a project when the audit was queued from one — see
 * app/api/audit/route.ts, which verifies ownership before it ever reaches a job row. */
async function persistHistory(
  userId: string,
  audit: AuditResponse,
  projectId?: string | null,
): Promise<string> {
  const now = new Date().toISOString();
  const { data: run, error } = await supabase
    .from("test_runs")
    .insert({
      user_id: userId,
      project_id: projectId ?? null,
      url: audit.url,
      task_definition: audit.task,
      task_outcomes: audit.taskOutcomes,
      scan_coverage: audit.scanCoverage,
      status: "running",
      task_success_achieved: audit.taskSuccess.achieved,
      task_success_total: audit.taskSuccess.total,
      persona_ids: audit.personas.map((p) => p.id),
      started_at: now,
      completed_at: null,
    })
    .select("id")
    .single();

  if (error || !run) {
    throw new Error(`History run persistence failed: ${error?.message ?? "no row returned"}`);
  }

  // `location` already carries the specific page each finding was seen on (see
  // toResponse: axe's seenOn/pageUrl and persona's pageUrl) — falling back to the
  // top-level audit URL here collapsed every finding onto the entry page.
  const rows = [
    ...audit.axeFindings.map((f) => ({
      test_run_id: run.id,
      persona_id: "axe",
      source: "axe",
      severity: clampSeverity(f.severity),
      category: "accessibility",
      title: f.title,
      description: f.description,
      recommendation: f.recommendation,
      page_url: f.location || audit.url,
      rule_id: f.ruleId,
      wcag_tags: f.wcagTags,
      target: f.target,
    })),
    ...audit.personas.flatMap((p) =>
      p.findings.map((f) => ({
        test_run_id: run.id,
        persona_id: p.id,
        source: "persona",
        severity: clampSeverity(f.severity),
        category: clampFindingCategory(f.category),
        title: f.title,
        description: f.description,
        recommendation: f.recommendation,
        page_url: f.location || audit.url,
      })),
    ),
  ];
  await saveHistoryRun(supabase, run.id, rows);

  return run.id;
}

/** Persist the persona walk for Persona Replay Theater: upload each step's screenshot to
 * the private `journeys` bucket and write one journey_steps row per (persona, step). The
 * screenshot + the persona's inner-monologue reasoning are what make the run replayable.
 *
 * Best-effort — a failure here (bucket/table not yet created, a missing frame) is logged,
 * never fatal to the job. Worker scans are UNAUTHENTICATED, so every frame is of a PUBLIC
 * page; behind-login capture stays opt-in + private when it lands (see migration 014). */
async function persistJourney(runId: string, result: TestResult, outputDir: string): Promise<void> {
  for (const pr of result.personas) {
    for (const s of pr.agentResult.steps) {
      const nnn = String(s.step).padStart(3, "0");
      let screenshotPath: string | null = null;

      // Upload the frame if it is still on disk (the run's tmp dir is cleaned right after).
      // The path comes from the untrusted scan, so only a regular file inside outputDir is read.
      const bytes = s.screenshotPath ? readScanArtifact(outputDir, s.screenshotPath) : null;
      if (bytes) {
        const objectPath = `${runId}/${pr.persona.id}/step-${nnn}.png`;
        try {
          const { error: upErr } = await supabase.storage
            .from("journeys")
            .upload(objectPath, bytes, { contentType: "image/png", upsert: true });
          if (upErr) {
            console.error(`[worker] journey: upload ${objectPath} failed: ${upErr.message}`);
          } else {
            screenshotPath = objectPath;
          }
        } catch (e) {
          console.error(
            `[worker] journey: read/upload ${objectPath} failed:`,
            e instanceof Error ? e.message : e,
          );
        }
      }

      const { error: rowErr } = await supabase.from("journey_steps").upsert(
        {
          test_run_id: runId,
          persona_id: pr.persona.id,
          step: s.step,
          action: s.action,
          detail: s.detail || null,
          reasoning: s.reasoning ?? null,
          goal_completed: pr.agentResult.goalCompleted,
          page_url: s.pageUrl || null,
          screenshot_path: screenshotPath,
          ts: new Date(s.timestamp).toISOString(),
        },
        { onConflict: "test_run_id,persona_id,step" },
      );
      if (rowErr) {
        console.error(`[worker] journey: step insert failed (${runId}): ${rowErr.message}`);
        // A row failure usually means the migration isn't applied yet — stop hammering.
        return;
      }
    }
  }
}

/** Take one slot from the shared daily counter for persona-included grades. false = cap hit. */
async function consumeGradePersonaSlot(cap: number): Promise<boolean> {
  const { data, error } = await supabase.rpc("consume_rate_limit", {
    p_key: "grade-persona:daily",
    p_max: cap,
    p_window_seconds: 24 * 60 * 60,
  });
  if (error) throw new Error(`persona cap check failed: ${error.message}`);
  return data === true;
}

/**
 * Optional free-grade persona walk. Runs after the grade is saved and never throws (except
 * ScanCleanupError, which the worker treats as fatal everywhere). Writes the outcome into
 * audit_jobs.result.persona; the grade letter, score and report are not touched.
 * Frames are of a PUBLIC page (unauthenticated scan); only the stuck frame is kept.
 */
async function runGradePersona(job: AuditJob, base: Record<string, unknown>): Promise<void> {
  const startedAt = new Date().toISOString();
  let persona: Record<string, unknown>;
  let tmpDir: string | undefined;
  try {
    const outputDir = createScanOutputDir(path.join(os.tmpdir(), `mp-gradepersona-${job.id}-`), SCAN_ISOLATION);
    tmpDir = outputDir;
    const result = await runJobProcess<TestResult>(
      new URL("./scan-process.ts", import.meta.url),
      { kind: "grade-persona", url: job.url, persona_ids: [GRADE_PERSONA_ID], outputDir }, GRADE_PERSONA_TIMEOUT_MS, SCAN_ISOLATION,
    );
    const pr = result.personas[0];
    if (!pr) throw new Error("grade persona returned no result");
    // The engine reports a failed walk as a partial result, not a throw. Log why, or a
    // 0-step "inconclusive" walk is impossible to diagnose from the worker logs.
    const executionFailures = pr.agentResult.scanCoverage?.executionFailures ?? [];
    for (const f of executionFailures) {
      console.error(`[worker] grade persona execution failure ${job.id}: ${f.error.slice(0, 300)}`);
    }
    const summary: GradePersonaSummary = summarizeGradePersona({
      goalCompleted: pr.agentResult.goalCompleted,
      executionFailed: executionFailures.length > 0,
      totalSteps: pr.agentResult.totalSteps,
      steps: pr.agentResult.steps,
    });

    let stuckScreenshotPath: string | null = null;
    if (summary.stuckStep) {
      const bytes = readScanArtifact(outputDir, summary.stuckStep.screenshotPath);
      if (bytes) {
        const objectPath = `grade/${job.id}/stuck.png`;
        const { error: upErr } = await supabase.storage
          .from("journeys")
          .upload(objectPath, bytes, { contentType: "image/png", upsert: true });
        if (upErr) console.error(`[worker] grade persona: upload failed (${job.id}): ${upErr.message}`);
        else stuckScreenshotPath = objectPath;
      }
    }
    persona = {
      status: "completed",
      startedAt,
      finishedAt: new Date().toISOString(),
      personaGoals: pr.persona.goals,
      outcome: summary.outcome,
      totalSteps: summary.totalSteps,
      quotes: summary.quotes,
      stuckScreenshotPath,
      stuckPageUrl: summary.stuckStep?.pageUrl ?? null,
    };
  } catch (e) {
    if (e instanceof ScanCleanupError) throw e;
    Sentry.captureException(e, { level: "warning", tags: { jobId: job.id, kind: "grade-persona" } });
    console.error(`[worker] grade persona failed ${job.id}:`, e instanceof Error ? e.message : e);
    persona = { status: "failed", startedAt, finishedAt: new Date().toISOString() };
  } finally {
    try {
      if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
  try {
    const { error } = await supabase
      .from("audit_jobs")
      .update({ result: { ...base, persona } })
      .eq("id", job.id).eq("status", "completed");
    if (error) console.error(`[worker] grade persona save failed (${job.id}): ${error.message}`);
  } catch (e) {
    console.error(`[worker] grade persona save failed (${job.id}):`, e instanceof Error ? e.message : e);
  }
}

let killSwitchLogged = false;
async function claimAndRun(): Promise<ClaimOutcome> {
  // Kill switch: leave queued jobs untouched (they run once the switch is off).
  if (killSwitchEnabled()) {
    if (!killSwitchLogged) console.log("[worker] AUDIT_KILL_SWITCH is on; not claiming jobs.");
    killSwitchLogged = true;
    return "retry";
  }
  killSwitchLogged = false;
  const { data: job, error } = await supabase.rpc("claim_audit_job");
  if (error) {
    console.error("[worker] claim failed:", error.message);
    return "retry";
  }
  const claimed = job as AuditJob | null;
  if (!claimed || !claimed.id) return "empty"; // empty queue

  console.log(`[worker] claimed ${claimed.id} — ${claimed.url}`);
  await logWorkerEvent(claimed, "audit_job.claimed", { attempt: claimed.attempts });

  // Public grader jobs (kind='grade') are axe-only: no personas, no model spend,
  // no session, results to the public grader_scans row. Handled inline then done.
  if (claimed.kind === "grade") {
    // Set only when the flag is on, the daily cap allowed it, and the grade itself saved.
    let personaBase: Record<string, unknown> | null = null;
    try {
      const result = await runJobProcess<Awaited<ReturnType<typeof gradeScan>>>(
        new URL("./scan-process.ts", import.meta.url),
        { kind: claimed.kind, url: claimed.url, persona_ids: claimed.persona_ids }, JOB_TIMEOUT_MS, SCAN_ISOLATION,
      );
      // On by default; GRADE_PERSONA_ENABLED=0 opts out. When on, mark the walk as running in the same
      // write that completes the grade, so the page can show it as pending without a second state.
      const personaPlan = await gradePersonaPlan(process.env, consumeGradePersonaSlot);
      const stored = personaPlan === "run"
        ? { ...result, persona: { status: "running", startedAt: new Date().toISOString() } }
        : { ...result, persona: { status: "unavailable" } };
      await persistGradeResult(supabase, claimed.id, stored);
      await logWorkerEvent(claimed, "audit_job.completed", { pagesVisited: result.pagesVisited.length });
      console.log(`[worker] graded ${claimed.id}`);
      await notifyGradeFinished(supabase, claimed.id);
      if (personaPlan === "run") personaBase = { ...stored };
    } catch (e) {
      if (e instanceof ScanCleanupError) throw e;
      const detail = e instanceof Error ? e.message : "Unknown error";
      const publicMsg = publicJobError(e);
      await writeJobState(supabase
        .from("grader_scans")
        .update({ status: "failed", error: publicMsg })
        .eq("job_id", claimed.id).select("token").single());
      await writeJobState(supabase
        .from("audit_jobs")
        .update({ status: "failed", error: publicMsg, completed_at: new Date().toISOString() })
        .eq("id", claimed.id).select("id").single());
      await logWorkerEvent(claimed, "audit_job.failed", { error: publicMsg });
      Sentry.captureException(e, { tags: { jobId: claimed.id, kind: "grade" } });
      console.error(`[worker] grade failed ${claimed.id}: ${detail}`);
      await notify(`grade ${claimed.id} failed: ${detail}`);
      await notifyGradeFinished(supabase, claimed.id);
    }
    // After the grade is saved and announced: a persona failure or timeout cannot fail it.
    if (personaBase) await runGradePersona(claimed, personaBase);
    return "ran"; // grade jobs reserve no spend — no releaseReservation needed
  }

  let tmpDir: string | undefined;

  try {
    const outputDir = createScanOutputDir(path.join(os.tmpdir(), `mp-worker-${claimed.id}-`), SCAN_ISOLATION);
    tmpDir = outputDir;
    const result = await runJobProcess<TestResult>(
      new URL("./scan-process.ts", import.meta.url), { kind: claimed.kind, url: claimed.url, persona_ids: claimed.persona_ids, task_definition: claimed.task_definition, outputDir }, JOB_TIMEOUT_MS, SCAN_ISOLATION,
    );
    // Every persona broke before a step (bad key, no credits, model outage). Saving that
    // as a completed "0/N achieved" run tells a paying user their site failed every task
    // and raises nothing. Fail the job so it lands in Sentry and the failure notifier.
    assertSomePersonaRan(result.taskSuccess);
    const response = toResponse(result);

    let runId: string | null = null;
    if (claimed.user_id) {
      runId = await persistHistory(claimed.user_id, response, claimed.project_id);
      // Replay Theater: persist the walk while the screenshots are still on disk (the
      // finally block wipes tmpDir). Best-effort; `result` carries the per-step records.
      await persistJourney(runId, result, outputDir);
    }

    await writeJobState(supabase
      .from("audit_jobs")
      .update({ status: "completed", result: withRunId(response, runId), completed_at: new Date().toISOString() })
      .eq("id", claimed.id).select("id").single());
    await logWorkerEvent(claimed, "audit_job.completed", {
      personas: result.personas.length,
      findings:
        response.axeFindings.length + response.personas.reduce((n, p) => n + p.findings.length, 0),
    });
    console.log(`[worker] completed ${claimed.id}`);
  } catch (e) {
    if (e instanceof ScanCleanupError) throw e;
    const detail = e instanceof Error ? e.message : "Unknown error";
    const publicMsg = publicJobError(e);
    await writeJobState(supabase
      .from("audit_jobs")
      .update({ status: "failed", error: publicMsg, completed_at: new Date().toISOString() })
      .eq("id", claimed.id).select("id").single());
    // Claimed work may already have consumed model calls. Keep its reservation:
    // refunding failures would let retries evade the daily spend limit.
    await logWorkerEvent(claimed, "audit_job.failed", { error: publicMsg });
    Sentry.captureException(e, { tags: { jobId: claimed.id } });
    console.error(`[worker] failed ${claimed.id}: ${detail}`);
    await notify(`job ${claimed.id} failed: ${detail}`);
  } finally {
    try {
      if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
  return "ran";
}

/** Requeue/dead-letter jobs a crashed worker left stuck in 'running' (P0 #2). */
async function reapStaleJobs(): Promise<void> {
  const { data, error } = await supabase.rpc("reap_stale_audit_jobs", {
    p_timeout_seconds: REAP_AFTER_SECONDS,
    p_max_attempts: MAX_ATTEMPTS,
  });
  if (error) {
    console.error(`[worker] reap failed: ${error.message}`);
    Sentry.captureException(error, { tags: { operation: "reap_stale_audit_jobs" } });
    await notify(`reap failed: ${error.message}`);
  } else if (typeof data === "number" && data > 0) {
    console.log(`[worker] reaped ${data} stale job(s)`);
    Sentry.captureMessage("Reaped stale audit jobs", {
      level: "warning",
      tags: { operation: "reap_stale_audit_jobs" },
      extra: { count: data },
    });
    await notify(`reaped ${data} stale job(s)`);
  }
}

async function loop(): Promise<void> {
  console.log(`[worker] started; idle polling ${POLL_MS}-${IDLE_POLL_MAX_MS}ms, busy queue drains immediately`);
  await runPollingLoop({
    pollMs: POLL_MS,
    idlePollMaxMs: IDLE_POLL_MAX_MS,
    reapIntervalMs: REAP_INTERVAL_MS,
    signal: shutdown.signal,
    reapStaleJobs,
    claimAndRun,
    onError: async (e) => {
      if (e instanceof ScanCleanupError) {
        onFatal("scan cleanup")(e);
        await new Promise<never>(() => {}); // Exit before claiming more work.
      }
      const msg = e instanceof Error ? e.message : String(e);
      Sentry.captureException(e);
      console.error("[worker] loop error:", msg);
      await notify(`loop error: ${msg}`);
    },
  });
  console.log("[worker] stopped.");
  process.exit(0);
}

void loop();
