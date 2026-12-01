import type { AgentResult } from "./engine.js";

/**
 * The run broke (missing key, model or browser error) before the persona reached
 * its goal. That is an execution failure, not a task outcome: it must never be
 * counted or shown as a persona that tried and was blocked, whether it broke
 * before the first step or at step 5. Steps taken before the failure stay in the
 * report as evidence; they just do not decide the outcome.
 */
export function runErrored(result: AgentResult): boolean {
  return !result.goalCompleted && (result.scanCoverage?.executionFailures.length ?? 0) > 0;
}
