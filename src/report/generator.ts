import type { Finding, AgentResult, ScanCoverage } from "../agent/engine.js";
import type { BrokenLink } from "../crawler/crawl.js";
import { runErroredBeforeStart } from "../agent/run-errored.js";
import { SEVERITIES, severityRank as domainSeverityRank } from "../domain/vocab.js";
import type { Persona } from "../personas/types.js";
import type { Suppression, SuppressionOutcome } from "../crawler/suppressions.js";

/**
 * The report is the product. Two rules shape it:
 *
 * 1. Fact and opinion are never mixed. axe findings are deterministic and
 *    citable; persona findings are a model's judgement and are labelled as such.
 *    A buyer who cannot tell which is which cannot trust either.
 * 2. Every number means something. The old report led with a 0-100 score that
 *    was always 0 on real sites, and an issue count that multiplied by the
 *    number of personas hired (it claimed 30 issues where there were 14). Both
 *    are gone.
 */

interface PersonaReport {
  persona: Persona;
  agentResult: AgentResult;
}

function severityEmoji(s: Finding["severity"]): string {
  switch (s) {
    case "critical":
      return "🔴";
    case "serious":
      return "🟠";
    case "moderate":
      return "🟡";
    case "minor":
      return "🔵";
    default:
      return "⚪";
  }
}

function severityRank(s: Finding["severity"]): number {
  return domainSeverityRank(s);
}

function bySeverity(a: Finding, b: Finding): number {
  return severityRank(a.severity) - severityRank(b.severity);
}

/** Only reads `severity`, so it serves both raw findings and rule groups. */
type HasSeverity = { severity: Finding["severity"] };

function countBySeverity(findings: HasSeverity[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const f of findings) counts[f.severity ?? "minor"] = (counts[f.severity ?? "minor"] ?? 0) + 1;
  return counts;
}

function severityLine(findings: HasSeverity[]): string {
  const counts = countBySeverity(findings);
  const parts = SEVERITIES.filter((s) => counts[s]).map((s) => `${counts[s]} ${s}`);
  return parts.length ? parts.join(", ") : "none";
}

/** Dedupe a persona's own findings. Same title on the same page is one issue. */
function deduplicateFindings(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const key = `${f.title}|${f.pageUrl}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function shortPath(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + (u.search ? u.search.slice(0, 40) : "");
  } catch {
    return url ?? "";
  }
}

// Table cell values (selectors, URLs) come from the scanned site, so a hostile page
// could break out of a markdown table or inject markdown. Flatten each cell.
function cell(s: string, max = 200): string {
  // Escape backslashes first, so a value ending in `\` cannot cancel the `\|` that follows.
  return s.replace(/\\/g, "\\\\").replace(/[\r\n]+/g, " ").replace(/`/g, "'").replace(/\|/g, "\\|").slice(0, max);
}

/**
 * One entry per axe rule, listing the elements it matched.
 *
 * Reporting one row per element is technically accurate and practically
 * useless: a real run produced 85 rows covering 16 actual problems, 27 of them
 * the same contrast rule. A developer fixes a rule, usually in one component,
 * not 27 unrelated things. So the headline count is rules, and elements are the
 * detail underneath.
 */
export interface AxeRuleGroup {
  ruleId: string;
  title: string;
  severity: Finding["severity"];
  description: string;
  recommendation: string;
  elements: Finding[];
  seenOn: string[];
}

export function groupAxeByRule(findings: Finding[]): AxeRuleGroup[] {
  const groups = new Map<string, AxeRuleGroup>();

  for (const f of findings) {
    const key = f.ruleId ?? f.title ?? "unknown";
    let g = groups.get(key);
    if (!g) {
      g = {
        ruleId: key,
        title: f.title ?? "(untitled)",
        severity: f.severity ?? "minor",
        description: f.description ?? "",
        recommendation: f.recommendation ?? "",
        elements: [],
        seenOn: [],
      };
      groups.set(key, g);
    }
    g.elements.push(f);
    for (const url of f.seenOn ?? (f.pageUrl ? [f.pageUrl] : [])) {
      if (!g.seenOn.includes(url)) g.seenOn.push(url);
    }
  }

  return [...groups.values()].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || b.elements.length - a.elements.length,
  );
}

const MAX_ELEMENTS_SHOWN = 5;
/** axe-scan stores only "See <url> for remediation guidance."; that is a link, not a fix. */
const AXE_URL_SENTENCE = /^See (\S+) for remediation guidance\.?$/;

function renderAxeSection(axeFindings: Finding[], coverage?: ScanCoverage, personaReport = false): string {
  const lines: string[] = [];
  const groups = groupAxeByRule(axeFindings);

  lines.push("## Accessibility defects");
  lines.push("");
  lines.push(
    "Found by axe-core in the states successfully checked. These are rule violations, not opinions: each names the rule, the element, and where it appeared.",
  );
  lines.push("");

  const failures = coverage?.checks.filter((check) => check.status === "failed") ?? [];
  const incomplete = failures.length > 0 || (coverage?.executionFailures.length ?? 0) > 0 || (personaReport && !coverage?.checks.some((check) => check.status === "scanned"));
  if (incomplete) {
    lines.push("> **Accessibility coverage incomplete.** Unchecked states may contain violations.");
    lines.push("");
    for (const failure of failures) lines.push(`- Check failed at ${failure.url} (step ${failure.step}): ${failure.error ?? "Unknown error"}`);
    for (const failure of coverage?.executionFailures ?? []) lines.push(`- Persona execution failed at ${failure.url}: ${failure.error}`);
    if (!coverage?.checks.some((check) => check.status === "scanned")) lines.push("- No successful accessibility checks were recorded.");
    lines.push("");
  }
  if (groups.length === 0) {
    lines.push(incomplete ? "*No axe-core violations were recorded. This is not a clean accessibility result.*" : "*No axe-core violations in the states successfully checked.*");
    lines.push("");
    return lines.join("\n");
  }

  lines.push(`**${groups.length} defects** across ${axeFindings.length} elements.`);
  lines.push("");

  for (const g of groups) {
    lines.push(`${severityEmoji(g.severity)} **[${String(g.severity).toUpperCase()}]** ${g.title}`);
    lines.push(`> Rule: \`${g.ruleId}\` · ${g.elements.length} element${g.elements.length === 1 ? "" : "s"}`);
    lines.push(`> ${g.description}`);
    const urlOnly = AXE_URL_SENTENCE.exec(g.recommendation);
    lines.push(urlOnly ? `> **Learn more:** ${urlOnly[1]}` : `> **Fix:** ${g.recommendation}`);

    for (const el of g.elements.slice(0, MAX_ELEMENTS_SHOWN)) {
      lines.push(`> - \`${el.target ?? "?"}\``);
    }
    if (g.elements.length > MAX_ELEMENTS_SHOWN) {
      lines.push(`> - …and ${g.elements.length - MAX_ELEMENTS_SHOWN} more`);
    }

    // One component broken in five states is one fix; listing the states is how
    // you confirm the fix landed everywhere.
    if (g.seenOn.length > 0) {
      lines.push(
        `> Seen in ${g.seenOn.length} state${g.seenOn.length === 1 ? "" : "s"}: ${g.seenOn.slice(0, 5).map((u) => `\`${shortPath(u)}\``).join(", ")}${g.seenOn.length > 5 ? ", …" : ""}`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

function renderPersonaSection(report: PersonaReport): string {
  const { persona, agentResult } = report;
  const findings = deduplicateFindings(agentResult.findings).sort(bySeverity);

  const lines: string[] = [];
  lines.push(`### ${persona.name} — ${persona.description}`);
  lines.push("");
  lines.push(agentResult.taskEvidence
    ? `**${agentResult.taskEvidence.checks ? "Configured task checks" : "Expected visible text"}:** ${agentResult.taskEvidence.status}${agentResult.taskEvidence.checks ? ` (${JSON.stringify(agentResult.taskEvidence.checks)})` : ""}. This is a browser observation, not a human success rate.`
    : `**Goal:** ${agentResult.goalCompleted ? "achieved ✅" : "not achieved ❌"}`);
  lines.push("");
  lines.push(`| Steps | States reached | UX observations |`);
  lines.push(`|-------|----------------|-----------------|`);
  lines.push(
    `| ${agentResult.totalSteps}/${persona.maxSteps} | ${agentResult.pagesVisited.length} | ${findings.length} |`,
  );
  lines.push("");

  if (findings.length > 0) {
    lines.push("#### What they ran into");
    lines.push("");
    for (const f of findings) {
      lines.push(`${severityEmoji(f.severity)} **[${String(f.severity).toUpperCase()}]** ${f.title ?? "(untitled finding)"}`);
      lines.push(`> ${f.description ?? ""}`);
      lines.push(`> **Suggested fix:** ${f.recommendation ?? ""}`);
      lines.push(`> Page: ${f.pageUrl ?? ""}`);
      lines.push("");
    }
  } else {
    lines.push("*Nothing got in their way.*");
    lines.push("");
  }

  if (agentResult.steps.length > 0) {
    lines.push("<details><summary>Session steps</summary>");
    lines.push("");
    lines.push("| # | Action | Detail | Page |");
    lines.push("|---|--------|--------|------|");
    for (const step of agentResult.steps.slice(0, 30)) {
      // Defensive: renders model-shaped data at the end of an expensive run. A
      // missing field must degrade the table, never throw the run away.
      const detail = step.detail ?? "";
      const shortDetail = detail.length > 50 ? detail.slice(0, 50) + "..." : detail;
      lines.push(`| ${step.step} | ${step.action} | ${shortDetail} | ${shortPath(step.pageUrl)} |`);
    }
    if (agentResult.steps.length > 30) {
      lines.push(`| ... | ${agentResult.steps.length - 30} more steps | | |`);
    }
    lines.push("");
    lines.push("</details>");
    lines.push("");
  }

  return lines.join("\n");
}

export function generateMarkdownReport(
  url: string,
  reports: PersonaReport[],
  axeFindings: Finding[] = [],
): string {
  const coverage: ScanCoverage = {
    checks: reports.flatMap((report) => report.agentResult.scanCoverage?.checks ?? []),
    executionFailures: reports.flatMap((report) => report.agentResult.scanCoverage?.executionFailures ?? []),
  };
  const hasTaskEvidence = reports.some((report) => report.agentResult.taskEvidence);
  const achieved = reports.filter((r) => r.agentResult.goalCompleted).length;
  const erroredCount = reports.filter((r) => runErroredBeforeStart(r.agentResult)).length;
  const uxFindings = reports.flatMap((r) => deduplicateFindings(r.agentResult.findings));
  const axeGroups = groupAxeByRule(axeFindings);

  // Distinct states, across everyone. This is what the personas bought you, and
  // it is the number to compare against what a crawler can see.
  const states = new Set(reports.flatMap((r) => r.agentResult.pagesVisited));

  const lines: string[] = [];

  lines.push("# Personaudit Report");
  lines.push("");
  lines.push(`**Site:** ${url}`);
  lines.push(`**Date:** ${new Date().toISOString().split("T")[0]}`);
  lines.push("");

  lines.push("## Summary");
  lines.push("");
  lines.push(`| ${hasTaskEvidence ? (reports.some((report) => report.agentResult.taskEvidence?.checks) ? "Configured checks observed" : "Expected text observed") : "Task success"} | States reached | Accessibility defects | UX observations |`);
  lines.push(`|:---:|:---:|:---:|:---:|`);
  lines.push(
    `| **${achieved}/${reports.length} personas**${erroredCount ? ` (${erroredCount} errored)` : ""} | ${states.size} | ${axeGroups.length} | ${uxFindings.length} |`,
  );
  lines.push("");
  lines.push(`- **Accessibility defects** (${severityLine(axeGroups)}) — axe-core rule violations across ${axeFindings.length} elements. Deterministic.`);
  lines.push(`- **UX observations** (${severityLine(uxFindings)}) — what the personas reported. AI judgement; treat as a lead to check, not a verdict.`);
  lines.push("");

  if (reports.length > 0 && erroredCount === reports.length) {
    lines.push("> **No persona run completed.** Every run errored before it could try its goal, so this says nothing about the site. The errors are listed under Accessibility defects below.");
    lines.push("");
  } else if (reports.length > 0 && achieved === 0) {
    lines.push(hasTaskEvidence
      ? "> **The saved task checks were not verified in any profile.** This does not prove the site is broken."
      : `> **No persona finished what they came to do.** Their goals and what stopped them are below.`);
    lines.push("");
  }

  lines.push(`| Persona | ${hasTaskEvidence ? "Text check" : "Goal"} | Steps | States | UX observations |`);
  lines.push("|---------|:---:|:---:|:---:|:---:|");
  for (const r of reports) {
    const n = deduplicateFindings(r.agentResult.findings).length;
    lines.push(
      `| ${r.persona.name} (${r.persona.id}) | ${r.agentResult.goalCompleted ? "✅" : runErroredBeforeStart(r.agentResult) ? "errored" : "❌"} | ${r.agentResult.totalSteps} | ${r.agentResult.pagesVisited.length} | ${n} |`,
    );
  }
  lines.push("");

  lines.push("---");
  lines.push("");
  lines.push(renderAxeSection(axeFindings, coverage, true));
  lines.push("---");
  lines.push("");

  lines.push("## What each persona experienced");
  lines.push("");
  for (const r of reports) {
    lines.push(renderPersonaSection(r));
    lines.push("---");
    lines.push("");
  }

  lines.push(
    "*Generated by [Personaudit](https://personaudit.com). Accessibility defects are axe-core rule violations. UX observations are AI judgement.*",
  );

  return lines.join("\n");
}

const suppressionLine = (s: Suppression) =>
  `- \`${s.key.replace(/`/g, "'")}\`: ${s.reason} (owner ${s.owner}, expires ${s.expires})`;

/** Suppressed and expired items get their own sections so an ignore is never silent. */
function renderSuppressions(o: SuppressionOutcome): string[] {
  const lines: string[] = [];
  const section = (heading: string, intro: string, items: Suppression[]) => {
    if (items.length === 0) return;
    lines.push(`## ${heading}`, "", intro, "", ...items.map(suppressionLine), "");
  };
  section(
    "Expired suppressions",
    "These suppressions have expired and their defects are still present, so the gate fails until they are fixed or the suppression is renewed.",
    o.expired,
  );
  section(
    "Suppressed defects (accepted risk)",
    "Hidden from the gate until the expiry date shown. Still listed below with the other defects.",
    o.active,
  );
  section("Suppressions matching no current defect", "Fixed, or the key has a typo. Remove them from the suppressions file.", o.unmatched);
  return lines;
}

/**
 * Report for a crawl-only scan: deterministic accessibility coverage, no
 * personas. This is the product's evidence-backed core (run 4). Every number
 * here is an axe rule violation — no AI judgement, nothing to caveat.
 */
export function generateScanReport(
  url: string,
  axeFindings: Finding[],
  pagesVisited: string[],
  skipped: string[] = [],
  suppressions?: SuppressionOutcome,
  brokenLinks: BrokenLink[] = [],
  needsReview: Finding[] = [],
): string {
  const groups = groupAxeByRule(axeFindings);
  const lines: string[] = [];

  lines.push("# Accessibility Scan");
  lines.push("");
  lines.push(`**Site:** ${url}`);
  lines.push(`**Date:** ${new Date().toISOString().split("T")[0]}`);
  lines.push("");

  lines.push("## Summary");
  lines.push("");
  lines.push(`| States scanned | Accessibility defects | Affected elements |`);
  lines.push(`|:---:|:---:|:---:|`);
  lines.push(`| ${pagesVisited.length} | **${groups.length}** | ${axeFindings.length} |`);
  lines.push("");
  lines.push(`Severity: ${severityLine(groups)}.`);
  if (skipped.length > 0) {
    // Never let a budget cap read as "clean". Say what was not scanned.
    lines.push("");
    lines.push(`> Page budget reached. ${skipped.length} more states were found but not scanned; raise \`--max-pages\` to cover them.`);
  }
  lines.push("");
  if (brokenLinks.length > 0) {
    lines.push(`## Broken links (${brokenLinks.length})`);
    lines.push("");
    lines.push("These same-site links returned an error, so there was nothing to scan. They are not counted as accessibility defects.");
    lines.push("");
    lines.push("| Link | Status | Linked from |");
    lines.push("|---|:---:|---|");
    for (const b of brokenLinks) lines.push(`| \`${cell(shortPath(b.url))}\` | ${b.status} | \`${cell(shortPath(b.foundOn))}\` |`);
    lines.push("");
  }
  if (needsReview.length > 0) {
    lines.push(`## Needs review (${needsReview.length})`);
    lines.push("");
    lines.push("axe could not decide these on its own, so a person has to check them. They are not counted as accessibility defects and do not affect the gate.");
    lines.push("");
    lines.push("| Rule | Element | Seen on |");
    lines.push("|---|---|---|");
    for (const f of needsReview) {
      lines.push(`| \`${cell(f.ruleId ?? f.title)}\`: ${cell(f.title)} | \`${cell(f.target ?? "")}\` | ${(f.seenOn ?? [f.pageUrl]).map((u) => `\`${cell(shortPath(u))}\``).join(", ")} |`);
    }
    lines.push("");
  }
  if (suppressions) lines.push(...renderSuppressions(suppressions));

  lines.push("---");
  lines.push("");
  lines.push(renderAxeSection(axeFindings));

  lines.push("---");
  lines.push("");
  lines.push("<details><summary>States scanned</summary>");
  lines.push("");
  for (const p of pagesVisited) lines.push(`- \`${shortPath(p)}\``);
  lines.push("");
  lines.push("</details>");
  lines.push("");
  lines.push("*Generated by [Personaudit](https://personaudit.com). All findings are axe-core rule violations.*");

  return lines.join("\n");
}

export type { PersonaReport };
