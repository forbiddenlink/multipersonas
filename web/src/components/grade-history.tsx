import Link from "next/link";
import { EmptyPrompt } from "@/components/forensic/empty-prompt";
import type { ClaimedGrade } from "@/lib/grade";
import { gradeTrend, regradePath } from "@/lib/grade-share";

function hostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function GradeHistory({ grades }: { grades: ClaimedGrade[] }) {
  if (grades.length === 0) {
    return (
      <EmptyPrompt
        prompt="No saved grades yet. Run a free public grade and it lands here."
        hint="Sign up after a grade, or run one while signed in. Behind-login scans stay in the CLI."
        action={
          <Link
            href="/grade"
            className="inline-flex rounded-sm border border-border px-3 py-1.5 text-xs text-foreground transition-colors hover:border-foreground/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          >
            Run a free grade
          </Link>
        }
      />
    );
  }

  const trend = gradeTrend(grades);

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Saved grades table"
      className="min-w-0 overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
    >
      <table className="w-full border-collapse text-left text-sm sm:min-w-[26rem]">
        <caption className="sr-only">Saved grades by host and path, date, status, and letter grade</caption>
        <thead>
          <tr className="border-b-2 border-foreground">
            <th scope="col" className="py-2 pr-4 text-[13px] font-normal text-muted-foreground">
              Host
            </th>
            <th scope="col" className="hidden py-2 pr-4 text-[13px] font-normal text-muted-foreground sm:table-cell">
              Date
            </th>
            <th scope="col" className="hidden py-2 pr-4 text-[13px] font-normal text-muted-foreground sm:table-cell">
              Status
            </th>
            <th scope="col" className="py-2 text-right text-[13px] font-normal text-muted-foreground">
              Grade
            </th>
          </tr>
        </thead>
        <tbody>
          {grades.map((grade) => (
            <tr key={grade.token} className="border-b border-border">
              <th scope="row" className="w-full max-w-0 py-3 pr-4 font-normal">
                <Link
                  href={`/grade/${grade.token}`}
                  aria-label={`View the public grade for ${hostname(grade.entry_url)}${pathOf(grade.entry_url) ?? ""}`}
                  className="text-link truncate"
                >
                  {hostname(grade.entry_url)}
                </Link>
                {pathOf(grade.entry_url) ? (
                  <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={grade.entry_url}>
                    {pathOf(grade.entry_url)}
                  </p>
                ) : null}
                <p className="mt-0.5 truncate text-xs text-muted-foreground sm:hidden">
                  {new Date(grade.created_at).toLocaleDateString(undefined, {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                  {" · "}
                  {grade.status}
                </p>
              </th>
              <td className="hidden whitespace-nowrap py-3 pr-4 text-xs text-muted-foreground sm:table-cell">
                {new Date(grade.created_at).toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </td>
              <td className="hidden whitespace-nowrap py-3 pr-4 text-xs text-muted-foreground sm:table-cell">
                {grade.status}
              </td>
              <td className="whitespace-nowrap py-3 text-right font-mono font-medium tabular-nums text-foreground">
                {trend.get(grade.token)?.changedFrom ? (
                  <span className="font-normal text-muted-foreground">
                    {trend.get(grade.token)?.changedFrom} <span aria-hidden="true">&rarr;</span>
                    <span className="sr-only">to</span>{" "}
                  </span>
                ) : null}
                {grade.letter ?? "not graded"}
                {trend.get(grade.token)?.latest ? (
                  <div>
                    <Link
                      href={regradePath(grade.entry_url)}
                      aria-label={`Re-grade ${hostname(grade.entry_url)}${pathOf(grade.entry_url) ?? ""}`}
                      className="text-link inline-flex min-h-6 items-center font-sans text-xs font-normal"
                    >
                      Re-grade
                    </Link>
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The graded path, when it is more than the site root, so two grades of one host read apart. */
function pathOf(entryUrl: string): string | null {
  try {
    const { pathname, search } = new URL(entryUrl);
    const path = `${pathname}${search}`;
    return path === "/" ? null : path;
  } catch {
    return null;
  }
}
