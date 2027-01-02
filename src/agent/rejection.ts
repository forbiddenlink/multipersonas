import type { z } from "zod";

/** Why a tool call was rejected: wording for the model, and value-free shape for the trace. */
export interface Rejection {
  /** One clause per bad field, for the message the model reads. */
  reason: string;
  /** "field:code" pairs, from our own schema. */
  issues: string[];
  /** "field:shape" pairs: what the model sent there, never the value itself. */
  received: string[];
  /** Fields sent that the tool does not have. A count, because the model writes the names. */
  unexpectedFields: number;
}

function shapeOf(value: unknown): string {
  if (value === undefined) return "missing";
  if (value === null) return "null";
  if (value === "") return "empty";
  return Array.isArray(value) ? "array" : typeof value;
}

function clause(issue: z.core.$ZodIssue, field: string, shape: string): string {
  if (shape === "missing" || shape === "empty") return `${field} is ${shape}`;
  if (issue.code === "invalid_type") return `${field} must be type ${issue.expected}, not ${shape}`;
  if (issue.code === "invalid_value") return `${field} must be one of ${issue.values.map(String).join(", ")}`;
  return `${field} is invalid`;
}

/**
 * Check a tool call against its flat object schema. Undefined when it is valid.
 *
 * Zod reports a missing field and a field of the wrong type with the same code,
 * so the code alone cannot tell the model, or the trace, which one happened.
 */
export function findRejection(schema: z.ZodObject, input: unknown): Rejection | undefined {
  const parsed = schema.safeParse(input);
  if (parsed.success) return undefined;
  const args = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const bad = parsed.error.issues.map((issue) => {
    const key = issue.path[0];
    const field = key === undefined ? "arguments" : String(key);
    return { issue, field, shape: shapeOf(key === undefined ? input : args[field]) };
  });
  return {
    reason: bad.map((b) => clause(b.issue, b.field, b.shape)).join("; "),
    issues: bad.map((b) => `${b.field}:${b.issue.code}`),
    received: bad.map((b) => `${b.field}:${b.shape}`),
    unexpectedFields: Object.keys(args).filter((k) => !Object.hasOwn(schema.shape, k)).length,
  };
}

const LEAKED_FIELD = /<\/\w+>\s*<parameter name="(\w+)">/;
/** Closing tool-call wrappers at the end of a leaked field. HTML in the text stays. */
const trailingTags = (...fields: string[]) =>
  new RegExp(`(?:\\s*</(?:parameter|invoke|function_calls|${fields.join("|")})>)+\\s*$`);

/**
 * Move a field the model wrote inside its neighbour back to where it belongs.
 *
 * Claude sometimes closes a string field with literal tool-call markup and
 * carries on, so `description` ends in `</description><parameter
 * name="recommendation">...` and `recommendation` is missing or empty. Asking
 * again does not help, because the model believes it already sent the field.
 * Only fills a field that is missing or empty. Returns the input itself when
 * there is nothing to repair.
 */
export function repairLeakedField(schema: z.ZodObject, input: unknown): unknown {
  if (typeof input !== "object" || input === null) return input;
  const args = input as Record<string, unknown>;
  for (const [field, value] of Object.entries(args)) {
    const leak = typeof value === "string" ? LEAKED_FIELD.exec(value) : null;
    const target = leak?.[1];
    if (typeof value !== "string" || !leak || !target || !Object.hasOwn(schema.shape, target)) continue;
    const text = value.slice(leak.index + leak[0].length).replace(trailingTags(field, target), "").trim();
    // More markup means more than one field leaked; leave that for the model to resend.
    if (args[target] || !text || LEAKED_FIELD.test(text)) continue;
    return { ...args, [field]: value.slice(0, leak.index).trim(), [target]: text };
  }
  return input;
}
