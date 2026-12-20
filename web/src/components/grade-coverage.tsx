import type { GradeReport } from "@engine/grader/score";
import { displayPath } from "@/lib/format";

/**
 * The honesty note: what this grade does NOT cover. Required on every public grade
 * per DESIGN.md — a redline margin note, not a footnote, so it can't be skimmed past.
 */
export function GradeCoverage({ report }: { report: GradeReport }) {
  const { coverage } = report;
  const split = coverage?.failedPages !== undefined && coverage.beyondLimit !== undefined;
  return (
    <section id="coverage" aria-label="Scan coverage" className="margin-rule border-t border-border pl-8 pt-5 sm:pl-10">
      <h2 className="redline-note">What this grade doesn&apos;t cover</h2>
      {coverage ? (
        <p className="mt-2 text-[0.9375rem] leading-relaxed">
          {report.pagesScanned} page{report.pagesScanned === 1 ? "" : "s"} evaluated with a{" "}
          {coverage.pageLimit}-page limit.
          {coverage.skippedPages > 0 && (
            <>
              {" "}{coverage.skippedPages} discovered {coverage.skippedPages === 1 ? "URL was" : "URLs were"} not evaluated.
              {split ? (
                <> {coverage.failedPages} could not be evaluated. {coverage.beyondLimit} beyond the page limit.</>
              ) : (
                <> This report groups failed checks and URLs beyond the page limit together.</>
              )}
            </>
          )}
        </p>
      ) : (
        <p className="mt-2 text-[0.9375rem] leading-relaxed">
          This older report does not include the page limit or the number of discovered URLs left untested.
        </p>
      )}
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        The grade covers only evaluated public pages and automated axe checks. It does not
        cover every site page, signed-in content, interactive state, or accessibility
        requirement. Automated checks catch a portion of WCAG issues; keyboard and
        screen-reader testing still need a person. Behind-login pages need the CLI.
      </p>
    </section>
  );
}

const DEQUE_STUDY_URL =
  "https://www.deque.com/blog/automated-testing-study-identifies-57-percent-of-digital-accessibility-issues/";

/**
 * One line beside the grade, before anyone screenshots it: what the letter is built from
 * and what it is not. `needsReview` is axe's own "incomplete" count; undefined on reports
 * stored before it was recorded, and then no count is claimed.
 */
export function GradeCoverageNote({ needsReview }: { needsReview: number | undefined }) {
  return (
    <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
      This grade covers automated checks only: a person has to check the rest. Automated tools
      find about 57% of issues by volume (
      <a href={DEQUE_STUDY_URL} target="_blank" rel="noopener noreferrer" className="text-link">
        Deque, 2021 study<span className="sr-only"> (opens in a new tab)</span>
      </a>
      ).
      {needsReview && needsReview > 0 ? (
        <>
          {" "}
          <span className="font-medium text-foreground">
            {needsReview} element{needsReview === 1 ? "" : "s"} {needsReview === 1 ? "needs" : "need"} a human check
          </span>{" "}
          (axe could not decide).
        </>
      ) : null}
    </p>
  );
}

export function GradeManualReview({ report }: { report: GradeReport }) {
  if (!report.needsReview) return null;
  const pages = (report.perPage ?? []).filter((page) => page.manualChecks?.length);

  return (
    <section id="manual-review" aria-labelledby="manual-review-heading" className="scroll-mt-6 border-t border-border pt-6">
      <h2 id="manual-review-heading" className="display text-2xl sm:text-3xl">Manual review</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        These are checks axe-core could not decide. Inspect the affected elements and record your observations separately from the automated grade.
      </p>
      {pages.length ? (
        <div className="mt-4 divide-y divide-border border-y border-border">
          {pages.map((page) => (
            <details key={page.url}>
              <summary className="cursor-pointer break-all py-3 font-mono text-sm">{displayPath(page.url)}</summary>
              <ul className="space-y-3 pb-4 pl-4 text-sm">
                {page.manualChecks?.map((check) => (
                  <li key={check.id}>
                    <p>{check.help} <span className="text-muted-foreground">({check.nodes} {check.nodes === 1 ? "element" : "elements"})</span></p>
                    {check.example && <code className="mt-1 block break-all text-xs text-muted-foreground">{check.example}</code>}
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm">This report recorded the total only. Run a new grade for details by page.</p>
      )}
      <a className="text-link mt-3 inline-flex min-h-11 items-center text-sm" href="/guides/screen-reader-testing">
        Open the manual testing guide
      </a>
    </section>
  );
}
