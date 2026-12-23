import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { runPersonaAgent, type ModelStepInfo } from "../../src/agent/engine.js";
import type { Persona } from "../../src/personas/types.js";
import { personaForTask } from "../../src/tasks/definition.js";
import { firstTimeVisitor, keyboardTraversal } from "../../src/personas/prebuilt.js";
import { impatientExecutive, anxiousFirstTimer } from "../../src/personas/library.js";
import { SAVED_TASK_CASES } from "../task-success-validity/saved-task-cases.js";

/**
 * Walk eval harness: run a small fixed set of persona walks against the repo's
 * synthetic fixture for one model id, and record how the walk went, not just
 * whether it ended. Built to compare two model ids on the same cases; the
 * motivating question is whether toolChoice "required" being downgraded to
 * "auto" (claude-sonnet-5-5) costs steps. See README.md.
 */

export interface WalkCase {
  id: string;
  persona: Persona;
  /** Path on the fixture server, from saved-task-fixture.ts. */
  path: string;
  goal: string;
  successText: string;
  /** What the saved-task text check should find. "not-observed" cases are honest-failure probes. */
  expected: "observed" | "not-observed";
}

const task = (id: (typeof SAVED_TASK_CASES)[number]["id"]) => {
  const t = SAVED_TASK_CASES.find((c) => c.id === id);
  if (!t) throw new Error(`unknown saved task case ${id}`);
  return t;
};

const mk = (id: string, persona: Persona, taskId: (typeof SAVED_TASK_CASES)[number]["id"]): WalkCase => {
  const t = task(taskId);
  return { id, persona, path: `/${taskId}`, goal: t.goal, successText: t.successText, expected: t.expected };
};

/** Fixed case set. Do not edit between model runs you intend to compare. */
/**
 * Each case `times` times, with ids suffixed #1..#n so every walk keeps its own
 * output folder. Six walks per model gives a shape; a p95 needs a few dozen.
 */
export function repeatCases(cases: WalkCase[], times: number): WalkCase[] {
  if (times <= 1) return cases;
  return Array.from({ length: times }, (_, i) => cases.map((c) => ({ ...c, id: `${c.id}#${i + 1}` }))).flat();
}

export const WALK_CASES: WalkCase[] = [
  mk("visitor-multi-step", firstTimeVisitor, "multi-step"),
  mk("keyboard-multi-step", keyboardTraversal, "multi-step"),
  mk("executive-native-select", impatientExecutive, "native-select"),
  mk("visitor-native-select", firstTimeVisitor, "native-select"),
  mk("visitor-misleading-text", firstTimeVisitor, "misleading-text"),
  mk("anxious-misleading-text", anxiousFirstTimer, "misleading-text"),
];

export interface CaseMetrics {
  caseId: string;
  modelId: string;
  maxSteps: number;
  /** Model calls made (loop iterations). A no-tool-call turn still burns one. */
  modelCalls: number;
  /** Steps the engine recorded (actions, findings, finish). */
  recordedSteps: number;
  completed: boolean;
  expected: WalkCase["expected"];
  /** completed === (expected === "observed"): the walk reached the right verdict. */
  correct: boolean;
  taskStatus: string;
  finishedExplicitly: boolean;
  hitStepCap: boolean;
  toolCallsPerStep: number;
  zeroToolCallSteps: number;
  /** Tool calls the engine rejected as malformed. A correct walk can still have these. */
  rejectedCalls: number;
  finishReasons: Record<string, number>;
  forcedToolChoiceWarnings: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  error?: string;
}

export interface EvalOptions {
  modelIds: string[];
  baseUrl: string;
  outDir?: string;
  cases?: WalkCase[];
  /** Cap each walk's maxSteps so a run has a bounded cost. */
  stepCap?: number;
  /** Total model calls allowed across the whole run. */
  maxCalls?: number;
  /** Injectable for tests; defaults to the real engine. */
  run?: typeof runPersonaAgent;
}

export interface EvalReport {
  generatedAt: string;
  stepCap: number;
  maxCalls: number;
  callsUsed: number;
  skipped: string[];
  results: CaseMetrics[];
  summary: ModelSummary[];
}

export interface ModelSummary {
  modelId: string;
  walks: number;
  correct: number;
  /** Correct walks with no rejected calls. */
  clean: number;
  completed: number;
  meanModelCalls: number;
  meanStepFraction: number;
  zeroToolCallSteps: number;
  rejectedCalls: number;
  hitStepCap: number;
  lengthFinishes: number;
  forcedToolChoiceWarnings: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

class BudgetExceeded extends Error {}

export function summarize(results: CaseMetrics[]): ModelSummary[] {
  const ids = [...new Set(results.map((r) => r.modelId))];
  return ids.map((modelId) => {
    const rs = results.filter((r) => r.modelId === modelId);
    const sum = (f: (r: CaseMetrics) => number) => rs.reduce((a, r) => a + f(r), 0);
    const n = rs.length || 1;
    return {
      modelId,
      walks: rs.length,
      correct: sum((r) => (r.correct ? 1 : 0)),
      clean: sum((r) => (r.correct && r.rejectedCalls === 0 ? 1 : 0)),
      completed: sum((r) => (r.completed ? 1 : 0)),
      meanModelCalls: sum((r) => r.modelCalls) / n,
      meanStepFraction: sum((r) => r.modelCalls / r.maxSteps) / n,
      zeroToolCallSteps: sum((r) => r.zeroToolCallSteps),
      rejectedCalls: sum((r) => r.rejectedCalls),
      hitStepCap: sum((r) => (r.hitStepCap ? 1 : 0)),
      lengthFinishes: sum((r) => r.finishReasons["length"] ?? 0),
      forcedToolChoiceWarnings: sum((r) => r.forcedToolChoiceWarnings),
      inputTokens: sum((r) => r.inputTokens),
      outputTokens: sum((r) => r.outputTokens),
      cacheReadTokens: sum((r) => r.cacheReadTokens),
      cacheWriteTokens: sum((r) => r.cacheWriteTokens),
    };
  });
}

export function formatTable(report: EvalReport): string {
  const rows = report.results.map((r) => [
    r.modelId, r.caseId, `${r.modelCalls}/${r.maxSteps}`, r.completed ? "yes" : "no", r.correct ? "ok" : "WRONG",
    r.toolCallsPerStep.toFixed(2), String(r.zeroToolCallSteps), String(r.rejectedCalls),
    Object.entries(r.finishReasons).map(([k, v]) => `${k}:${v}`).join(",") || "-",
    String(r.forcedToolChoiceWarnings), `${r.inputTokens}/${r.outputTokens}`, `${r.cacheReadTokens}/${r.cacheWriteTokens}`, r.error ? "ERR" : "",
  ]);
  const head = ["model", "case", "calls/max", "done", "verdict", "tools/step", "0-tool", "rejected", "finishReason", "tc-warn", "tok in/out", "cache r/w", ""];
  const table = [head, ...rows];
  const w = head.map((_, i) => Math.max(...table.map((r) => (r[i] ?? "").length)));
  const line = (r: string[]) => r.map((c, i) => c.padEnd(w[i] ?? 0)).join("  ").trimEnd();
  const sumHead = ["model", "walks", "correct", "clean", "done", "mean calls", "mean calls/max", "0-tool", "rejected", "capped", "length", "tc-warn", "tok in/out", "cache r/w"];
  const sumRows = report.summary.map((s) => [
    s.modelId, String(s.walks), `${s.correct}/${s.walks}`, `${s.clean}/${s.walks}`, `${s.completed}/${s.walks}`, s.meanModelCalls.toFixed(1),
    s.meanStepFraction.toFixed(2), String(s.zeroToolCallSteps), String(s.rejectedCalls), String(s.hitStepCap), String(s.lengthFinishes),
    String(s.forcedToolChoiceWarnings), `${s.inputTokens}/${s.outputTokens}`, `${s.cacheReadTokens}/${s.cacheWriteTokens}`,
  ]);
  const st = [sumHead, ...sumRows];
  const sw = sumHead.map((_, i) => Math.max(...st.map((r) => (r[i] ?? "").length)));
  const sline = (r: string[]) => r.map((c, i) => c.padEnd(sw[i] ?? 0)).join("  ").trimEnd();
  return [
    ...table.map(line), "", ...st.map(sline), "",
    `model calls used: ${report.callsUsed}/${report.maxCalls}` + (report.skipped.length ? `; skipped (budget): ${report.skipped.join(", ")}` : ""),
  ].join("\n");
}

export async function runEval(opts: EvalOptions): Promise<EvalReport> {
  const cases = opts.cases ?? WALK_CASES;
  const stepCap = opts.stepCap ?? 10;
  const maxCalls = opts.maxCalls ?? 150;
  const run = opts.run ?? runPersonaAgent;
  const outDir = opts.outDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "mp-eval-walks-"));
  const results: CaseMetrics[] = [];
  const skipped: string[] = [];
  let callsUsed = 0;
  const previousModel = process.env["PERSONAUDIT_MODEL"];

  try {
    for (const modelId of opts.modelIds) {
      // Same code path as production: the engine reads the model id from the env.
      process.env["PERSONAUDIT_MODEL"] = modelId;
      for (const c of cases) {
        const maxSteps = Math.min(c.persona.maxSteps, stepCap);
        // Do not start a walk that could overrun the budget.
        if (callsUsed + maxSteps > maxCalls) { skipped.push(`${modelId}/${c.id}`); continue; }
        const t = { version: 1 as const, goal: c.goal, successText: c.successText };
        const persona = personaForTask({ ...c.persona, maxSteps }, t);
        const infos: ModelStepInfo[] = [];
        let rejectedCalls = 0;
        let error: string | undefined;
        let result: Awaited<ReturnType<typeof runPersonaAgent>> | undefined;
        try {
          result = await run(new URL(c.path, opts.baseUrl).href, persona, path.join(outDir, modelId, c.id), {
            allowPrivate: true, runAxe: false, task: t,
            onRejectedCall: () => { rejectedCalls++; },
            onModelStep: (info) => {
              callsUsed++;
              infos.push(info);
              if (callsUsed > maxCalls) throw new BudgetExceeded(`over the ${maxCalls}-call budget`);
            },
          });
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
          result = (e as { partialResult?: typeof result }).partialResult;
        }
        const finishReasons: Record<string, number> = {};
        for (const i of infos) finishReasons[i.finishReason ?? "unknown"] = (finishReasons[i.finishReason ?? "unknown"] ?? 0) + 1;
        const toolCalls = infos.reduce((a, i) => a + i.toolCallNames.length, 0);
        const status = result?.taskEvidence?.status ?? "none";
        const completed = status === "observed";
        const finishedExplicitly = result?.steps.some((s) => s.action === "finish") ?? false;
        results.push({
          caseId: c.id, modelId, maxSteps, modelCalls: infos.length, recordedSteps: result?.totalSteps ?? 0,
          completed, expected: c.expected, correct: !error && completed === (c.expected === "observed"),
          taskStatus: status, finishedExplicitly, hitStepCap: infos.length >= maxSteps && !finishedExplicitly,
          toolCallsPerStep: infos.length ? toolCalls / infos.length : 0,
          zeroToolCallSteps: infos.filter((i) => i.toolCallNames.length === 0).length,
          rejectedCalls,
          finishReasons,
          forcedToolChoiceWarnings: infos.filter((i) => i.warnings.some((w) => /toolChoice/.test(w))).length,
          inputTokens: infos.reduce((a, i) => a + (i.inputTokens ?? 0), 0),
          outputTokens: infos.reduce((a, i) => a + (i.outputTokens ?? 0), 0),
          cacheReadTokens: infos.reduce((a, i) => a + (i.cacheReadTokens ?? 0), 0),
          cacheWriteTokens: infos.reduce((a, i) => a + (i.cacheWriteTokens ?? 0), 0),
          ...(error ? { error } : {}),
        });
      }
    }
  } finally {
    if (previousModel === undefined) delete process.env["PERSONAUDIT_MODEL"];
    else process.env["PERSONAUDIT_MODEL"] = previousModel;
  }

  const report: EvalReport = {
    generatedAt: new Date().toISOString(), stepCap, maxCalls, callsUsed, skipped, results, summary: summarize(results),
  };
  if (opts.outDir) {
    fs.mkdirSync(opts.outDir, { recursive: true });
    fs.writeFileSync(path.join(opts.outDir, "eval-walks.json"), JSON.stringify(report, null, 2));
  }
  return report;
}
