import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateText, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { initTracing, flushTracing, tracingOptionsFromEnv } from "./sentry.js";
import { findingSchema } from "../agent/engine.js";
import { findRejection } from "../agent/rejection.js";
import { withToolSpan, withWalkSpan } from "../agent/telemetry.js";

// Real @sentry/node, real AI SDK, a mock model and an in-memory transport:
// proves the spans the challenge write-up depends on are actually emitted,
// nested, tagged with one conversation per walk, and free of prompt text.

// Sentry 11 streams spans: each envelope item of type "span" carries
// { items: StreamedSpan[] } with typed attributes.
type Attr = { value: unknown; type: string };
type StreamedSpan = {
  name: string;
  span_id: string;
  parent_span_id?: string;
  is_segment: boolean;
  status: "ok" | "error";
  attributes: Record<string, Attr | undefined>;
};

const SECRET_PAGE_TEXT = "untrusted-page-marker-7f3a";
const envelopes: unknown[] = [];

function spans(): StreamedSpan[] {
  const out: StreamedSpan[] = [];
  for (const env of envelopes) {
    const [, items] = env as [unknown, Array<[{ type: string }, { items?: StreamedSpan[] }]>];
    for (const [header, payload] of items) {
      if (header.type === "span") out.push(...(payload.items ?? []));
    }
  }
  return out;
}

const attr = (s: StreamedSpan, key: string): unknown => s.attributes[key]?.value;
const op = (s: StreamedSpan): unknown => attr(s, "sentry.op");
const walk = (): StreamedSpan | undefined => spans().find((s) => s.is_segment && op(s) === "gen_ai.invoke_agent");

describe("tracingOptionsFromEnv", () => {
  it("is off without PERSONAUDIT_SENTRY_DSN, even when SENTRY_DSN is set", () => {
    expect(tracingOptionsFromEnv({ SENTRY_DSN: "https://k@o0.ingest.sentry.io/1" })).toBeUndefined();
    expect(tracingOptionsFromEnv({ PERSONAUDIT_SENTRY_DSN: "  " })).toBeUndefined();
  });

  it("defaults the environment to local", () => {
    expect(tracingOptionsFromEnv({ PERSONAUDIT_SENTRY_DSN: "https://k@o0.ingest.sentry.io/1" }))
      .toEqual({ dsn: "https://k@o0.ingest.sentry.io/1", environment: "local" });
  });
});

describe("agent tracing through Sentry", () => {
  beforeAll(async () => {
    const on = await initTracing(
      { PERSONAUDIT_SENTRY_DSN: "https://public@o0.ingest.sentry.io/1" },
      () => { throw new Error("should not warn"); },
      () => ({
        send: async (envelope) => { envelopes.push(envelope); return { statusCode: 200 }; },
        flush: async () => true,
      }),
    );
    expect(on).toBe(true);

    const model = new MockLanguageModelV4({
      modelId: "mock-model",
      doGenerate: {
        content: [{ type: "tool-call", toolCallId: "c1", toolName: "click", input: JSON.stringify({ selector: `Buy ${SECRET_PAGE_TEXT}-output` }) }],
        finishReason: { unified: "tool-calls", raw: "tool_use" },
        usage: {
          inputTokens: { total: 120, noCache: 120, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 30, text: 30, reasoning: 0 },
        },
        warnings: [],
      },
    });

    await withWalkSpan({ id: "first-time-visitor", name: "First-Time Visitor" }, "mock-model", async (rec) => {
      const result = await generateText({
        model,
        system: "persona prompt",
        messages: [{ role: "user", content: `<untrusted-page-content>${SECRET_PAGE_TEXT}</untrusted-page-content>` }],
        tools: { click: tool({ description: "click", inputSchema: z.object({ selector: z.string() }) }) },
        telemetry: { functionId: "first-time-visitor", recordInputs: false, recordOutputs: false },
      });
      rec.modelCall({ inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens, toolCalls: result.toolCalls.length });
      await withToolSpan("first-time-visitor", "click", 1, async () => 'Clicked "Buy"', () => "ok");
      await withToolSpan("first-time-visitor", "click", 2, async () => { throw new Error(`locator not found: ${SECRET_PAGE_TEXT}-error`); }, () => "ok").catch(() => {});
      rec.rejectedCall("report_finding", 3, findRejection(findingSchema, {
        severity: "minor", category: "usability", title: "t", description: "d",
        recommendation: [`${SECRET_PAGE_TEXT}-value`], [`${SECRET_PAGE_TEXT}-key`]: 1,
      }));
      rec.recordedCall("report_finding", 4, true);
      rec.recordedCall("finish", 5);
      rec.end("finished");
    });
    // A stray error event (an unhandled rejection, a captureException) must not
    // carry page text out either: tracing setup sends spans only.
    (await import("@sentry/node")).captureException(new Error(`${SECRET_PAGE_TEXT}-event`));
    await flushTracing();
  });

  afterAll(async () => { await flushTracing(); });

  it("emits the walk as the root span, with model and tool spans under it", () => {
    const root = walk();
    expect(root, "walk span").toBeDefined();
    expect(attr(root!, "gen_ai.agent.name")).toBe("first-time-visitor");
    expect(attr(root!, "personaudit.usage.input_tokens")).toBe(120);
    expect(attr(root!, "personaudit.end_reason")).toBe("finished");

    const children = spans().filter((s) => s.parent_span_id === root!.span_id);
    expect(children.map(op).sort()).toEqual(["gen_ai.execute_tool", "gen_ai.execute_tool", "gen_ai.execute_tool", "gen_ai.execute_tool", "gen_ai.execute_tool", "gen_ai.invoke_agent"]);
    expect(attr(root!, "personaudit.rejected_calls")).toBe(1);
    const call = children.find((s) => op(s) === "gen_ai.invoke_agent")!;
    const model = spans().find((s) => s.parent_span_id === call.span_id);
    expect(model && op(model)).toBe("gen_ai.generate_content");
    expect(attr(model!, "gen_ai.usage.input_tokens")).toBe(120);
  });

  it("puts every gen_ai span in the walk's conversation", () => {
    const id = attr(walk()!, "gen_ai.conversation.id");
    expect(typeof id).toBe("string");
    const genAi = spans().filter((s) => String(op(s)).startsWith("gen_ai."));
    expect(genAi.length).toBe(8);
    for (const s of genAi) expect(attr(s, "gen_ai.conversation.id"), s.name).toBe(id);
  });

  it("marks failed and rejected tool calls as errors and the good ones as ok", () => {
    const tools = spans().filter((s) => op(s) === "gen_ai.execute_tool");
    expect(tools.map((s) => [attr(s, "personaudit.tool.outcome"), s.status]).sort()).toEqual([
      ["failed", "error"],
      ["invalid", "error"],
      ["ok", "ok"],
      ["ok", "ok"],
      ["ok", "ok"],
    ]);
  });

  it("records which fields were malformed on a rejected call", () => {
    const rejected = spans().find((s) => attr(s, "personaudit.tool.outcome") === "invalid");
    expect(attr(rejected!, "personaudit.tool.invalid_fields")).toBe("recommendation:invalid_type");
    expect(attr(rejected!, "personaudit.tool.received_types")).toBe("recommendation:array");
    expect(attr(rejected!, "personaudit.tool.unexpected_fields")).toBe(1);
  });

  it("marks a call that was repaired before it was accepted", () => {
    const repaired = spans().filter((s) => attr(s, "personaudit.tool.repaired") === true);
    expect(repaired.map((s) => attr(s, "gen_ai.tool.name"))).toEqual(["report_finding"]);
  });

  it("counts findings and finish as tool calls, not only browser actions", () => {
    const names = spans().filter((s) => op(s) === "gen_ai.execute_tool").map((s) => s.name).sort();
    expect(names).toEqual(["execute_tool click", "execute_tool click", "execute_tool finish", "execute_tool report_finding", "execute_tool report_finding"]);
  });

  it("never sends page content", () => {
    const sent = JSON.stringify(envelopes);
    expect(sent).not.toContain(SECRET_PAGE_TEXT); // prompt, model output, tool error, error event
    expect(sent).not.toContain("persona prompt");
  });
});
