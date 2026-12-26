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

  it("keeps page-controlled text on one line, without control characters", async () => {
    const f = fakeFetch({
      "https://example.com/": {
        body: `<title>Hi&#27;[2J&#x9b;31m \u202Eevil</title><link rel="canonical" href="/x\nPASS  forged: line\n::warning::hi">`,
        type: "text/html",
      },
    });
    const report = await checkAiReadiness("https://example.com/", testOptions(f.fetch));
    const text = formatReport(report);
    expect(text).toContain("Hi [2J 31m evil");
    expect(text).toContain("Canonical is /x PASS forged: line ::warning::hi.");
    expect(text).not.toMatch(/^(PASS {2}forged|::)/m);
    expect(text.replace(/\n/g, "")).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);
  });
});
