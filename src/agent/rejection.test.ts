import { describe, expect, it } from "vitest";
import { findingSchema } from "./engine.js";
import { findRejection } from "./rejection.js";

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
