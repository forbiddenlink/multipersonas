import type { GradeReport } from "@engine/grader/score";
import type { ClaimedGrade } from "@/lib/grade";

export const SHARE_FALLBACK_ORIGIN = "https://personaudit.com";

/** Hostname for display; falls back to the raw entry URL when it does not parse. */
export function hostOf(entryUrl: string): string {
  try {
    return new URL(entryUrl).host;
  } catch {
    return entryUrl;
  }
}

/** Honest share copy: states what was measured, never a compliance claim. */
export function shareText(host: string, grade: GradeReport["grade"]): string {
  return `${host} scored ${grade} on Personaudit's automated accessibility grade`;
}

export function linkedInShareUrl(resultUrl: string): string {
  return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(resultUrl)}`;
}

export function xShareUrl(text: string, resultUrl: string): string {
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(resultUrl)}`;
}

/**
 * Path to the grade form prefilled with a URL for a re-grade. Pass the finished grade's token
 * and the new result shows what changed since it.
 */
export function regradePath(entryUrl: string, fromToken?: string): string {
  const path = `/grade?url=${encodeURIComponent(entryUrl)}`;
  return fromToken ? `${path}&from=${encodeURIComponent(fromToken)}` : path;
}

/**
 * axe-core's own `helpUrl` points at dequeuniversity.com/rules/axe/<major.minor>/<id>,
 * with the version of the installed engine. Keep this in step with the axe-core the
 * crawler runs (a test compares it to the installed package).
 */
export const AXE_DOCS_VERSION = "4.14";

export function dequeRuleUrl(ruleId: string): string {
  return `https://dequeuniversity.com/rules/axe/${AXE_DOCS_VERSION}/${encodeURIComponent(ruleId)}`;
}

/** Hostname without a leading "www.", so the apex and www forms count as one site. */
export function siteKey(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Saved grades whose entry URL is on the same site as a project, so a project can show
 * the free grades its owner ran against it. Other subdomains are different sites.
 */
export function gradesForSite(grades: ClaimedGrade[], siteUrl: string): ClaimedGrade[] {
  const key = siteKey(siteUrl);
  if (!key) return [];
  return grades.filter((grade) => siteKey(grade.entry_url) === key);
}

/**
 * For each saved grade: whether it is the newest of its page, and the letter it moved from when
 * the page's previous grade was different. Only the same URL is compared, because another page of
 * the site is a different scan. Newest grade first, as `listGraderScansForUser` returns them.
 */
export function gradeTrend(grades: ClaimedGrade[]): Map<string, { latest: boolean; changedFrom: string | null }> {
  return new Map(
    grades.map((grade, i) => {
      const samePage = (other: ClaimedGrade) => other.entry_url === grade.entry_url;
      const previous = grades.slice(i + 1).find((other) => samePage(other) && other.letter)?.letter ?? null;
      return [
        grade.token,
        {
          latest: !grades.slice(0, i).some(samePage),
          changedFrom: grade.letter && previous !== grade.letter ? previous : null,
        },
      ];
    }),
  );
}
