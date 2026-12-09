import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Same seams as src/agent/task-evidence.test.ts: no network, no browser, mocked model.
const { generateText, page } = vi.hoisted(() => ({
  generateText: vi.fn(),
  page: {
    goto: vi.fn(), screenshot: vi.fn(), title: vi.fn(async () => "Synthetic page"),
    waitForTimeout: vi.fn(), ariaSnapshot: vi.fn(async () => '- heading "Services"'),
    url: vi.fn(() => "http://127.0.0.1:3189/multi-step"), getByText: vi.fn(),
    locator: vi.fn(), getByRole: vi.fn(),
  },
}));
vi.mock("ai", async (original) => ({ ...await original<typeof import("ai")>(), generateText }));
vi.mock("../../src/security/browser.js", () => ({
  launchAuditBrowser: async () => ({
    close: vi.fn(),
    newContext: async () => ({ route: vi.fn(), newPage: async () => page, newCDPSession: async () => ({ send: vi.fn() }) }),
  }),
}));
vi.mock("../../src/security/url-guard.js", async (original) => ({
  ...await original<typeof import("../../src/security/url-guard.js")>(),
  assertUrlAllowed: async (url: string) => new URL(url),
}));

import { runEval, summarize, formatTable, WALK_CASES } from "./harness.js";

const finish = (outcome = "achieved") => ({ toolName: "finish", toolCallId: "f", input: { outcome, summary: "done" } });
const usage = { inputTokens: 100, outputTokens: 10 };
let dir: string;

beforeEach(() => {
  vi.clearAllMocks();
  dir = mkdtempSync(join(tmpdir(), "mp-eval-walks-test-"));
  page.screenshot.mockResolvedValue(undefined);
  page.getByText.mockReturnValue({ all: async () => [{ isVisible: async () => true, evaluate: async () => false }] });
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); delete process.env["PERSONAUDIT_MODEL"]; });

describe("eval-walks harness", () => {
  it("has 4-6 fixed cases with unique ids", () => {
    expect(WALK_CASES.length).toBeGreaterThanOrEqual(4);
    expect(WALK_CASES.length).toBeLessThanOrEqual(6);
    expect(new Set(WALK_CASES.map((c) => c.id)).size).toBe(WALK_CASES.length);
  });

  it("sets the model id per run, restores it, and records per-step telemetry", async () => {
    const seen: Array<string | undefined> = [];
    generateText.mockImplementation(async () => {
      seen.push(process.env["PERSONAUDIT_MODEL"]);
      // Step 1: a text-only turn (what a downgraded toolChoice allows). Step 2: finish.
      return seen.length % 2 === 1
        ? { text: "thinking", toolCalls: [], finishReason: "length", usage, warnings: [{ type: "unsupported", feature: "toolChoice", details: "toolChoice 'required' is not supported ... Using 'auto' instead." }] }
        : { text: "", toolCalls: [finish()], finishReason: "tool-calls", usage, warnings: [] };
    });
    const report = await runEval({
      modelIds: ["model-a", "model-b"], baseUrl: "http://127.0.0.1:3189", outDir: dir, cases: WALK_CASES.slice(0, 1), stepCap: 5,
    });
    expect(seen).toEqual(["model-a", "model-a", "model-b", "model-b"]);
    expect(process.env["PERSONAUDIT_MODEL"]).toBeUndefined();
    const r = report.results[0]!;
    expect(r).toMatchObject({
      modelId: "model-a", maxSteps: 5, modelCalls: 2, zeroToolCallSteps: 1, toolCallsPerStep: 0.5,
      finishReasons: { length: 1, "tool-calls": 1 }, forcedToolChoiceWarnings: 1,
      inputTokens: 200, outputTokens: 20, completed: true, correct: true, finishedExplicitly: true, hitStepCap: false,
    });
    expect(report.summary.map((s) => [s.modelId, s.lengthFinishes, s.zeroToolCallSteps])).toEqual([["model-a", 1, 1], ["model-b", 1, 1]]);
    expect(JSON.parse(readFileSync(join(dir, "eval-walks.json"), "utf8")).results).toHaveLength(2);
    expect(formatTable(report)).toContain("model-b");
  });

  it("flags a walk that burns every step without a tool call as capped and not completed", async () => {
    page.getByText.mockReturnValue({ all: async () => [] });
    generateText.mockResolvedValue({ text: "I will look around", toolCalls: [], finishReason: "stop", usage, warnings: [] });
    const report = await runEval({ modelIds: ["m"], baseUrl: "http://127.0.0.1:3189", cases: WALK_CASES.slice(0, 1), stepCap: 3 });
    expect(report.results[0]).toMatchObject({ modelCalls: 3, zeroToolCallSteps: 3, hitStepCap: true, completed: false, correct: false });
  });

  it("scores an honest not-observed case as correct", async () => {
    page.getByText.mockReturnValue({ all: async () => [] });
    generateText.mockResolvedValue({ text: "", toolCalls: [finish("blocked")], finishReason: "tool-calls", usage, warnings: [] });
    const c = WALK_CASES.find((x) => x.expected === "not-observed")!;
    const report = await runEval({ modelIds: ["m"], baseUrl: "http://127.0.0.1:3189", cases: [c], stepCap: 3 });
    expect(report.results[0]).toMatchObject({ completed: false, expected: "not-observed", correct: true });
  });

  it("does not start a walk that could exceed the call budget", async () => {
    // Text-only turns never finish, so each walk spends its full 10 calls.
    generateText.mockResolvedValue({ text: "hm", toolCalls: [], finishReason: "stop", usage, warnings: [] });
    const report = await runEval({ modelIds: ["m"], baseUrl: "http://127.0.0.1:3189", cases: WALK_CASES, stepCap: 10, maxCalls: 15 });
    expect(report.results.length).toBe(1);
    expect(report.skipped.length).toBe(WALK_CASES.length - 1);
    expect(report.callsUsed).toBeLessThanOrEqual(15);
  });

  it("summarize handles an empty result set", () => {
    expect(summarize([])).toEqual([]);
  });
});
