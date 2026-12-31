import type { GradeReport, GradeRuleHit } from "@engine/grader/score";
import { siteKey } from "@/lib/grade-share";
import { isUuid } from "@/lib/uuid";

export type RuleChange = {
  id: string;
  help: string;
  impact: GradeRuleHit["impact"];
  /** Affected elements in the earlier and the later grade. Zero means the rule did not fire. */
  before: number;
  after: number;
};

export type GradeComparison = {
  before: { grade: GradeReport["grade"]; score: number };
  after: { grade: GradeReport["grade"]; score: number };
  /** In the earlier grade, absent from this one. */
  gone: RuleChange[];
  /** Every page of the earlier grade was reached again, so `gone` can be called fixed. */
  goneVerified: boolean;
  /** In the earlier grade, and this one could not decide them: a person has to look. */
  unclear: RuleChange[];
  /** In this grade, absent from the earlier one. */
  added: RuleChange[];
  /** Every page of this grade was also in the earlier one, so `added` can be called new. */
  addedVerified: boolean;
  /** In both grades. */
  open: RuleChange[];
  /** Pages of the earlier grade that this one did not reach. */
  pagesNotRechecked: number;
};

type ComparableScan = {
  token: string;
  entry_url: string;
  status: string;
  created_at: string;
  report: unknown;
};

/**
 * Cookies, not the address, carry the earlier grade: its token is a credential and addresses
 * reach analytics. One is pending until the grade form queues, one belongs to a result page.
 */
export const REGRADE_COOKIE = "pa_regrade_from";
export const COMPARE_COOKIE = "pa_compare_from";
export const REGRADE_COOKIE_OPTIONS = { path: "/grade", maxAge: 30 * 60, sameSite: "lax" } as const;

export function compareCookieOptions(token: string) {
  return { path: `/grade/${token}`, maxAge: 30 * 24 * 60 * 60, sameSite: "lax" } as const;
}

function writeCookie(name: string, value: string, options: { path: string; maxAge: number }): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value}; Path=${options.path}; Max-Age=${options.maxAge}; SameSite=Lax${secure}`;
}

/** A re-grade was started from this grade. */
export function rememberRegrade(previousToken: string): void {
  writeCookie(REGRADE_COOKIE, previousToken, REGRADE_COOKIE_OPTIONS);
}

/** The re-grade was queued: move the pending earlier grade to the new result page. */
export function carryRegrade(token: string): void {
  const match = new RegExp(`(?:^|;\\s*)${REGRADE_COOKIE}=([^;]*)`).exec(document.cookie);
  const from = previousGradeToken(match?.[1]);
  if (!from) return;
  writeCookie(REGRADE_COOKIE, "", { ...REGRADE_COOKIE_OPTIONS, maxAge: 0 });
  if (from !== token) writeCookie(COMPARE_COOKIE, from, compareCookieOptions(token));
}

/** The earlier grade's token from a cookie or an old `?from=` link. Anything but one well-formed token is ignored. */
export function previousGradeToken(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const token = raw.trim().toLowerCase();
  return isUuid(token) ? token : null;
}

/**
 * One page, however it was linked: www or apex, http or https, trailing slash or anchor.
 * Hash routes (`#/x`, `#!/x`) are separate pages, as the crawler treats them.
 */
function pageKey(url: string): string {
  const site = siteKey(url);
  if (!site) return url;
  const u = new URL(url);
  const hash = /^#!?\//.test(u.hash) ? u.hash.replace(/\/+$/, "") : "";
  const route = hash === "#" || hash === "#!" ? "" : hash;
  return `${site}${u.port ? `:${u.port}` : ""}${u.pathname.replace(/\/+$/, "") || "/"}${u.search}${route}`;
}

function byWeight(a: RuleChange, b: RuleChange): number {
  const order = ["critical", "serious", "moderate", "minor"];
  return (
    order.indexOf(a.impact) - order.indexOf(b.impact) ||
    Math.max(b.before, b.after) - Math.max(a.before, a.after) ||
    a.id.localeCompare(b.id)
  );
}

/** Findings exist but were never itemised: reports stored before the rules field. */
function lacksRules(report: GradeReport): boolean {
  return (report.rules?.length ?? 0) === 0 && report.totalViolations > 0;
}

/**
 * What changed between two grades, by axe rule. Null when the reports cannot be compared.
 *
 * A rule missing from the later grade is only evidence of a fix when the pages it could have
 * fired on were scanned again, so each direction carries its own `verified` flag.
 */
export function compareGrades(before: GradeReport, after: GradeReport): GradeComparison | null {
  if (lacksRules(before) || lacksRules(after)) return null;
  const pagesBefore = new Set((before.perPage ?? []).map((p) => pageKey(p.url)));
  const pagesAfter = new Set((after.perPage ?? []).map((p) => pageKey(p.url)));
  if (pagesBefore.size === 0 || pagesAfter.size === 0) return null;

  const rulesBefore = new Map((before.rules ?? []).map((r) => [r.id, r]));
  const rulesAfter = new Map((after.rules ?? []).map((r) => [r.id, r]));
  const changes = [...new Map([...rulesBefore, ...rulesAfter]).values()]
    .map((rule) => ({
      id: rule.id,
      help: rule.help,
      impact: rule.impact,
      before: rulesBefore.get(rule.id)?.nodes ?? 0,
      after: rulesAfter.get(rule.id)?.nodes ?? 0,
    }))
    .sort(byWeight);

  const pagesNotRechecked = [...pagesBefore].filter((page) => !pagesAfter.has(page)).length;
  const undecided = new Set((after.perPage ?? []).flatMap((p) => (p.manualChecks ?? []).map((c) => c.id)));
  const missing = changes.filter((c) => c.before > 0 && c.after === 0);
  return {
    before: { grade: before.grade, score: before.score },
    after: { grade: after.grade, score: after.score },
    gone: missing.filter((c) => !undecided.has(c.id)),
    goneVerified: pagesNotRechecked === 0,
    unclear: missing.filter((c) => undecided.has(c.id)),
    added: changes.filter((c) => c.before === 0 && c.after > 0),
    addedVerified: [...pagesAfter].every((page) => pagesBefore.has(page)),
    open: changes.filter((c) => c.before > 0 && c.after > 0),
    pagesNotRechecked,
  };
}

/**
 * Compare two stored scans. Both links are capability tokens the visitor already holds, but the
 * pair comes from a cookie the visitor can change, so check it: finished, same site, and in the right order.
 */
export function compareScans(
  previous: ComparableScan | null,
  current: ComparableScan,
): GradeComparison | null {
  if (!previous || previous.token === current.token) return null;
  if (previous.status !== "completed" || current.status !== "completed") return null;
  if (!previous.report || !current.report) return null;
  const site = siteKey(current.entry_url);
  if (!site || siteKey(previous.entry_url) !== site) return null;
  if (Date.parse(previous.created_at) >= Date.parse(current.created_at)) return null;
  return compareGrades(previous.report as GradeReport, current.report as GradeReport);
}
