import Link from "next/link";
import { SeverityChip } from "@/components/forensic/severity-chip";
import { ExamplePageView } from "@/components/dossier/persona-lineup";
import { exampleGrade, exampleGradeAfterFix } from "@/lib/example-page";
import { rankFixFirst } from "@/lib/grade-fix-first";

const PANEL = "min-w-0 border-foreground p-5 sm:p-6";

/**
 * What the grade form gives back, drawn with the same scorer and fix text a real report uses:
 * the page with its fault, the letter, the first fix, and the letter once it is fixed. It shows
 * letters and never a score, because the example's passed-check count is made up.
 */
export function ReportPreview() {
  const before = exampleGrade();
  const after = exampleGradeAfterFix();
  const [fix] = rankFixFirst(before.rules);

  return (
    <figure aria-labelledby="report-preview-caption" className="border-[3px] border-foreground bg-card">
      <figcaption
        id="report-preview-caption"
        className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 bg-foreground px-5 py-2.5 text-background sm:px-6"
      >
        <span className="font-bold">Example report</span>
        <span className="text-sm">A made-up checkout page, graded by the real scorer</span>
      </figcaption>

      <div className="grid lg:grid-cols-[minmax(0,0.85fr)_minmax(0,0.75fr)_minmax(0,1.4fr)]">
        <div className={`${PANEL} hidden bg-muted lg:block`}>
          <div aria-hidden="true">
            <ExamplePageView />
          </div>
          <p className="sr-only">
            The example page: a checkout form with an error message. The button that dismisses the
            error has no name.
          </p>
        </div>

        <div className={`${PANEL} flex items-center gap-5 lg:flex-col lg:items-start lg:justify-between lg:border-l-[3px]`}>
          <p className="display shrink-0 text-[clamp(7rem,15vw,13rem)] leading-[0.78] tracking-[-0.04em]">
            <span className="sr-only">Grade </span>
            {before.grade}
          </p>
          {before.cappedBy ? (
            <p className="text-lg font-bold leading-snug">
              One {before.cappedBy.impact} failure holds the letter at {before.cappedBy.maxGrade}.
            </p>
          ) : null}
        </div>

        {fix ? (
          <div className={`${PANEL} flex flex-col border-t-[3px] lg:border-l-[3px] lg:border-t-0`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="label-mono">Fix this first</p>
              <SeverityChip severity={fix.impact} />
            </div>
            <h3 className="display mt-3 text-2xl leading-tight sm:text-3xl">{fix.title}</h3>
            <p className="mt-3 leading-relaxed">{fix.why}</p>
            {fix.fix ? (
              <p className="mt-2 leading-relaxed">
                <strong>Fix:</strong> {fix.fix}
              </p>
            ) : null}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-6">
              <p className="flex items-center gap-3 border-t border-border pt-4">
                <span className="display text-4xl leading-none">
                  {before.grade}
                  <span aria-hidden="true" className="mx-2 text-muted-foreground">→</span>
                  <span className="sr-only"> to </span>
                  <span className="text-primary">{after.grade}</span>
                </span>
                <span className="text-sm leading-snug">
                  Grade it again after the fix
                  <br />
                  and see what changed.
                </span>
              </p>
              <Link href="/sample-report" className="text-link inline-flex min-h-11 items-center font-semibold">
                Read a full sample report
              </Link>
            </div>
          </div>
        ) : null}
      </div>
    </figure>
  );
}
