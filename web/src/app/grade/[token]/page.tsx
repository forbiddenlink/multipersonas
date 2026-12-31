import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { GradeCoverage, GradeCoverageNote, GradeManualReview } from "@/components/grade-coverage";
import { GradeFixFirst } from "@/components/grade-fix-first";
import { rankFixFirst } from "@/lib/grade-fix-first";
import { GradeNextSteps } from "@/components/grade-next-steps";
import { ClaimGrades } from "@/components/claim-grades";
import { SiteFooter } from "@/components/site-footer";
import { notFound } from "next/navigation";
import { getGraderScan } from "@/lib/grade";
import { getGradePersona, type LoadedGradePersona } from "@/lib/grade-persona-load";
import { GradePersonaBlock } from "@/components/grade-persona-block";
import { buttonVariants } from "@/components/ui/button";
import { SiteHeader } from "@/components/site-header";
import { GradePoll } from "@/components/grade-poll";
import { GradeBadgeEmbed } from "@/components/grade-badge-embed";
import { GradeCoverSheet } from "@/components/dossier/grade-cover-sheet";
import { GradeMethodDisclosure } from "@/components/dossier/grade-method";
import { GradeFindingRow } from "@/components/dossier/grade-finding-row";
import { GradeShare } from "@/components/grade-share";
import { GradeArrival, GRADE_HEADING_ID } from "@/components/grade-arrival";
import { hostOf } from "@/lib/grade-share";
import { RegradeLink } from "@/components/regrade-link";
import { compareScans, COMPARE_COOKIE, previousGradeToken, type GradeComparison } from "@/lib/grade-compare";
import { GradeComparisonBlock } from "@/components/grade-comparison";
import { displayPath } from "@/lib/format";
import { scannedAtUtc } from "@/lib/grade-cover";
import { RATE_LIMITS } from "@/lib/limits";
import { EmptyPrompt } from "@/components/forensic/empty-prompt";
import { createClient } from "@/lib/supabase/server";
import { isSoloCheckoutOpen } from "@/lib/founding-checkout";
import { trialPeriodDays } from "@/lib/plans";
import type { GradeReport } from "@engine/grader/score";

type GradeScanStatus = "queued" | "running" | "completed" | "failed";

// Dynamic per-scan metadata so a shared grade link previews the real domain + grade in
// Slack/iMessage/Twitter. Always noindex: the URL is an unguessable capability token, not
// an indexable page — letting search engines crawl it would both leak the graded result
// and pollute the index with token URLs. Social previews don't require indexing.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const scan = await getGraderScan(token);
  const base: Metadata = { robots: { index: false, follow: false } };

  if (!scan) return { ...base, title: "Case file not found" };

  let host = scan.entry_url;
  try {
    host = new URL(scan.entry_url).host;
  } catch {
    /* keep raw entry_url */
  }

  if (scan.status === "failed") {
    return { ...base, title: `Grade failed for ${host}`, description: "The requested accessibility scan could not complete." };
  }

  if (scan.status !== "completed" || !scan.report) {
    return {
      ...base,
      title: `Grading ${host}…`,
      description: `Accessibility grade in progress for ${host}.`,
    };
  }

  const grade = (scan.report as unknown as GradeReport).grade;
  return {
    ...base,
    title: `${host} scored ${grade} on accessibility`,
    description: `Personaudit graded ${host} a ${grade} on its WCAG A/AA axe-core findings. A free, honest letter grade on any public page.`,
  };
}

export default async function GradeResultPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const [{ token }, cookieStore] = await Promise.all([params, cookies()]);
  const previousToken = previousGradeToken(cookieStore.get(COMPARE_COOKIE)?.value);
  const supabase = await createClient();
  const [scan, { data: auth }] = await Promise.all([
    getGraderScan(token),
    supabase.auth.getUser(),
  ]);

  if (!scan) notFound();
  const signedIn = Boolean(auth.user);

  const host = hostOf(scan.entry_url);
  const completedReport =
    scan.status === "completed" && scan.report ? (scan.report as unknown as GradeReport) : null;
  // Optional AI-visitor walk (worker flag GRADE_PERSONA_ENABLED). Null unless one was planned.
  const persona = completedReport ? await getGradePersona(scan.job_id) : null;
  // A broken or deleted earlier grade must never take the finished result down with it.
  const previous =
    completedReport && previousToken ? await getGraderScan(previousToken).catch(() => null) : null;
  const comparison = compareScans(previous, scan);
  const reportTime = scan.completedAt ?? scan.created_at;
  const timeLabel = scan.completedAt ? "Completed" : "Requested";

  return (
    <div className="grade-print-root flex min-h-dvh flex-col pb-[env(safe-area-inset-bottom)]">
      <SiteHeader intent="grade" />

      <main id="main" className="flex-1">
        <div className="frame pb-14 pt-8 sm:pb-20 sm:pt-10">
          <div className="mx-auto max-w-4xl">
            <p className="grade-print-meta font-mono text-sm">
              {scan.entry_url} · {timeLabel} {scannedAtUtc(reportTime)}
            </p>
            <div className="file-tab">
              <span>Case file</span>
              <span className="text-foreground/40">·</span>
              <span className="max-w-[16rem] truncate">{host}</span>
            </div>

            <article className="sheet relative -mt-px p-6 sm:p-8 lg:p-10">
              {/* One h1 for every state. Focus moves here when a polled grade finishes. */}
              <h1
                id={GRADE_HEADING_ID}
                tabIndex={-1}
                className="display break-words text-[clamp(1.6rem,3.4vw,2.3rem)] leading-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ring)]"
              >
                {host} <span className="text-muted-foreground">accessibility grade</span>
              </h1>
              <p className="grade-print-hide mt-2 font-mono text-sm text-muted-foreground">
                {timeLabel} <time dateTime={reportTime}>{scannedAtUtc(reportTime)}</time>
                <span aria-hidden="true"> · </span>
                <span className="break-all">{scan.entry_url}</span>
              </p>

              <GradeArrival
                status={scan.status as GradeScanStatus}
                host={host}
                grade={completedReport?.grade}
                token={token}
                pagesScanned={completedReport?.pagesScanned}
                createdAt={scan.created_at}
                error={scan.error}
              />

              <div className="mt-6">
                {(scan.status === "queued" || scan.status === "running") && (
                  // Soft-refreshes in place (router.refresh) instead of a <meta refresh>
                  // full-page reload, which reset reading position every 5s (WCAG 2.2.1 F5).
                  <GradePoll token={token} status={scan.status} />
                )}

                {scan.status === "failed" && (
                  <div className="border-t-2 border-dashed border-[var(--redline)] pt-5">
                    <h2 className="redline-note">Grade failed</h2>
                    <p className="mt-2 leading-relaxed text-muted-foreground">
                      {scan.error || "Something went wrong while scanning this URL."}
                    </p>
                    <RegradeLink
                      entryUrl={scan.entry_url}
                      fromToken={previousToken ?? undefined}
                      className={buttonVariants({ variant: "outline", size: "lg", className: "mt-5" })}
                    >
                      Try this URL again
                    </RegradeLink>
                  </div>
                )}

                {completedReport && (
                  <GradeReportView
                    token={token}
                    host={host}
                    signedIn={signedIn}
                    entryUrl={scan.entry_url}
                    createdAt={scan.created_at}
                    completedAt={scan.completedAt}
                    report={completedReport}
                    persona={persona}
                    comparison={comparison && previousToken ? { data: comparison, previousToken } : null}
                  />
                )}
              </div>
            </article>
          </div>
        </div>
      </main>
      <SiteFooter />
      {signedIn ? <ClaimGrades /> : null}
    </div>
  );
}

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function GradeReportView({
  token,
  host,
  signedIn,
  entryUrl,
  createdAt,
  completedAt,
  report,
  persona,
  comparison,
}: {
  token: string;
  host: string;
  signedIn: boolean;
  entryUrl: string;
  createdAt: string;
  completedAt: string | null;
  report: GradeReport;
  persona: LoadedGradePersona | null;
  comparison: { data: GradeComparison; previousToken: string } | null;
}) {
  const fixFirstIds = new Set(rankFixFirst(report.rules).map((i) => i.ruleId));
  const retestMinutes = RATE_LIMITS.grade.windowSeconds / 60;

  return (
    <div className="space-y-10">
      {/* The letter, then the limit, then the first fix. The full list comes after. */}
      <header className="space-y-5 border-y-2 border-foreground py-6">
        <GradeCoverSheet report={report} host={host} createdAt={createdAt} completedAt={completedAt} token={token} />
        <GradeCoverageNote needsReview={report.needsReview} />
      </header>

      {comparison ? (
        <GradeComparisonBlock comparison={comparison.data} previousToken={comparison.previousToken} />
      ) : null}

      <GradeCoverage report={report} />

      <GradeFixFirst rules={report.rules} pagesScanned={report.pagesScanned} />

      <div className="grade-print-hide space-y-5">
        <GradeShare token={token} host={host} grade={report.grade} />
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Fixed something? Grade the site again to see what changed. The new grade gets its own
          link, and this one keeps showing this result. Free grades are limited to {RATE_LIMITS.grade.max} every{" "}
          {retestMinutes} minutes.
        </p>
        <nav aria-label="After this grade" className="flex flex-wrap gap-x-5">
          <RegradeLink entryUrl={entryUrl} fromToken={token} className="text-link inline-flex min-h-11 items-center text-sm">
            Re-grade this site
          </RegradeLink>
          <Link href="/grade" className="text-link inline-flex min-h-11 items-center text-sm">
            Grade another site
          </Link>
        </nav>
      </div>

      <nav aria-label="On this sheet" className="grade-print-hide -mt-4 flex flex-wrap gap-x-5 font-mono text-sm">
        {fixFirstIds.size > 0 ? (
          <a href="#fix-first" className="text-link inline-flex min-h-11 items-center">
            Fix these first
          </a>
        ) : null}
        <a href="#findings" className="text-link inline-flex min-h-11 items-center">
          Findings
        </a>
        <a href="#pages" className="text-link inline-flex min-h-11 items-center">
          Pages
        </a>
        <a href="#coverage" className="text-link inline-flex min-h-11 items-center">
          Coverage
        </a>
        <a href="#method" className="text-link inline-flex min-h-11 items-center">
          Method
        </a>
      </nav>

      <section id="findings" aria-labelledby="findings-heading" className="scroll-mt-6 space-y-8">
        <h2 id="findings-heading" className="display text-2xl sm:text-3xl">
          Findings
        </h2>

        {/* Named rules: the traceable table behind the composite. Older stored reports
            may omit this (pre-rules field); skip gracefully. */}
        {report.rules && report.rules.length > 0 ? (
          <div>
            <h3 className="label-mono">All findings</h3>
            <ul className="mt-4 border-t border-border">
              {report.rules.map((rule) => (
                <GradeFindingRow
                  key={rule.id}
                  fixFirst={fixFirstIds.has(rule.id)}
                  ruleId={rule.id}
                  severity={rule.impact}
                  help={rule.help}
                  nodes={rule.nodes}
                  wcagAA={rule.wcagAA}
                  examples={rule.examples}
                />
              ))}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Counts are affected elements. {plural(report.wcagAAViolations, "element")} fail
              a rule tagged WCAG 2.x A/AA
              {report.scoring === "wcag-a-aa" ? ", and only those set the grade" : ""}.
              {report.totalViolations > report.wcagAAViolations
                ? " The rest are axe best-practice rules: worth fixing, but not success criteria."
                : ""}
            </p>
          </div>
        ) : (
          <EmptyPrompt prompt="No violations on the pages we reached." hint="Zero findings from axe-core across every evaluated public page." />
        )}
      </section>

      {(report.perPage?.length ?? 0) > 0 && (
        <section id="pages" aria-labelledby="pages-heading" className="scroll-mt-6">
          <h2 id="pages-heading" className="display text-2xl sm:text-3xl">
            Pages
          </h2>
          <table className="mt-4 w-full border-t-2 border-foreground font-mono text-sm">
            <caption className="sr-only">Pages reached, with WCAG A/AA failures and score per page</caption>
            <thead>
              <tr className="text-left">
                <th scope="col" className="label-mono py-2 pr-3 font-normal">Page</th>
                <th scope="col" className="label-mono py-2 pr-3 font-normal">WCAG A/AA</th>
                <th scope="col" className="label-mono py-2 text-right font-normal">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border border-t border-border">
              {report.perPage.map((p) => (
                <tr key={p.url}>
                  <td className="max-w-0 py-2.5 pr-3">
                    <span className="block truncate" title={p.url}>{displayPath(p.url)}</span>
                  </td>
                  <td className="whitespace-nowrap py-2.5 pr-3">
                    <PageOutcome wcagViolations={p.wcagViolations} violations={p.violations} />
                  </td>
                  <td className="whitespace-nowrap py-2.5 text-right tabular-nums">
                    {p.score}
                    <span className="text-muted-foreground">/100</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <GradeManualReview report={report} />

      {persona && <GradePersonaBlock persona={persona} />}

      <section id="method" aria-labelledby="method-heading" className="scroll-mt-6 space-y-6">
        <h2 id="method-heading" className="display text-2xl sm:text-3xl">
          Method
        </h2>
        <GradeMethodDisclosure report={report} />
        <p className="text-sm">
          <Link href="/method" className="text-link inline-flex min-h-11 items-center">
            Read the full method
          </Link>
        </p>
      </section>

      {/* Save the site and re-grade later. The checklist prints; the buttons inside carry grade-print-hide. */}
      <GradeNextSteps
        signedIn={signedIn}
        pagesScanned={report.pagesScanned}
        entryUrl={entryUrl}
        soloOpen={isSoloCheckoutOpen()}
        trialDays={trialPeriodDays()}
      />

      {/* Embed badge + share link */}
      <div className="grade-print-hide">
        <GradeBadgeEmbed token={token} host={host} />
      </div>
    </div>
  );
}

/** Per-page WCAG result as glyph plus words. Older reports lack the WCAG-only count. */
function PageOutcome({
  wcagViolations,
  violations,
}: {
  wcagViolations: number | undefined;
  violations: number;
}) {
  if (wcagViolations === undefined) {
    return (
      <span className="text-muted-foreground">
        <span aria-hidden="true">● </span>
        {plural(violations, "element")} flagged
      </span>
    );
  }
  if (wcagViolations === 0) {
    return (
      <span style={{ color: "var(--primary)" }}>
        <span aria-hidden="true">✓ </span>
        none found
      </span>
    );
  }
  return (
    <span style={{ color: "var(--severity-critical)" }}>
      <span aria-hidden="true">■ </span>
      {plural(wcagViolations, "element")}
    </span>
  );
}
