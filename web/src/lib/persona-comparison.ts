/**
 * Compare how the same personas did on two runs of the same setup: which ones changed
 * outcome, and which pages stopped them then and now.
 *
 * Pure, so it is unit-testable. Loading the earlier run is lib/earlier-run.ts.
 *
 * AI personas do not walk a site the same way twice, so one changed outcome is a signal to
 * check and never proof that a fix worked. Persona output is usability opinion, never an
 * accessibility verdict; the axe comparison lives in lib/baseline.ts.
 */
import {
  outcomeBadge,
  pickEvidenceStep,
  rankStuckPoints,
  type OutcomeBadge,
  type OutcomeJourney,
} from "@/lib/persona-outcomes";
import type { ScanCoverage } from "@/lib/scan-coverage";

/** A text-check run only gets "changed": not seeing the text does not prove a worse result. */
export type OutcomeChange = "improved" | "worse" | "changed" | "same";

export interface PersonaChange {
  personaId: string;
  change: OutcomeChange;
  before: OutcomeBadge;
  after: OutcomeBadge;
  /** Index of the step to open in each run's replay. */
  beforeStep: number;
  afterStep: number;
}

export interface PersonaComparison {
  /** Personas with a recorded walk in both runs: improved first, then worse, changed, same. */
  personas: PersonaChange[];
  /** Personas in either run that have no recorded walk to compare. */
  notCompared: string[];
  /** Pages that stopped a compared persona last time, were visited again, and did not this time. */
  clearedPages: string[];
  /** Pages that stopped a compared persona last time and that nobody reached this time. */
  notRevisitedPages: string[];
  /** Pages that stop a compared persona now and did not last time. */
  newPages: string[];
}

const CHANGE_ORDER: OutcomeChange[] = ["improved", "worse", "changed", "same"];

function outcomeChange(was: boolean, now: boolean, taskCheck: boolean): OutcomeChange {
  if (was === now) return "same";
  if (taskCheck) return "changed";
  return now ? "improved" : "worse";
}

type ComparedRun = {
  personaIds: string[];
  journeys: OutcomeJourney[];
  coverage?: ScanCoverage | null;
};

/**
 * The walk broke before the goal, so it has no outcome. Older records do not name the persona:
 * there, a walk that never ended on its own is treated as broken.
 */
function interrupted(journey: OutcomeJourney, coverage: ScanCoverage | null | undefined): boolean {
  if (journey.goalCompleted || !coverage) return false;
  const ended = journey.steps.some((s) => s.action === "finish" || s.action === "verify_task");
  return coverage.executionFailures.some((f) => (f.personaId ? f.personaId === journey.personaId : !ended));
}

export function comparePersonaRuns(input: {
  before: ComparedRun;
  after: ComparedRun;
  taskCheck: boolean;
}): PersonaComparison {
  const { before, after, taskCheck } = input;
  const walked = ({ journeys, coverage }: ComparedRun) =>
    new Map(
      journeys.filter((j) => j.steps.length > 0 && !interrupted(j, coverage)).map((j) => [j.personaId, j]),
    );
  const beforeById = walked(before);
  const afterById = walked(after);

  const personas: PersonaChange[] = [];
  const notCompared: string[] = [];
  for (const personaId of new Set([...after.personaIds, ...before.personaIds])) {
    const was = beforeById.get(personaId);
    const now = afterById.get(personaId);
    if (!was || !now) {
      notCompared.push(personaId);
      continue;
    }
    personas.push({
      personaId,
      change: outcomeChange(was.goalCompleted, now.goalCompleted, taskCheck),
      before: outcomeBadge(was.goalCompleted, taskCheck),
      after: outcomeBadge(now.goalCompleted, taskCheck),
      beforeStep: pickEvidenceStep(was)?.index ?? 0,
      afterStep: pickEvidenceStep(now)?.index ?? 0,
    });
  }
  personas.sort((a, b) => CHANGE_ORDER.indexOf(a.change) - CHANGE_ORDER.indexOf(b.change));

  const shared = personas.map((p) => p.personaId);
  const pick = (byId: Map<string, OutcomeJourney>) => shared.map((id) => byId.get(id)!);
  const stuckPages = (journeys: OutcomeJourney[]) =>
    rankStuckPoints(journeys, { limit: Infinity }).map((p) => p.pageUrl);

  const stuckBefore = stuckPages(pick(beforeById));
  const stuckNow = stuckPages(pick(afterById));
  const visitedNow = new Set(pick(afterById).flatMap((j) => j.steps.map((s) => s.pageUrl)));
  const gone = stuckBefore.filter((url) => !stuckNow.includes(url));

  return {
    personas,
    notCompared,
    clearedPages: gone.filter((url) => visitedNow.has(url)),
    notRevisitedPages: gone.filter((url) => !visitedNow.has(url)),
    newPages: stuckNow.filter((url) => !stuckBefore.includes(url)),
  };
}

/**
 * The most recent earlier run that tested the same thing: same task and at least one shared
 * persona. `candidates` are already limited to the same URL and sorted newest first.
 */
export function pickEarlierRun<T extends { persona_ids: string[]; task_definition?: unknown }>(
  current: { persona_ids: string[]; task_definition?: unknown },
  candidates: T[],
): T | null {
  const task = JSON.stringify(current.task_definition ?? null);
  return (
    candidates.find(
      (run) =>
        JSON.stringify(run.task_definition ?? null) === task &&
        run.persona_ids.some((id) => current.persona_ids.includes(id)),
    ) ?? null
  );
}
