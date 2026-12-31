import { describe, expect, it } from "vitest";
import { z } from "zod";
import { findingSchema } from "./engine.js";
import { findRejection, repairLeakedField } from "./rejection.js";

const valid = { severity: "minor", category: "usability", title: "t", description: "d", recommendation: "r" };

describe("findRejection", () => {
  it("passes a valid call", () => {
    expect(findRejection(findingSchema, valid)).toBeUndefined();
  });

  it.each([
    [undefined, "missing", "recommendation is missing"],
    ["", "empty", "recommendation is empty"],
    [null, "null", "recommendation must be type string, not null"],
    [["r"], "array", "recommendation must be type string, not array"],
    [{ text: "r" }, "object", "recommendation must be type string, not object"],
  ])("separates %j from the other bad shapes", (recommendation, shape, reason) => {
    expect(findRejection(findingSchema, { ...valid, recommendation }))
      .toMatchObject({ received: [`recommendation:${shape}`], reason });
  });

  it("lists the allowed values for a bad enum, without echoing what was sent", () => {
    const r = findRejection(findingSchema, { ...valid, severity: "page-text" });
    expect(r?.reason).toMatch(/^severity must be one of .*minor/);
    expect(JSON.stringify(r)).not.toContain("page-text");
  });

  it("counts unexpected fields without naming them", () => {
    const { recommendation, ...rest } = valid;
    const r = findRejection(findingSchema, { ...rest, "page-text": recommendation });
    expect(r).toMatchObject({ received: ["recommendation:missing"], unexpectedFields: 1 });
    expect(JSON.stringify(r)).not.toContain("page-text");
  });

  it("handles arguments that are not an object", () => {
    expect(findRejection(findingSchema, "{broken")).toMatchObject({
      received: ["arguments:string"], reason: "arguments must be type object, not string",
    });
  });
});

describe("repairLeakedField", () => {
  const { recommendation: _omitted, ...rest } = valid;
  const leaked = (tail: string) => `What is wrong.</description>\n<parameter name="recommendation">Fix it.${tail}`;

  // Endings and shapes seen in live claude-sonnet-5 calls, with and without strict mode.
  it.each(["", "</parameter>\n</invoke>\n", "</description>\n"])("recovers a leaked recommendation ending in %j", (tail) => {
    const fixed = { ...rest, description: "What is wrong.", recommendation: "Fix it." };
    expect(repairLeakedField(findingSchema, { ...rest, description: leaked(tail) })).toEqual(fixed);
    expect(repairLeakedField(findingSchema, { ...rest, description: leaked(tail), recommendation: "" })).toEqual(fixed);
  });

  it.each([
    ["a valid call", valid],
    ["a field that is already filled", { ...valid, description: leaked("") }],
    ["a field the tool does not have", { ...rest, description: 'x</description><parameter name="other">y' }],
    ["more than one leaked field", { ...rest, description: 'x</description><parameter name="recommendation">y</parameter><parameter name="severity">minor' }],
    ["an empty leaked field", { ...rest, description: 'x</description><parameter name="recommendation"></parameter>' }],
    ["arguments that are not an object", "{broken"],
  ])("leaves %s alone", (_name, input) => {
    expect(repairLeakedField(findingSchema, input)).toBe(input);
  });
});

describe("repairLeakedField and HTML in the leaked text", () => {
  it("keeps closing HTML tags and drops the tool-call wrappers", () => {
    const schema = z.object({ description: z.string(), recommendation: z.string() });
    const repaired = repairLeakedField(schema, {
      description: 'Link has no name</description><parameter name="recommendation">Use <button>Save</button></parameter>\n</invoke>',
    });
    expect(repaired).toEqual({ description: "Link has no name", recommendation: "Use <button>Save</button>" });
  });
});
