import { describe, expect, it } from "vitest";
import { comparePersonaRuns, pickEarlierRun } from "./persona-comparison";
import type { OutcomeJourney, OutcomeStep } from "./persona-outcomes";

const step = (n: number, pageUrl: string, over: Partial<OutcomeStep> = {}): OutcomeStep => ({
  step: n,
  action: "click",
  detail: null,
  reasoning: null,
  pageUrl,
  screenshotUrl: null,
  frustration: 10,
  ...over,
});
const reached = (personaId: string, ...pages: string[]): OutcomeJourney => ({
  personaId,
  goalCompleted: true,
  steps: pages.map((p, i) => step(i, p)),
});
const blocked = (personaId: string, ...pages: string[]): OutcomeJourney => ({
  personaId,
  goalCompleted: false,
  steps: [
    ...pages.map((p, i) => step(i, p, i === pages.length - 1 ? { frustration: 80 } : {})),
    step(pages.length, pages.at(-1)!, { action: "finish", detail: "blocked", frustration: 80 }),
  ],
});
const run = (...journeys: OutcomeJourney[]) => ({ personaIds: journeys.map((j) => j.personaId), journeys });

describe("comparePersonaRuns", () => {
  it("lists improved, then worse, then unchanged personas", () => {
    const result = comparePersonaRuns({
      before: run(reached("same", "/"), reached("worse", "/"), blocked("better", "/")),
      after: run(reached("same", "/"), blocked("worse", "/"), reached("better", "/")),
      taskCheck: false,
    });
    expect(result.personas.map((p) => [p.personaId, p.change])).toEqual([
      ["better", "improved"],
      ["worse", "worse"],
      ["same", "same"],
    ]);
  });

  it("separates a cleared page from one nobody visited again", () => {
    const result = comparePersonaRuns({
      before: run(blocked("a", "/cart"), blocked("b", "/signup")),
      after: run(reached("a", "/", "/cart"), reached("b", "/", "/pricing")),
      taskCheck: false,
    });
    expect(result.clearedPages).toEqual(["/cart"]);
    expect(result.notRevisitedPages).toEqual(["/signup"]);
    expect(result.newPages).toEqual([]);
  });

  it("reports a page that only stops someone now", () => {
    const result = comparePersonaRuns({
      before: run(reached("a", "/", "/cart")),
      after: run(blocked("a", "/", "/cart")),
      taskCheck: false,
    });
    expect(result.newPages).toEqual(["/cart"]);
  });

  it("does not compare a persona whose walk is missing from either run", () => {
    const result = comparePersonaRuns({
      before: { personaIds: ["a", "b"], journeys: [blocked("a", "/"), blocked("b", "/cart")] },
      after: { personaIds: ["a", "b", "c"], journeys: [reached("a", "/"), { ...reached("b"), steps: [] }] },
      taskCheck: false,
    });
    expect(result.personas.map((p) => p.personaId)).toEqual(["a"]);
    expect(result.notCompared).toEqual(["b", "c"]);
    // "/cart" stopped only b, who has no second walk, so nothing is claimed about it.
    expect(result.clearedPages).toEqual(["/"]);
    expect(result.notRevisitedPages).toEqual([]);
  });

  it("does not call a text check better or worse", () => {
    const result = comparePersonaRuns({
      before: run(reached("a", "/"), blocked("b", "/")),
      after: run(blocked("a", "/"), reached("b", "/")),
      taskCheck: true,
    });
    expect(result.personas.map((p) => [p.change, p.before, p.after])).toEqual([
      ["changed", "text observed", "not verified"],
      ["changed", "not verified", "text observed"],
    ]);
  });

  it("compares nothing when the journeys could not be loaded", () => {
    const result = comparePersonaRuns({
      before: { personaIds: ["a"], journeys: [] },
      after: run(reached("a", "/")),
      taskCheck: false,
    });
    expect(result.personas).toEqual([]);
    expect(result.clearedPages).toEqual([]);
    expect(result.notCompared).toEqual(["a"]);
  });
});

describe("pickEarlierRun", () => {
  const task = { version: 1, goal: "Find the price", successText: "per month" };
  const candidate = (id: string, persona_ids: string[], task_definition: unknown = null) => ({
    id,
    persona_ids,
    task_definition,
  });

  it("takes the newest run with the same task and a shared persona", () => {
    const current = { persona_ids: ["a", "b"], task_definition: task };
    const picked = pickEarlierRun(current, [
      candidate("other-task", ["a"], { ...task, goal: "Sign up" }),
      candidate("no-task", ["a"]),
      candidate("other-people", ["z"], task),
      candidate("match", ["b", "z"], task),
      candidate("older-match", ["a", "b"], task),
    ]);
    expect(picked?.id).toBe("match");
  });

  it("returns null when nothing matches", () => {
    expect(pickEarlierRun({ persona_ids: ["a"] }, [candidate("x", ["b"])])).toBeNull();
  });
});

describe("comparePersonaRuns with an interrupted walk", () => {
  const unfinished = { ...reached("a", "/"), goalCompleted: false };
  const failure = (personaId?: string) => ({
    checks: [],
    executionFailures: [{ url: "/", error: "browser closed", ...(personaId ? { personaId } : {}) }],
  });

  it.each([["names the persona", failure("a")], ["is older and names nobody", failure()]])(
    "does not call it worse when the record %s",
    (_name, coverage) => {
      const result = comparePersonaRuns({
        before: run(reached("a", "/")),
        after: { ...run(unfinished), coverage },
        taskCheck: false,
      });
      expect(result.personas).toEqual([]);
      expect(result.notCompared).toEqual(["a"]);
    },
  );

  it("still compares a persona that another persona's failure does not touch", () => {
    const result = comparePersonaRuns({
      before: run(reached("a", "/")),
      after: { ...run(unfinished), coverage: failure("b") },
      taskCheck: false,
    });
    expect(result.personas.map((p) => p.change)).toEqual(["worse"]);
  });
});
