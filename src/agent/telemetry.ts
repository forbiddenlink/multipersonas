// Agent tracing for persona walks, written against the vendor-neutral
// OpenTelemetry API. With no tracer provider registered (the published CLI,
// the production worker's scan child) every call here is a no-op. A backend
// that registers one (Sentry, via src/telemetry/sentry.ts) gets:
//
//   invoke_agent <persona>            one span per walk, with totals
//     invoke_agent <persona>          per model call (emitted by the AI SDK)
//       generate_content <model>      the provider request (AI SDK)
//     execute_tool <tool>             each browser action the engine runs
//
// Attribute names follow the OpenTelemetry gen_ai semantic conventions, which
// is what Sentry's AI Agents views read. Nothing here records prompts, page
// content, or tool arguments: the page is attacker-controlled third-party data.

import { randomUUID } from "node:crypto";
import { SpanStatusCode, trace, type Span } from "@opentelemetry/api";
import type { Rejection } from "./rejection.js";

const tracer = trace.getTracer("personaudit");

/** How a walk ended. "max_steps" is the cooperative-model failure: it never chose to stop. */
export type WalkEndReason = "finished" | "gave_up" | "max_steps" | "error";

/**
 * How one executed tool call went. "refused" and "paused" are the engine's
 * guards working as designed; "failed" (the page action threw) and "invalid"
 * (the model sent a call the engine rejected) are broken tool calls and mark
 * the span as an error.
 */
export type ToolOutcome = "ok" | "failed" | "invalid" | "refused" | "paused";

/** Per-walk counters, filled in by the engine and written to the walk span when it ends. */
export interface WalkRecorder {
  readonly conversationId: string;
  modelCall(info: ModelCallInfo): void;
  stuckNudge(): void;
  /**
   * A tool call the engine rejected before running it (malformed arguments).
   */
  rejectedCall(toolName: string, step: number, rejection?: Rejection): void;
  /** Count a rejection that already has its span from withToolSpan. */
  rejectedAction(): void;
  /**
   * A valid tool call the engine handles itself with no page action
   * (report_finding, finish). Without a span these vanish from tool counts:
   * a walk that reports one finding and stops would show zero tool calls.
   */
  recordedCall(toolName: string, step: number, repaired?: boolean): void;
  event(name: string, attributes?: Record<string, string | number | boolean>): void;
  end(reason: WalkEndReason): void;
}

export interface ModelCallInfo {
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  toolCalls: number;
  cacheReadTokens?: number | undefined;
  cacheWriteTokens?: number | undefined;
}

export interface WalkTotals {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  zeroToolCallSteps: number;
  stuckNudges: number;
  rejectedCalls: number;
  endReason: WalkEndReason | undefined;
}

export function newWalkTotals(): WalkTotals {
  return { modelCalls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, zeroToolCallSteps: 0, stuckNudges: 0, rejectedCalls: 0, endReason: undefined };
}

/** Fold one model call into the walk totals. */
export function addModelCall(t: WalkTotals, info: ModelCallInfo): void {
  t.modelCalls++;
  t.inputTokens += info.inputTokens ?? 0;
  t.outputTokens += info.outputTokens ?? 0;
  t.cacheReadTokens += info.cacheReadTokens ?? 0;
  t.cacheWriteTokens += info.cacheWriteTokens ?? 0;
  if (info.toolCalls === 0) t.zeroToolCallSteps++;
}

/** Span attributes for a finished walk. Pure, so the arithmetic is unit-tested without a tracer. */
export function walkTotalsAttributes(t: WalkTotals): Record<string, string | number> {
  return {
    "personaudit.model_calls": t.modelCalls,
    // Namespaced, not gen_ai.usage.*: the per-call spans below already carry
    // gen_ai.usage, and repeating it here would double-count in token rollups.
    "personaudit.usage.input_tokens": t.inputTokens,
    "personaudit.usage.output_tokens": t.outputTokens,
    // Read and write share input_tokens' namespace. A walk with reads near 0
    // means the cached prefix (system prompt + tools) is not being reused.
    "personaudit.usage.cache_read_tokens": t.cacheReadTokens,
    "personaudit.usage.cache_write_tokens": t.cacheWriteTokens,
    "personaudit.zero_tool_call_steps": t.zeroToolCallSteps,
    "personaudit.stuck_nudges": t.stuckNudges,
    "personaudit.rejected_calls": t.rejectedCalls,
    "personaudit.end_reason": t.endReason ?? "error",
  };
}

/**
 * Run one persona walk inside a gen_ai.invoke_agent span. The span is active
 * for the whole walk, so the AI SDK's per-call spans and the tool spans nest
 * under it.
 */
export async function withWalkSpan<T>(
  agent: { id: string; name: string },
  modelId: string,
  fn: (rec: WalkRecorder) => Promise<T>,
): Promise<T> {
  const conversationId = randomUUID();
  return tracer.startActiveSpan(`invoke_agent ${agent.id}`, {
    attributes: {
      "sentry.op": "gen_ai.invoke_agent",
      "gen_ai.operation.name": "invoke_agent",
      "gen_ai.agent.name": agent.id,
      "gen_ai.request.model": modelId,
      "gen_ai.conversation.id": conversationId,
      "personaudit.persona.name": agent.name,
    },
  }, async (span: Span) => {
    const totals = newWalkTotals();
    // A tool call with no work to time: the span marks that it happened and how it went.
    const instantToolSpan = (toolName: string, step: number, outcome: "ok" | "invalid", rejection?: Rejection, repaired = false): void => {
      const s = tracer.startSpan(`execute_tool ${toolName}`, { attributes: toolSpanAttributes(agent.id, toolName, step) });
      s.setAttribute("personaudit.tool.outcome", outcome);
      if (rejection) s.setAttributes(rejectionAttributes(rejection));
      if (repaired) s.setAttribute("personaudit.tool.repaired", true);
      if (outcome === "invalid") s.setStatus({ code: SpanStatusCode.ERROR, message: outcome });
      s.end();
    };
    const rec: WalkRecorder = {
      conversationId,
      modelCall: (info) => { addModelCall(totals, info); },
      stuckNudge: () => { totals.stuckNudges++; },
      rejectedCall: (toolName, step, rejection) => {
        totals.rejectedCalls++;
        instantToolSpan(toolName, step, "invalid", rejection);
      },
      rejectedAction: () => { totals.rejectedCalls++; },
      recordedCall: (toolName, step, repaired) => { instantToolSpan(toolName, step, "ok", undefined, repaired); },
      event: (name, attributes) => { span.addEvent(name, attributes); },
      end: (reason) => { totals.endReason ??= reason; },
    };
    try {
      return await fn(rec);
    } catch (error) {
      totals.endReason = "error";
      span.setStatus({ code: SpanStatusCode.ERROR, message: error instanceof Error ? error.name : "error" });
      throw error;
    } finally {
      span.setAttributes(walkTotalsAttributes(totals));
      span.end();
    }
  });
}

/** Field names and codes come from our schema; shapes are type names. No argument values. */
function rejectionAttributes(r: Rejection): Record<string, string | number> {
  return {
    "personaudit.tool.invalid_fields": r.issues.join(","),
    "personaudit.tool.received_types": r.received.join(","),
    "personaudit.tool.unexpected_fields": r.unexpectedFields,
  };
}

function toolSpanAttributes(agentId: string, toolName: string, step: number): Record<string, string | number> {
  return {
    "sentry.op": "gen_ai.execute_tool",
    "gen_ai.operation.name": "execute_tool",
    "gen_ai.tool.name": toolName,
    "gen_ai.agent.name": agentId,
    "personaudit.step": step,
  };
}

/**
 * Run one browser action inside a gen_ai.execute_tool span. The engine runs
 * these itself after generateText returns the tool call, so the AI SDK never
 * sees them; without this span the trace would show the model asking for a
 * click and nothing about whether the click worked.
 */
export async function withToolSpan(
  agentId: string,
  toolName: string,
  step: number,
  fn: () => Promise<string>,
  classify: (result: string) => ToolOutcome,
  rejection?: Rejection,
): Promise<string> {
  return tracer.startActiveSpan(`execute_tool ${toolName}`, {
    attributes: toolSpanAttributes(agentId, toolName, step),
  }, async (span: Span) => {
    try {
      const result = await fn();
      const outcome = classify(result);
      if (rejection) span.setAttributes(rejectionAttributes(rejection));
      span.setAttribute("personaudit.tool.outcome", outcome);
      if (outcome === "invalid") span.setStatus({ code: SpanStatusCode.ERROR, message: outcome });
      return result;
    } catch (error) {
      span.setAttribute("personaudit.tool.outcome", "failed");
      // Name only: Playwright messages quote page markup.
      span.setStatus({ code: SpanStatusCode.ERROR, message: error instanceof Error ? error.name : "error" });
      throw error;
    } finally {
      span.end();
    }
  });
}
