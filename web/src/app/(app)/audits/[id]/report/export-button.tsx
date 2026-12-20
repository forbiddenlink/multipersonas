"use client";

import { hasCompleteScanCoverage, scanCoverageLines, type ScanCoverage } from "@/lib/scan-coverage";
import { Button } from "@/components/ui/button";
import { trackProductEvent } from "@/lib/analytics";

export interface CsvVerdict {
  ruleId: string | null;
  title: string;
  severity: string;
  criteria: string[];
  locations: string[];
  recommendation: string;
}

function csvCell(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function downloadCsv(filename: string, rows: CsvVerdict[], scanCoverage?: ScanCoverage | null): void {
  const headers = ["Rule", "Title", "Severity", "WCAG SC", "Found at", "Recommendation", "Scan coverage status", "Scan coverage evidence"];
  const coverageStatus = !scanCoverage ? "unknown" : hasCompleteScanCoverage(scanCoverage) ? "complete" : "incomplete";
  const coverageEvidence = scanCoverageLines(scanCoverage).join("; ");
  const csv = [
    headers.map(csvCell).join(","),
    ...rows.map((row) =>
      [
        row.ruleId ?? "",
        row.title,
        row.severity,
        row.criteria.join("; "),
        row.locations.join("; "),
        row.recommendation,
        coverageStatus,
        coverageEvidence,
      ]
        .map(csvCell)
        .join(","),
    ),
  ].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Triggers the browser's print dialog; users "Save as PDF" from there. No PDF library —
 * the print stylesheet in report.module.css renders the document, the browser makes the
 * file (design doc removed in the docs cleanup; see git log for
 * docs/superpowers/specs/2026-07-28-report-export-design.md).
 *
 * Export is the primary action on this screen (DESIGN.md: one filled primary per view),
 * so "Print / Save as PDF" takes the ink-blue fill and `size="lg"`; CSV is the outline
 * secondary. Focus ring + keyboard activation come from the shared Button. */
export function ExportButton({
  csvRows = [],
  scanCoverage,
  filename = "personaudit-verdicts.csv",
}: {
  csvRows?: CsvVerdict[];
  scanCoverage?: ScanCoverage | null;
  filename?: string;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Button type="button" size="lg" onClick={() => {
          trackProductEvent("report_exported", { format: "print" });
          window.print();
        }}>
        Print / Save as PDF
      </Button>
      <Button
        type="button"
        variant="outline"
        size="lg"
        disabled={csvRows.length === 0}
        onClick={() => {
          trackProductEvent("report_exported", { format: "csv" });
          downloadCsv(filename, csvRows, scanCoverage);
        }}
      >
        Download CSV
      </Button>
      {csvRows.length === 0 && (
        <p className="text-sm text-muted-foreground">There are no findings to export as CSV.</p>
      )}
    </div>
  );
}
