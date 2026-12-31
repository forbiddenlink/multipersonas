import Link from "next/link";
import { formatShortDate } from "@/lib/format";
import { formatLocation } from "@/lib/format-location";
import type { OutcomeChange, PersonaComparison } from "@/lib/persona-comparison";

const CHANGE: Record<OutcomeChange, { glyph: string; label: string; color: string }> = {
  improved: { glyph: "+", label: "better", color: "var(--severity-minor)" },
  worse: { glyph: "−", label: "worse", color: "var(--severity-critical)" },
  changed: { glyph: "~", label: "changed", color: "var(--foreground)" },
  same: { glyph: "=", label: "same", color: "var(--foreground)" },
};

function replayHref(runId: string, personaId: string, step: number): string {
  return `/audits/${runId}?persona=${encodeURIComponent(personaId)}&step=${step}`;
}

function Pages({ title, urls }: { title: string; urls: string[] }) {
  if (urls.length === 0) return null;
  return (
    <div className="px-4 py-3">
      <h3 className="label-mono">{title}</h3>
      <ul className="mt-1.5 space-y-1">
        {urls.map((url) => (
          <li key={url} className="break-all font-mono text-[13px]">
            {formatLocation(url)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * What changed for each persona since the earlier run of the same URL, task and personas.
 * AI opinion from one walk per run, so the copy never says a change proves a fix.
 */
export function PersonaComparisonPanel({
  comparison,
  runId,
  runDate,
  earlier,
  nameOf,
}: {
  comparison: PersonaComparison;
  runId: string;
  runDate: string;
  earlier: { id: string; created_at: string };
  nameOf: (personaId: string) => string;
}) {
  const { personas, notCompared, clearedPages, notRevisitedPages, newPages } = comparison;
  return (
    <section aria-labelledby="compare-heading" className="space-y-2">
      <h2 id="compare-heading" className="display text-xl leading-tight">
        Since the last run
      </h2>
      <p className="max-w-2xl text-sm text-muted-foreground">
        {personas.length > 0
          ? "One walk per persona each time, and AI personas vary between walks. A change here could be luck, so run it again before you rely on it."
          : "No persona has a walk that could be loaded from both runs, so there is nothing to compare."}
      </p>
      <div className="sheet overflow-hidden text-sm">
        <p className="border-b border-border px-4 py-2.5 label-mono">
          <Link href={`/audits/${earlier.id}`} className="text-link">
            {formatShortDate(earlier.created_at)}
          </Link>
          <span className="mx-1.5">to</span>
          {formatShortDate(runDate)}
        </p>
        <div className="divide-y divide-border">
          {personas.length > 0 ? (
            <ul className="divide-y divide-border">
              {personas.map((p) => {
                const change = CHANGE[p.change];
                return (
                  <li key={p.personaId} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5">
                    <span className="w-20 shrink-0 font-mono text-[13px]">
                      <span aria-hidden="true" style={{ color: change.color }}>
                        {change.glyph}
                      </span>{" "}
                      {change.label}
                    </span>
                    <span className="min-w-0 flex-1 basis-40 font-medium">{nameOf(p.personaId)}</span>
                    <span>
                      <Link
                        href={replayHref(earlier.id, p.personaId, p.beforeStep)}
                        className="text-link"
                        aria-label={`${nameOf(p.personaId)}, earlier run: ${p.before}`}
                      >
                        {p.before}
                      </Link>
                      <span className="mx-1.5 text-muted-foreground">to</span>
                      {/* A full load: the recorder reads ?persona= and ?step= only when it mounts. */}
                      <a
                        href={replayHref(runId, p.personaId, p.afterStep)}
                        className="text-link"
                        aria-label={`${nameOf(p.personaId)}, this run: ${p.after}`}
                      >
                        {p.after}
                      </a>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <Pages title="Newly stuck on" urls={newPages} />
          <Pages title="No longer stuck on" urls={clearedPages} />
          <Pages title="Stuck last time, not visited this time" urls={notRevisitedPages} />
          {notCompared.length > 0 ? (
            <p className="px-4 py-3 text-[13px] text-muted-foreground">
              Not compared, no complete walk from both runs: {notCompared.map(nameOf).join(", ")}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
