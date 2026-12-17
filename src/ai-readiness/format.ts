import type { AiReadinessReport, CheckStatus } from "./index.js";

const TAG: Record<CheckStatus, string> = { pass: "PASS", warn: "WARN", fail: "FAIL" };

/** Plain-text report. The CLI adds colour on top; this stays testable and colour-free. */
export function formatReport(report: AiReadinessReport): string {
  const lines: string[] = [];
  for (const i of report.items) {
    lines.push(`${TAG[i.status]}  ${i.id}: ${i.reason}`);
    if (i.status !== "pass") lines.push(`      Fix: ${i.fix}`);
  }
  const s = report.summary;
  lines.push("", `${s.pass} pass, ${s.warn} warn, ${s.fail} fail`);
  return lines.join("\n");
}

/** Exit code for --fail-on. Default is advisory (0). */
export function exitCodeFor(report: AiReadinessReport, failOn: "warn" | "fail" | undefined): number {
  if (!failOn) return 0;
  if (report.summary.fail > 0) return 1;
  return failOn === "warn" && report.summary.warn > 0 ? 1 : 0;
}
