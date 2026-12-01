import { describe, it, expect } from "vitest";
import { computeGrade, IMPACT_WEIGHT, withCurrentSeverityCap, type GradeReport, type GradeRuleHit, type PageAxe } from "./score.js";

const emptyImpacts = { critical: 0, serious: 0, moderate: 0, minor: 0 };

describe("computeGrade", () => {
  it("gives a clean page an A (all passes, no violations)", () => {
    const pages: PageAxe[] = [
      { url: "https://x.test/", violationsByImpact: { ...emptyImpacts }, passCount: 40, wcagAAViolations: 0 },
    ];
    const r = computeGrade(pages);
    expect(r.grade).toBe("A");
    expect(r.score).toBe(100);
    expect(r.totalViolations).toBe(0);
  });

  it("weights criticals 8x heavier than minors", () => {
    const withCritical = computeGrade([
      { url: "a", violationsByImpact: { ...emptyImpacts, critical: 1 }, passCount: 10, wcagAAViolations: 1 },
    ]);
    const withMinor = computeGrade([
      { url: "a", violationsByImpact: { ...emptyImpacts, minor: 1 }, passCount: 10, wcagAAViolations: 0 },
    ]);
    expect(withCritical.score).toBeLessThan(withMinor.score);
    expect(IMPACT_WEIGHT.critical / IMPACT_WEIGHT.minor).toBe(8);
  });

  it("score is passWeight/(passWeight+violationWeight)*100", () => {
    // passCount 10 (weight 10), 1 serious (weight 2) -> 10/12 = 83.33 -> 83
    const r = computeGrade([
      { url: "a", violationsByImpact: { ...emptyImpacts, serious: 1 }, passCount: 10, wcagAAViolations: 1 },
    ]);
    expect(r.score).toBe(83);
    expect(r.grade).toBe("C"); // 83 is in [70,85)
  });

  it("site score is the mean of per-page scores, not violation-count weighted", () => {
    const r = computeGrade([
      { url: "a", violationsByImpact: { ...emptyImpacts }, passCount: 10, wcagAAViolations: 0 }, // 100
      { url: "b", violationsByImpact: { ...emptyImpacts, critical: 10 }, passCount: 10, wcagAAViolations: 10 }, // 10/(10+40)=20
    ]);
    expect(r.score).toBe(60); // (100+20)/2
    expect(r.pagesScanned).toBe(2);
  });

  it("empty input returns F/0 without throwing", () => {
    const r = computeGrade([]);
    expect(r.grade).toBe("F");
    expect(r.score).toBe(0);
    expect(r.rules).toEqual([]);
  });

  it("best-practice-only findings do not lower the letter (example.com regression)", () => {
    // A sparse page: few passing checks, three best-practice rules, zero WCAG A/AA.
    // The old composite counted every node and graded this D 53.
    const r = computeGrade([
      {
        url: "https://example.com/",
        violationsByImpact: { ...emptyImpacts, moderate: 9 },
        passCount: 10,
        wcagAAViolations: 0,
        rules: [
          { id: "landmark-one-main", impact: "moderate", nodes: 1, help: "Document should have one main landmark", wcagAA: false },
          { id: "page-has-heading-one", impact: "moderate", nodes: 1, help: "Page should contain a level-one heading", wcagAA: false },
          { id: "region", impact: "moderate", nodes: 7, help: "All page content should be contained by landmarks", wcagAA: false },
        ],
      },
    ]);
    expect(r.grade).toBe("A");
    expect(r.score).toBe(100);
    expect(r.scoring).toBe("wcag-a-aa");
    expect(r.totalViolations).toBe(9);
    expect(r.bestPracticeViolations).toBe(9);
    expect(r.wcagAAViolations).toBe(0);
  });

  it("WCAG A/AA findings still drive the score with impact weights", () => {
    // 10 passes, one serious WCAG node (weight 2) plus 5 best-practice nodes that must not count.
    const r = computeGrade([
      {
        url: "a",
        violationsByImpact: { ...emptyImpacts, serious: 1, moderate: 5 },
        passCount: 10,
        wcagAAViolations: 1,
        rules: [
          { id: "color-contrast", impact: "serious", nodes: 1, help: "Elements must meet minimum color contrast", wcagAA: true },
          { id: "region", impact: "moderate", nodes: 5, help: "All page content should be contained by landmarks", wcagAA: false },
        ],
      },
    ]);
    expect(r.score).toBe(83); // 10 / (10 + 2)
    expect(r.grade).toBe("C");
    expect(r.perPage[0]).toMatchObject({ violations: 6, wcagViolations: 1, score: 83 });
  });

  it("aggregates per-page rule hits by id", () => {
    const r = computeGrade([
      {
        url: "a",
        violationsByImpact: { ...emptyImpacts, moderate: 2 },
        passCount: 10,
        wcagAAViolations: 0,
        rules: [
          { id: "region", impact: "moderate", nodes: 1, help: "All page content must be contained by landmarks", wcagAA: false },
          { id: "landmark-one-main", impact: "moderate", nodes: 1, help: "Document should have one main landmark", wcagAA: false },
        ],
      },
      {
        url: "b",
        violationsByImpact: { ...emptyImpacts, moderate: 1 },
        passCount: 10,
        wcagAAViolations: 0,
        rules: [
          { id: "region", impact: "moderate", nodes: 1, help: "All page content must be contained by landmarks", wcagAA: false },
        ],
      },
    ]);
    expect(r.rules).toHaveLength(2);
    const region = r.rules.find((x) => x.id === "region");
    expect(region?.nodes).toBe(2);
    expect(region?.wcagAA).toBe(false);
  });
});

describe("computeGrade rule examples", () => {
  it("merges examples across pages and caps them at three per rule", () => {
    const hit = (url: string, n: number) => ({
      id: "link-name", impact: "serious" as const, nodes: n, help: "Links need names", wcagAA: true,
      examples: Array.from({ length: n }, (_, i) => ({ url, target: `a.l${i}`, html: `<a class="l${i}"></a>` })),
    });
    const r = computeGrade([
      { url: "https://x.test/", violationsByImpact: { ...emptyImpacts, serious: 2 }, passCount: 10, wcagAAViolations: 2, rules: [hit("https://x.test/", 2)] },
      { url: "https://x.test/b", violationsByImpact: { ...emptyImpacts, serious: 2 }, passCount: 10, wcagAAViolations: 2, rules: [hit("https://x.test/b", 2)] },
    ]);
    expect(r.rules).toMatchObject([{ nodes: 4 }]);
    expect(r.rules.at(0)?.examples?.map((e) => e.url)).toEqual(["https://x.test/", "https://x.test/", "https://x.test/b"]);
  });
});


describe("computeGrade cross-page rule facts", () => {
  const hit = (targets: string[], extra: Partial<GradeRuleHit> = {}): GradeRuleHit => ({
    id: "button-name",
    impact: "critical",
    nodes: targets.length,
    help: "Buttons must have discernible text",
    wcagAA: true,
    targets,
    ...extra,
  });
  const page = (url: string, rule: GradeRuleHit): PageAxe => ({
    url,
    violationsByImpact: { ...emptyImpacts, critical: rule.nodes },
    passCount: 10,
    wcagAAViolations: rule.nodes,
    rules: [rule],
  });

  it("counts the pages a rule fired on", () => {
    const r = computeGrade([page("a", hit(["#x"])), page("b", hit(["#x"])), page("c", hit(["#y"]))]);
    expect(r.rules[0]?.pages).toBe(3);
  });

  it("reports a selector that repeats across pages as the shared target", () => {
    const r = computeGrade([
      page("a", hit(["header .menu-btn", "#a1"])),
      page("b", hit(["header .menu-btn"])),
      page("c", hit(["header .menu-btn", "#c1"])),
    ]);
    expect(r.rules[0]?.sharedTarget).toEqual({ target: "header .menu-btn", pages: 3 });
  });

  it("reports no shared target when a selector appears on only one page", () => {
    const r = computeGrade([page("a", hit(["#a", "#b", "#c"])), page("b", hit(["#d"]))]);
    expect(r.rules[0]?.sharedTarget).toBeUndefined();
  });

  it("does not store the per-page target list on the aggregated report", () => {
    const r = computeGrade([page("a", hit(["#x"])), page("b", hit(["#x"]))]);
    expect(r.rules[0]).not.toHaveProperty("targets");
  });

  it("still aggregates hits from older fixtures that carry no targets", () => {
    const r = computeGrade([page("a", hit([], { targets: undefined, nodes: 2 })), page("b", hit([], { targets: undefined, nodes: 1 }))]);
    expect(r.rules[0]).toMatchObject({ nodes: 3, pages: 2 });
    expect(r.rules[0]?.sharedTarget).toBeUndefined();
  });
});

describe("computeGrade needs-review count", () => {
  const base = { violationsByImpact: { ...emptyImpacts }, passCount: 10, wcagAAViolations: 0 };

  it("sums axe incomplete elements across pages", () => {
    const r = computeGrade([{ url: "a", ...base, incompleteNodes: 4 }, { url: "b", ...base, incompleteNodes: 2 }]);
    expect(r.needsReview).toBe(6);
  });

  it("leaves the field absent when no page recorded it (old data)", () => {
    const r = computeGrade([{ url: "a", ...base }]);
    expect(r).not.toHaveProperty("needsReview");
  });

  it("keeps a recorded zero", () => {
    expect(computeGrade([{ url: "a", ...base, incompleteNodes: 0 }]).needsReview).toBe(0);
  });
});

describe("computeGrade severity cap", () => {
  const rule = (impact: "critical" | "serious" | "moderate", wcagAA = true): GradeRuleHit => ({
    id: `${impact}-rule`, impact, nodes: 1, help: "h", wcagAA,
  });
  const clean = (url: string): PageAxe => ({ url, violationsByImpact: { ...emptyImpacts }, passCount: 200, wcagAAViolations: 0, rules: [] });

  it("holds a site with a critical WCAG failure at C even when the score is in the A band (W3C bad demo)", () => {
    const pages = [
      ...Array.from({ length: 9 }, (_, i) => clean(`p${i}`)),
      { url: "bad", violationsByImpact: { ...emptyImpacts, critical: 1 }, passCount: 200, wcagAAViolations: 1, rules: [rule("critical")] },
    ];
    const r = computeGrade(pages);
    expect(r.score).toBeGreaterThanOrEqual(95);
    expect(r.grade).toBe("C");
    expect(r.cappedBy).toEqual({ impact: "critical", maxGrade: "C" });
  });

  it("holds a serious WCAG failure at B", () => {
    const r = computeGrade([
      { url: "a", violationsByImpact: { ...emptyImpacts, serious: 1 }, passCount: 400, wcagAAViolations: 1, rules: [rule("serious")] },
    ]);
    expect(r.grade).toBe("B");
    expect(r.cappedBy?.impact).toBe("serious");
  });

  it("never raises a letter the score already put lower", () => {
    const r = computeGrade([
      { url: "a", violationsByImpact: { ...emptyImpacts, critical: 10 }, passCount: 10, wcagAAViolations: 10, rules: [{ ...rule("critical"), nodes: 10 }] },
    ]);
    expect(r.grade).toBe("F");
    expect(r.cappedBy).toBeUndefined();
  });

  it("does not cap for best-practice rules or moderate WCAG failures", () => {
    const r = computeGrade([
      { url: "a", violationsByImpact: { ...emptyImpacts, critical: 1, moderate: 1 }, passCount: 400, wcagAAViolations: 1, rules: [rule("critical", false), rule("moderate")] },
    ]);
    expect(r.grade).toBe("A");
    expect(r.cappedBy).toBeUndefined();
  });

  it("caps older pages without rule data from their WCAG counts", () => {
    const r = computeGrade([
      { url: "a", violationsByImpact: { ...emptyImpacts, critical: 1 }, passCount: 400, wcagAAViolations: 1 },
    ]);
    expect(r.grade).toBe("C");
  });
});

describe("withCurrentSeverityCap (stored reports)", () => {
  const rule = (impact: GradeRuleHit["impact"], wcagAA = true): GradeRuleHit =>
    ({ id: `r-${impact}`, impact, nodes: 1, help: "h", wcagAA });
  const stored = (grade: GradeReport["grade"], rules: GradeRuleHit[]) =>
    ({ grade, rules } as Pick<GradeReport, "grade" | "rules" | "cappedBy">);

  it("lowers a pre-cap A with a critical WCAG failure to C, marked as capped on read", () => {
    // The 2026-10-06 W3C "bad" demo permalink: A 98 with critical image-alt, button-name, aria-allowed-attr.
    const out = withCurrentSeverityCap(stored("A", [rule("critical"), rule("moderate", false)]));
    expect(out.grade).toBe("C");
    expect(out.cappedBy).toEqual({ impact: "critical", maxGrade: "C" });
    expect(out.cappedOnRead).toBe(true);
  });

  it("holds a pre-cap A with only a serious failure at B", () => {
    expect(withCurrentSeverityCap(stored("A", [rule("serious")])).grade).toBe("B");
  });

  it("ignores best-practice rules, which never move the letter", () => {
    const out = withCurrentSeverityCap(stored("A", [rule("critical", false)]));
    expect(out.grade).toBe("A");
    expect(out.cappedOnRead).toBeUndefined();
  });

  it("never raises a letter that is already below the cap", () => {
    expect(withCurrentSeverityCap(stored("D", [rule("critical")])).grade).toBe("D");
  });

  it("leaves reports that already recorded a cap untouched", () => {
    const report = { ...stored("C", [rule("critical")]), cappedBy: { impact: "critical" as const, maxGrade: "C" as const } };
    expect(withCurrentSeverityCap(report)).toBe(report);
  });

  it("matches what computeGrade would decide for the same failures", () => {
    const page: PageAxe = {
      url: "https://x.test/", passCount: 400, wcagAAViolations: 1,
      violationsByImpact: { critical: 1, serious: 0, moderate: 0, minor: 0 },
      rules: [rule("critical")],
    };
    const fresh = computeGrade([page]);
    const legacy = withCurrentSeverityCap(stored("A", fresh.rules));
    expect(legacy.grade).toBe(fresh.grade);
  });

  describe("legacy reports with counts but no rule detail (#275)", () => {
    const counts = (rules: GradeRuleHit[] | undefined, total: number, wcag: number, byImpact: Partial<GradeReport["byImpact"]>) => ({
      grade: "A" as const, score: 98, totalViolations: total, wcagAAViolations: wcag,
      byImpact: { ...emptyImpacts, ...byImpact }, ...(rules ? { rules } : {}),
    });

    it.each([["missing", undefined], ["empty", []]] as const)("caps when rules are %s and counts prove a critical WCAG failure", (_label, rules) => {
      const out = withCurrentSeverityCap(counts(rules as GradeRuleHit[] | undefined, 1, 1, { critical: 1 }));
      expect(out.grade).toBe("C");
      expect(out.cappedOnRead).toBe(true);
      expect(out.score).toBe(98);
    });

    it("does not cap when the critical violation could be a best-practice one", () => {
      const out = withCurrentSeverityCap(counts(undefined, 2, 1, { critical: 1, moderate: 1 }));
      expect(out.grade).toBe("A");
    });

    it("caps serious at B when serious outnumbers every non-WCAG violation", () => {
      expect(withCurrentSeverityCap(counts([], 3, 2, { serious: 2, minor: 1 })).grade).toBe("B");
    });

    it("leaves a report with no WCAG violations alone", () => {
      const report = counts(undefined, 2, 0, { critical: 2 });
      expect(withCurrentSeverityCap(report)).toBe(report);
    });
  });
});
