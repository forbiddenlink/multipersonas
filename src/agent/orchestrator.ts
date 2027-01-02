import { taskDefinitionSchema, personaForTask, type TaskDefinition } from "../tasks/definition.js";
import * as fs from "fs";
import * as path from "path";
import type { Persona } from "../personas/types.js";
import { runPersonaAgent, PersonaAgentError, type ScanCoverage, type AgentResult, type Finding } from "./engine.js";
import { mergeAxeFindings } from "./axe-scan.js";
import { runErrored } from "./run-errored.js";
import { generateMarkdownReport, type PersonaReport } from "../report/generator.js";
import { assertUrlAllowed } from "../security/url-guard.js";
import { resolveBlockDestructiveActions } from "../security/action-guard.js";

// --- Types ---

export interface TestOptions {
  task?: TaskDefinition;
  url: string;
  personas: Persona[];
  outputDir: string;
  parallel?: boolean;
  onProgress?: (event: ProgressEvent) => void;
  runAxe?: boolean;
  /**
   * Permit private/loopback targets. The CLI sets this from --allow-private so
   * you can scan your own localhost/staging. The hosted service must never set it.
   */
  allowPrivate?: boolean;
  /** Path to a saved session, so personas audit the app instead of its login page. */
  sessionFile?: string;
  /**
   * Refuse irreversible clicks (place order, pay, delete account). Off by
   * default so validated task-success runs are unchanged; the CLI sets it from
   * --block-destructive-actions when pointing at a real site. See
   * src/security/action-guard.ts.
   */
  blockDestructiveActions?: boolean;
}

export interface ProgressEvent {
  type: "axe_start" | "axe_complete" | "persona_start" | "persona_complete" | "report_start" | "report_complete";
  persona?: string;
  message: string;
}

export interface TestResult {
  scanCoverage?: ScanCoverage;
  task?: TaskDefinition;
  url: string;
  date: string;
  /** How many personas achieved their goal. The headline number. */
  taskSuccess: TaskSuccess;
  personas: PersonaTestResult[];
  /** Every distinct axe defect, merged across all states all personas reached. */
  axeFindings: Finding[];
  conflicts: PersonaConflict[];
  reportPath: string;
}

export interface PersonaTestResult {
  persona: Persona;
  agentResult: AgentResult;
}

export interface PersonaConflict {
  pageUrl: string;
  description: string;
  personaA: { id: string; name: string; outcome: string };
  personaB: { id: string; name: string; outcome: string };
  suggestion: string;
}

/**
 * Task success: of the personas who tried, how many got what they came for.
 *
 * This replaces a 0-100 composite that subtracted 20 per critical finding from
 * a nominal 100. That number was fabricated precision and, worse, useless: any
 * real application trips enough axe rules to floor it, so a healthy Metabase
 * scored 0/100 and so would everything else. A metric that is always zero
 * cannot show you improved.
 *
 * This is an observation instead of a judgement — the same thing moderated
 * usability testing has always measured — so it moves when the site gets better
 * and it means the same thing to everyone reading it.
 */
export interface TaskSuccess {
  achieved: number;
  total: number;
  /** Runs that broke before their first step. An execution failure, not a task outcome. */
  errored: number;
}

function computeTaskSuccess(results: PersonaTestResult[]): TaskSuccess {
  return {
    achieved: results.filter((r) => r.agentResult.goalCompleted).length,
    total: results.length,
    errored: results.filter((r) => runErrored(r.agentResult)).length,
  };
}

// --- Conflict detection ---

function detectConflicts(personaResults: PersonaTestResult[]): PersonaConflict[] {
  const conflicts: PersonaConflict[] = [];

  // Build a map of page -> persona outcomes
  const pageOutcomes = new Map<string, { persona: Persona; goalCompleted: boolean; findings: Finding[] }[]>();

  for (const pr of personaResults) {
    for (const pageUrl of pr.agentResult.pagesVisited) {
      if (!pageOutcomes.has(pageUrl)) {
        pageOutcomes.set(pageUrl, []);
      }
      const pageFindings = pr.agentResult.findings.filter((f) => f.pageUrl === pageUrl);
      pageOutcomes.get(pageUrl)!.push({
        persona: pr.persona,
        goalCompleted: pr.agentResult.goalCompleted,
        findings: pageFindings,
      });
    }
  }

  // Compare outcomes on the same page
  for (const [pageUrl, outcomes] of pageOutcomes) {
    for (let i = 0; i < outcomes.length; i++) {
      for (let j = i + 1; j < outcomes.length; j++) {
        const a = outcomes[i];
        const b = outcomes[j];
        if (!a || !b) continue;

        const aHasIssues = a.findings.length > 0;
        const bHasIssues = b.findings.length > 0;

        // Same page, one had issues, the other didn't — potential conflict
        if (aHasIssues !== bHasIssues) {
          const problematic = aHasIssues ? a : b;
          const successful = aHasIssues ? b : a;

          conflicts.push({
            pageUrl,
            description: `${problematic.persona.name} encountered issues on this page while ${successful.persona.name} did not`,
            personaA: {
              id: problematic.persona.id,
              name: problematic.persona.name,
              outcome: `${problematic.findings.length} issue(s) found`,
            },
            personaB: {
              id: successful.persona.id,
              name: successful.persona.name,
              outcome: "no issues",
            },
            suggestion: `Review this page for usability gaps affecting ${problematic.persona.name}'s goals`,
          });
        }
      }
    }
  }

  return conflicts;
}

// --- Main orchestrator ---

export async function runMultiPersonaTest(options: TestOptions): Promise<TestResult> {
  const {
    url,
    personas: inputPersonas,
    outputDir,
    parallel = true,
    onProgress,
    runAxe = true,
    allowPrivate = false,
    sessionFile,
    blockDestructiveActions = false,
  } = options;
  const task = options.task === undefined ? undefined : taskDefinitionSchema.parse(options.task);
  const personas = task ? inputPersonas.map((persona) => personaForTask(persona, task)) : inputPersonas;

  // Fail-safe override for the hosted service: the worker forces the action guard
  // on via MP_BLOCK_DESTRUCTIVE_ACTIONS=1 (stranger-supplied targets), while the CLI
  // stays opt-in. Resolved in this shared path so the secure default lives in deploy
  // config, not in a call-site flag a request could omit. See action-guard.ts.
  const effectiveBlockDestructive = resolveBlockDestructiveActions(blockDestructiveActions);

  // Vet the target before doing anything else, and let a refusal propagate.
  // The per-persona and axe paths below both swallow errors into a scored
  // "failed" result, so validating only in there would report a blocked URL as
  // a passing audit instead of refusing it.
  const entry = await assertUrlAllowed(url, { allowPrivate });
  if (task?.version === 2 && task.expectedUrl && new URL(task.expectedUrl).origin !== entry.origin) {
    throw new Error("The expected final URL must use the same origin as the audit starting URL.");
  }

  fs.mkdirSync(outputDir, { recursive: true });

  // axe now runs inside each persona run, at every state that persona reaches,
  // and results are merged below. A single scan of the entry page here would
  // only re-measure what a free tool already measures.
  let axeFindings: Finding[] = [];

  // 2. Run persona agents
  const runSinglePersona = async (persona: Persona): Promise<PersonaTestResult> => {
    onProgress?.({ type: "persona_start", persona: persona.id, message: `${persona.name} is browsing...` });

    const personaOutputDir = path.join(outputDir, persona.id);
    fs.mkdirSync(personaOutputDir, { recursive: true });

    try {
      const agentResult = await runPersonaAgent(url, persona, personaOutputDir, { allowPrivate, sessionFile, runAxe, blockDestructiveActions: effectiveBlockDestructive, task });

      const status = task
        ? `${task.version === 2 ? "configured checks" : "expected text"} ${agentResult.taskEvidence?.status ?? "inconclusive"}`
        : agentResult.goalCompleted ? "goal achieved" : "blocked";
      onProgress?.({
        type: "persona_complete",
        persona: persona.id,
        message: `${persona.name}: ${agentResult.totalSteps} steps, ${agentResult.pagesVisited.length} states, ${agentResult.findings.length} UX issues, ${status}`,
      });

      return { persona, agentResult };
    } catch (error) {
      const failedResult: AgentResult = error instanceof PersonaAgentError ? error.partialResult : {
        scanCoverage: { checks: [], executionFailures: [{ url, error: error instanceof Error ? error.message : String(error) }] },
        findings: [],
        axeFindings: [],
        steps: [],
        pagesVisited: [url],
        goalCompleted: false,
        totalSteps: 0,
        ...(task ? { taskEvidence: { status: "inconclusive" as const, pageUrl: url, stepIndex: null } } : {}),
      };

      onProgress?.({
        type: "persona_complete",
        persona: persona.id,
        message: `${persona.name} failed: ${error instanceof Error ? error.message : String(error)}`,
      });

      return { persona, agentResult: failedResult };
    }
  };

  let personaResults: PersonaTestResult[];

  if (parallel) {
    const settled = await Promise.allSettled(personas.map(runSinglePersona));
    personaResults = settled.map((result, i) => {
      if (result.status === "fulfilled") return result.value;
      // Should not happen since runSinglePersona catches internally, but handle anyway
      return {
        persona: personas[i]!,
        agentResult: { findings: [], axeFindings: [], steps: [], pagesVisited: [url], goalCompleted: false, totalSteps: 0,
          scanCoverage: { checks: [], executionFailures: [{ url, error: result.reason instanceof Error ? result.reason.message : String(result.reason) }] } },
      };
    });
  } else {
    personaResults = [];
    for (const persona of personas) {
      const result = await runSinglePersona(persona);
      personaResults.push(result);
    }
  }

  // 3. Detect conflicts
  const conflicts = detectConflicts(personaResults);

  // Merge every persona's axe results into one list of distinct defects. Without
  // this the same nav-bar violation is reported once per persona per page, and
  // the issue count measures how many personas you hired (the report claimed 30
  // issues where there were 14 — 2026-07-16).
  axeFindings = runAxe
    ? mergeAxeFindings(personaResults.flatMap((r) => r.agentResult.axeFindings))
    : [];

  const taskSuccess = computeTaskSuccess(personaResults);
  const scanCoverage: ScanCoverage | undefined = runAxe || personaResults.some((r) => r.agentResult.scanCoverage)
    ? {
      checks: personaResults.flatMap((r) => r.agentResult.scanCoverage?.checks ?? []),
      executionFailures: personaResults.flatMap((r) =>
        (r.agentResult.scanCoverage?.executionFailures ?? []).map((f) =>
          // With one persona there is nobody else it could belong to.
          personaResults.length > 1 ? { ...f, personaId: r.persona.id } : f)),
    }
    : undefined;

  // 5. Generate report
  onProgress?.({ type: "report_start", message: "Generating report..." });

  const personaReports: PersonaReport[] = personaResults.map((pr) => ({
    persona: pr.persona,
    agentResult: pr.agentResult,
  }));

  // Persist the raw results BEFORE rendering anything. Every persona run above
  // costs real model calls; a formatting bug in the renderer must never be able
  // to throw that away. (On 2026-07-15 it did: a missing field crashed report
  // generation and destroyed a completed 9-persona run.)
  const resultsPath = path.join(outputDir, "results.json");
  fs.writeFileSync(
    resultsPath,
    JSON.stringify({ url, ...(task ? { task } : {}), ...(scanCoverage ? { scanCoverage } : {}), taskSuccess, personas: personaResults, axeFindings, conflicts }, null, 2),
  );

  const reportPath = path.join(outputDir, "report.md");
  let renderedPath = resultsPath;
  try {
    fs.writeFileSync(reportPath, generateMarkdownReport(url, personaReports, axeFindings));
    renderedPath = reportPath;
    onProgress?.({ type: "report_complete", message: `Report saved to ${reportPath}` });
  } catch (error) {
    // The run succeeded; only the rendering failed. Say so, keep the data, and
    // return normally rather than throwing away everything that was paid for.
    onProgress?.({
      type: "report_complete",
      message: `Report rendering failed (${error instanceof Error ? error.message : String(error)}). Raw results kept at ${resultsPath}`,
    });
  }

  return {
    url,
    ...(task ? { task } : {}),
    ...(scanCoverage ? { scanCoverage } : {}),
    date: new Date().toISOString().slice(0, 10),
    taskSuccess,
    personas: personaResults,
    axeFindings,
    conflicts,
    // Points at the raw JSON if rendering failed — never at a file that is not there.
    reportPath: renderedPath,
  };
}
