import { describe, expect, it } from "vitest";
import { classifyActionResult } from "./engine.js";
import { addModelCall, newWalkTotals, walkTotalsAttributes, withToolSpan, withWalkSpan } from "./telemetry.js";
import { destructiveActionRefusal } from "../security/action-guard.js";
import { confirmPauseMessage, unlabeledControlRefusal } from "../personas/traits.js";

describe("classifyActionResult", () => {
  it("treats the engine's guards as refusals, not broken calls", () => {
    expect(classifyActionResult(destructiveActionRefusal("Place order"))).toBe("refused");
    expect(classifyActionResult(unlabeledControlRefusal("x"))).toBe("refused");
    expect(classifyActionResult('Navigation to "https://evil.test" was refused: it is outside https://a.test, which is the site under test.')).toBe("refused");
    expect(classifyActionResult("Direct navigation is disabled for keyboard traversal after the starting page.")).toBe("refused");
  });

  it("separates the cautious-persona pause", () => {
    expect(classifyActionResult(confirmPauseMessage("Delete account"))).toBe("paused");
  });

  it("flags calls the engine rejected as invalid", () => {
    expect(classifyActionResult("Unknown action: hover")).toBe("invalid");
    expect(classifyActionResult("Misread rejected. It was missing required fields (label).")).toBe("invalid");
    expect(classifyActionResult("Wrong click rejected. It was missing required fields (intended).")).toBe("invalid");
  });

  it("passes ordinary results", () => {
    expect(classifyActionResult('Clicked "Sign up"')).toBe("ok");
    expect(classifyActionResult("Navigated to https://a.test/pricing")).toBe("ok");
  });
});

describe("walkTotalsAttributes", () => {
  it("reports totals under the personaudit namespace, never gen_ai.usage", () => {
    const t = { ...newWalkTotals(), modelCalls: 3, inputTokens: 900, outputTokens: 60, zeroToolCallSteps: 1, stuckNudges: 2, rejectedCalls: 1, endReason: "gave_up" as const };
    const attrs = walkTotalsAttributes(t);
    expect(attrs).toMatchObject({
      "personaudit.model_calls": 3,
      "personaudit.usage.input_tokens": 900,
      "personaudit.usage.output_tokens": 60,
      "personaudit.zero_tool_call_steps": 1,
      "personaudit.stuck_nudges": 2,
      "personaudit.rejected_calls": 1,
      "personaudit.end_reason": "gave_up",
    });
    expect(Object.keys(attrs).some((k) => k.startsWith("gen_ai.usage"))).toBe(false);
  });

  it("reports prompt-cache reads and writes so caching shows up per walk", () => {
    const attrs = walkTotalsAttributes({ ...newWalkTotals(), cacheReadTokens: 6000, cacheWriteTokens: 3000 });
    expect(attrs).toMatchObject({
      "personaudit.usage.cache_read_tokens": 6000,
      "personaudit.usage.cache_write_tokens": 3000,
    });
  });

  it("calls an unrecorded end an error", () => {
    expect(walkTotalsAttributes(newWalkTotals())["personaudit.end_reason"]).toBe("error");
  });
});

describe("addModelCall", () => {
  it("sums tokens, cache reads and writes, and counts steps with no tool call", () => {
    const t = newWalkTotals();
    addModelCall(t, { inputTokens: 4000, outputTokens: 100, toolCalls: 1, cacheReadTokens: undefined, cacheWriteTokens: 3000 });
    addModelCall(t, { inputTokens: 4200, outputTokens: 50, toolCalls: 0, cacheReadTokens: 3000, cacheWriteTokens: 0 });
    expect(t).toMatchObject({ modelCalls: 2, inputTokens: 8200, outputTokens: 150, zeroToolCallSteps: 1, cacheReadTokens: 3000, cacheWriteTokens: 3000 });
  });
});

describe("spans without a tracer provider", () => {
  it("are transparent: results pass through and errors rethrow", async () => {
    await expect(withWalkSpan({ id: "p", name: "P" }, "m", async (rec) => {
      rec.modelCall({ inputTokens: 1, outputTokens: 1, toolCalls: 0 });
      rec.rejectedCall("report_finding", 1);
      rec.end("finished");
      return 42;
    })).resolves.toBe(42);
    await expect(withToolSpan("p", "click", 1, async () => "Clicked", () => "ok")).resolves.toBe("Clicked");
    await expect(withToolSpan("p", "click", 1, async () => { throw new Error("boom"); }, () => "ok")).rejects.toThrow("boom");
  });
});
