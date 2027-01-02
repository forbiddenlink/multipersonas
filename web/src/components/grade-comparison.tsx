import { SeverityChip } from "@/components/forensic/severity-chip";
import { findingAnchor } from "@/components/grade-fix-first";
import type { GradeComparison, RuleChange } from "@/lib/grade-compare";

function elements(n: number): string {
  return `${n} element${n === 1 ? "" : "s"}`;
}

function openLabel(rule: RuleChange): string {
  if (rule.after === rule.before) return `${elements(rule.after)}, unchanged`;
  return `${rule.before} to ${elements(rule.after)}`;
}

function Changes({
  title,
  rules,
  detail,
  linked = false,
}: {
  title: string;
  rules: RuleChange[];
  detail: (rule: RuleChange) => string;
  /** The rule is in this report, so it has a row in the findings list below. */
  linked?: boolean;
}) {
  if (rules.length === 0) return null;
  return (
    <div>
      <h3 className="label-mono">{title}</h3>
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {rules.map((rule) => (
          <li key={rule.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
            <SeverityChip severity={rule.impact} />
            <span className="min-w-0 flex-1 basis-56">
              {linked ? (
                <a href={`#${findingAnchor(rule.id)}`} className="text-link">
                  {rule.help}
                </a>
              ) : (
                rule.help
              )}
            </span>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">{detail(rule)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What changed since the grade this one was started from. */
export function GradeComparisonBlock({
  comparison,
  previousToken,
}: {
  comparison: GradeComparison;
  previousToken: string;
}) {
  const { before, after, gone, goneVerified, unclear, added, addedVerified, open, pagesNotRechecked } = comparison;
  const goneWord = goneVerified ? "fixed" : "not seen this time";
  const addedWord = addedVerified ? "new" : "not seen before";
  const counts: [number, string][] = [
    [gone.length, goneWord],
    [added.length, addedWord],
    [open.length, "still open"],
  ];

  return (
    <section aria-labelledby="changes-heading" className="space-y-5">
      <div>
        <h2 id="changes-heading" className="display text-2xl sm:text-3xl">
          Since your last grade
        </h2>
        <p className="mt-2 font-mono text-sm tabular-nums">
          {before.grade} {before.score}/100 to {after.grade} {after.score}/100
          <span aria-hidden="true"> · </span>
          <a href={`/grade/${previousToken}`} className="text-link">
            See the earlier grade
          </a>
        </p>
      </div>
      <dl className="grid grid-cols-3 border-y-2 border-foreground">
        {counts.map(([count, label], i) => (
          <div key={label} className={`flex flex-col-reverse justify-end py-4 ${i > 0 ? "border-l border-border pl-3 sm:pl-5" : "pr-3"}`}>
            <dt className="mt-1 text-sm text-muted-foreground">{label}</dt>
            <dd className="display text-4xl leading-none tabular-nums sm:text-5xl">{count}</dd>
          </div>
        ))}
      </dl>
      {pagesNotRechecked > 0 ? (
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {pagesNotRechecked === 1 ? "1 page" : `${pagesNotRechecked} pages`} from the earlier grade{" "}
          {pagesNotRechecked === 1 ? "was" : "were"} not reached this time, so nothing here is
          counted as fixed.
        </p>
      ) : null}
      <Changes
        title={goneVerified ? "Fixed" : "Not seen this time"}
        rules={gone}
        detail={(rule) => `was ${elements(rule.before)}`}
      />
      <Changes title="Needs a manual check" rules={unclear} detail={(rule) => `was ${elements(rule.before)}`} />
      <Changes
        title={addedVerified ? "New" : "Not seen before"}
        rules={added}
        detail={(rule) => elements(rule.after)}
        linked
      />
      <Changes title="Still open" rules={open} detail={openLabel} linked />
    </section>
  );
}
