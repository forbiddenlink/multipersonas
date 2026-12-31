import { describe, expect, it } from "vitest";
import type { GradeReport, GradeRuleHit } from "@engine/grader/score";
import { compareGrades, compareScans, previousGradeToken } from "@/lib/grade-compare";

const OLD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NEW = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const rule = (id: string, nodes: number, impact: GradeRuleHit["impact"] = "serious"): GradeRuleHit => ({
  id, nodes, impact, help: `Help for ${id}`, wcagAA: true,
});

function report(pages: string[], rules: GradeRuleHit[], extra: Partial<GradeReport> = {}): GradeReport {
  const total = rules.reduce((n, r) => n + r.nodes, 0);
  return {
    grade: "C", score: 70, pagesScanned: pages.length, totalViolations: total, wcagAAViolations: total,
    byImpact: { critical: 0, serious: total, moderate: 0, minor: 0 },
    perPage: pages.map((url) => ({ url, score: 70, violations: 0 })),
    rules, ...extra,
  };
}

const scan = (token: string, created_at: string, over: Record<string, unknown> = {}) => ({
  token, created_at, entry_url: "https://a.com/", status: "completed",
  report: report(["https://a.com/"], [rule("label", 1)]) as unknown, ...over,
});

describe("compareGrades", () => {
  it("splits rules into gone, added and still open", () => {
    const before = report(["https://a.com/"], [rule("label", 2, "critical"), rule("color-contrast", 9)]);
    const after = report(["https://a.com/"], [rule("color-contrast", 4), rule("link-name", 1)], { grade: "B", score: 88 });
    const diff = compareGrades(before, after)!;
    expect(diff.gone.map((r) => r.id)).toEqual(["label"]);
    expect(diff.added.map((r) => r.id)).toEqual(["link-name"]);
    expect(diff.open).toEqual([expect.objectContaining({ id: "color-contrast", before: 9, after: 4 })]);
    expect(diff).toMatchObject({ goneVerified: true, addedVerified: true, before: { score: 70 }, after: { grade: "B" } });
  });

  it("does not verify a fix when an earlier page was not scanned again", () => {
    const diff = compareGrades(
      report(["https://a.com/", "https://a.com/buy"], [rule("label", 2)]),
      report(["https://a.com/"], []),
    )!;
    expect(diff).toMatchObject({ goneVerified: false, pagesNotRechecked: 1, addedVerified: true });
  });

  it("does not verify a new finding when it may come from a page the earlier grade missed", () => {
    const diff = compareGrades(
      report(["https://a.com/"], []),
      report(["https://a.com/", "https://a.com/buy"], [rule("label", 2)]),
    )!;
    expect(diff).toMatchObject({ goneVerified: true, addedVerified: false });
  });

  it("treats www, scheme, trailing slash and fragment as one page, but not the query", () => {
    const same = compareGrades(report(["http://www.a.com/x/#top"], []), report(["https://a.com/x"], []))!;
    expect(same.goneVerified).toBe(true);
    const other = compareGrades(report(["https://a.com/x?p=1"], []), report(["https://a.com/x?p=2"], []))!;
    expect(other.goneVerified).toBe(false);
  });

  it("refuses reports that never itemised their findings or reached no page", () => {
    const old = report(["https://a.com/"], [], { totalViolations: 5 });
    expect(compareGrades(old, report(["https://a.com/"], []))).toBeNull();
    expect(compareGrades(report([], []), report(["https://a.com/"], []))).toBeNull();
  });
});

describe("compareScans", () => {
  const before = scan(OLD, "2026-12-01T00:00:00Z");
  const after = scan(NEW, "2026-12-02T00:00:00Z");
  it("compares two finished grades of one site in order", () => {
    expect(compareScans(before, after)).not.toBeNull();
    expect(compareScans({ ...before, entry_url: "https://www.a.com/other" }, after)).not.toBeNull();
  });
  it.each([
    ["missing", null],
    ["the same grade", { ...after }],
    ["another site", { ...before, entry_url: "https://b.com/" }],
    ["unfinished", { ...before, status: "running", report: null }],
    ["newer", { ...before, created_at: "2026-12-03T00:00:00Z" }],
  ])("ignores an earlier grade that is %s", (_name, previous) => {
    expect(compareScans(previous, after)).toBeNull();
  });
});

describe("carrying the earlier grade", () => {
  it("accepts only one well-formed token", () => {
    expect(previousGradeToken(OLD.toUpperCase())).toBe(OLD);
    for (const bad of [undefined, "", "x", [OLD, NEW], `${OLD}/..`]) expect(previousGradeToken(bad)).toBeNull();
  });
});

describe("results that cannot be called fixed", () => {
  const page = "https://a.com/";

  it("keeps a hash route apart from the page it sits on", () => {
    for (const route of ["#/settings", "#!/settings"]) {
      const diff = compareGrades(report([page, `${page}${route}`], [rule("label", 1)]), report([page], []))!;
      expect(diff).toMatchObject({ goneVerified: false, pagesNotRechecked: 1 });
    }
    const anchor = compareGrades(report([`${page}#main`], [rule("label", 1)]), report([page], []))!;
    expect(anchor.goneVerified).toBe(true);
  });

  it("does not list a rule as gone when the later grade could not decide it", () => {
    const after = report([page], [], {
      perPage: [{ url: page, score: 100, violations: 0, manualChecks: [{ id: "color-contrast", help: "Contrast", nodes: 2 }] }],
    });
    const diff = compareGrades(report([page], [rule("color-contrast", 3), rule("label", 1)]), after)!;
    expect(diff.gone.map((r) => r.id)).toEqual(["label"]);
    expect(diff.unclear.map((r) => r.id)).toEqual(["color-contrast"]);
  });
});
