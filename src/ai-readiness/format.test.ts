import { describe, it, expect } from "vitest";
import { checkAiReadiness } from "./index.js";
import { formatReport, exitCodeFor } from "./format.js";
import { fakeFetch, testOptions } from "./test-helpers.js";

describe("formatReport / exitCodeFor", () => {
  it("prints one line per item with status, reason and a fix for non-passes", async () => {
    const f = fakeFetch({});
    const report = await checkAiReadiness("https://example.com/", testOptions(f.fetch));
    const text = formatReport(report);
    expect(text).toContain("llms-txt");
    expect(text).toMatch(/FAIL/);
    expect(text).toMatch(/Fix:/);
    expect(text).toContain("fail");
  });

  it("maps --fail-on to exit codes", async () => {
    const f = fakeFetch({});
    const report = await checkAiReadiness("https://example.com/", testOptions(f.fetch));
    expect(exitCodeFor(report, undefined)).toBe(0);
    expect(exitCodeFor(report, "fail")).toBe(1);
    expect(exitCodeFor({ ...report, summary: { pass: 8, warn: 1, fail: 0 } }, "fail")).toBe(0);
    expect(exitCodeFor({ ...report, summary: { pass: 8, warn: 1, fail: 0 } }, "warn")).toBe(1);
  });
});
