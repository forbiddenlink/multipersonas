/* global process, console */
// Score each tool's output against ground-truth.json.
// Usage: node score.mjs [outDir]   (default ./out)
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? join(here, "out");
const gt = JSON.parse(readFileSync(join(here, "ground-truth.json"), "utf8"));
const PAGES = ["index", "form", "structure", "interactive", "media"];

/** Normalise each tool to {page, rule, text} issues. */
function loadPa11y(runner) {
  const issues = [];
  for (const page of PAGES) {
    const f = join(out, `pa11y-${runner}-${page}.json`);
    if (!existsSync(f)) continue;
    for (const i of JSON.parse(readFileSync(f, "utf8"))) {
      if (i.type !== "error") continue;
      issues.push({ page, rule: i.code, text: `${i.selector} ${i.context ?? ""}` });
    }
  }
  return issues;
}
function loadPersonaudit(dir = "personaudit") {
  const s = JSON.parse(readFileSync(join(out, dir, "scan.json"), "utf8"));
  const issues = [];
  // Needs-review items count as flagged: Pa11y's axe runner reports the same axe "incomplete" results as errors.
  for (const d of [...s.defects, ...(s.needsReview ?? [])]) {
    for (const url of d.states) {
      const page = url.split("/").pop().replace(/\.html$/, "") || "index";
      issues.push({ page, rule: d.ruleId, text: d.selector });
    }
  }
  return issues;
}

function classify(issue) {
  const onPage = gt.defects.filter((d) => d.page === issue.page);
  // A rule match wins over a selector match, so a page-level rule is not stolen by an element defect.
  const byRule = onPage.find((d) => d.rules?.some((r) => issue.rule.includes(r)));
  if (byRule) return byRule.id;
  const bySel = onPage.find((d) => new RegExp(d.sel).test(issue.text));
  if (bySel) return bySel.id;
  return null;
}

function score(name, issues) {
  const found = new Set();
  const fps = [];
  let tp = 0;
  for (const i of issues) {
    const id = classify(i);
    if (id) { tp++; found.add(id); } else fps.push(`${i.page}: ${i.rule} ${i.text.trim().slice(0, 60)}`);
  }
  const controlHits = issues.filter((i) => gt.controls.some((c) => new RegExp(`#${c}\\b`).test(i.text)));
  const by = (k) => gt.defects.filter((d) => d.kind === k);
  const rec = (k) => { const ds = by(k); return { hit: ds.filter((d) => found.has(d.id)).length, of: ds.length }; };
  return {
    tool: name,
    issues: issues.length,
    precision: issues.length ? tp / issues.length : 0,
    falsePositives: fps,
    controlHits: controlHits.length,
    recallAuto: rec("auto"),
    recallManual: rec("manual"),
    contested: rec("contested"),
    obsolete: rec("obsolete"),
    recallAll: { hit: found.size, of: gt.defects.length },
    missedAuto: by("auto").filter((d) => !found.has(d.id)).map((d) => d.id),
    found: [...found].sort(),
  };
}

const results = [
  ...(existsSync(join(out, "personaudit-baseline", "scan.json"))
    ? [score("personaudit (before fix)", loadPersonaudit("personaudit-baseline"))]
    : []),
  score("personaudit", loadPersonaudit()),
  score("pa11y-htmlcs", loadPa11y("htmlcs")),
  score("pa11y-axe", loadPa11y("axe")),
];
const pct = (x) => `${(x * 100).toFixed(0)}%`;
const frac = (r) => `${r.hit}/${r.of} (${pct(r.of ? r.hit / r.of : 0)})`;
console.log("| Tool | Issues | Precision | Recall auto | Recall manual | Recall all | Contested | Obsolete |");
console.log("|---|---|---|---|---|---|---|---|");
for (const r of results) {
  console.log(`| ${r.tool} | ${r.issues} | ${pct(r.precision)} | ${frac(r.recallAuto)} | ${frac(r.recallManual)} | ${frac(r.recallAll)} | ${frac(r.contested)} | ${frac(r.obsolete)} |`);
}
for (const r of results) {
  console.log(`\n${r.tool}: missed auto = ${r.missedAuto.join(", ") || "none"}; control hits = ${r.controlHits}`);
  for (const fp of r.falsePositives) console.log(`  FP ${fp}`);
}
if (process.argv.includes("--json")) console.log(JSON.stringify(results, null, 2));
