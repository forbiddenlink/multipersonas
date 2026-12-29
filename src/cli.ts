#!/usr/bin/env node
import "./security/shell-env.js"; // First: it records the environment before .env loads.
import "dotenv/config";
import { Command } from "commander";
import chalk from "chalk";
import ora from "ora";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { z } from "zod";
import { positiveIntOption, MAX_PAGES_LIMIT, MAX_PERSONA_COUNT } from "./cli-args.js";
import { personasByCategory, isBuiltinPersonaId } from "./personas/library.js";
import { RETIRED_PERSONA_IDS } from "./personas/prebuilt.js";
import { generatePersonasFromUrl, generatePersonasFromDescription } from "./personas/generator.js";
import { runMultiPersonaTest, type ProgressEvent } from "./agent/orchestrator.js";
import { crawl } from "./crawler/crawl.js";
import { gradeScan } from "./grader/scan.js";
import { checkAiReadiness } from "./ai-readiness/index.js";
import { formatReport, exitCodeFor } from "./ai-readiness/format.js";
import { evaluateGate, baselineFromFindings, type Baseline, type Severity } from "./crawler/gate.js";
import { evaluateTaskGate, taskBaselineFromResults, taskBaselineSchema, taskStatuses, type TaskBaseline } from "./agent/task-gate.js";
import { groupAxeByRule, generateScanReport } from "./report/generator.js";
import { loadSuppressions, SuppressionsError, type Suppression } from "./crawler/suppressions.js";
import { buildScanJson } from "./report/json.js";
import { SEVERITIES, severityRank } from "./domain/vocab.js";
import type { Persona } from "./personas/types.js";
import { getAllPersonas, saveCustomPersona, deleteCustomPersona, isCustomPersona, personaSource, hasProjectPersonas, PROJECT_DIR } from "./personas/custom.js";
import { generateSystemPrompt, PERSONA_ID_PATTERN } from "./personas/types.js";
import { BrowserMissingError } from "./security/browser.js";
import { offerBrowserInstall } from "./security/install-browser.js";
import { initTracing, flushTracing } from "./telemetry/sentry.js";
import { assertUrlAllowed, BlockedUrlError } from "./security/url-guard.js";
import { captureSession, resolveSessionFile, sessionIsLive, SessionError } from "./auth/session.js";
import * as readline from "node:readline/promises";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf-8"));

const importedPersonaSchema = z.object({
  id: z.string().regex(PERSONA_ID_PATTERN, "id must be kebab-case: a-z, 0-9, hyphens, max 64 characters"),
  name: z.string(),
  description: z.string(),
  goals: z.array(z.string()),
  frustrations: z.array(z.string()),
  techProficiency: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
  ]),
  viewport: z.object({
    width: z.number(),
    height: z.number(),
  }),
  isMobile: z.boolean(),
  connectionSpeed: z.enum(["fast", "3g", "slow-3g"]),
  kind: z.enum(["ux", "traversal"]).default("ux"),
  inputModality: z.enum(["pointer", "keyboard"]).default("pointer"),
  maxSteps: z.number(),
  patienceLevel: z.enum(["low", "medium", "high"]),
  systemPrompt: z.string().optional(),
});

// Without a key every persona errors at its first model call, and the run used to
// finish as "0/N achieved" with exit 0, which reads as a verdict on the site.
function requireModelKey(command: "run" | "generate"): void {
  if (process.env.ANTHROPIC_API_KEY?.trim()) return;
  console.error("");
  console.error(chalk.red(`  \`${command}\` calls Anthropic and needs ANTHROPIC_API_KEY.`));
  console.error(chalk.dim("  Set it in your shell or a .env file. `scan` and `grade` need no key."));
  console.error("");
  process.exit(1);
}

const program = new Command();

program
  .name("personaudit")
  .description(
    "Accessibility scanner: crawls every reachable state (behind the login too) and runs axe-core. Keyless CI gate.",
  )
  .version(pkg.version)
  .addHelpText(
    "after",
    `
Examples:
  $ npx personaudit scan https://your-site.com
  $ npx personaudit auth https://your-site.com/login --save session.json
  $ npx personaudit scan https://your-site.com --session session.json --baseline personaudit-baseline.json --update-baseline
  $ npx personaudit scan https://your-site.com --session session.json --baseline personaudit-baseline.json --fail-on serious
  $ npx personaudit grade https://example.com

Exit codes:
  0  clean (scan finished; gate passed or no --fail-on)
  1  error (bad input, blocked URL, missing browser, crash)
  2  gate failed: new defects at/above --fail-on

\`run --fail-on-task-regression\` uses the same codes: 0 no persona goal regressed,
2 a goal that achieved in --task-baseline is now blocked, 1 error or incomplete
(a persona that achieved in the baseline errored, so the result is unknown).

\`scan\` and \`grade\` are deterministic and need no API key.
\`run\` and \`generate\` call Anthropic and need ANTHROPIC_API_KEY.
Docs: https://personaudit.com`,
  );

// --- Scan command ---

program
  .command("scan")
  .description("Crawl a site and check every page for accessibility defects (no AI personas; deterministic and free)")
  .argument("<url>", "URL to scan")
  .option("-o, --output <path>", "Output directory", "./personaudit-report")
  .option("--session <file>", "Saved session from `personaudit auth`, to scan behind a login")
  .option("--max-pages <n>", "How many states to crawl", positiveIntOption("--max-pages", MAX_PAGES_LIMIT), 40)
  .option("--allow-private", "Allow localhost / private-network targets. For your own app or staging box.")
  .option("--fail-on <severity>", "Exit non-zero if a NEW defect at/above this severity is found (critical|serious|moderate|minor). For CI.")
  .option("--baseline <file>", "Compare against this baseline; only defects not in it count as new")
  .option("--suppressions <file>", "JSON file of accepted defects, each with reason, owner and expiry (YYYY-MM-DD). An expired one fails the gate while its defect remains")
  .option("--update-baseline", "Write the current defects to --baseline (or ./personaudit-baseline.json) and exit 0")
  .action(async (url: string, options: { output: string; session?: string; maxPages: number; allowPrivate?: boolean; failOn?: string; baseline?: string; suppressions?: string; updateBaseline?: boolean }) => {
    if (options.failOn && !SEVERITIES.includes(options.failOn as (typeof SEVERITIES)[number])) {
      console.error(chalk.red(`  --fail-on must be one of: ${SEVERITIES.join(", ")}`));
      process.exit(1);
    }
    // Vet the target up front; crawl() checks again but this fails fast with a
    // readable message before launching a browser.
    try {
      await assertUrlAllowed(url, { allowPrivate: options.allowPrivate });
    } catch (error) {
      if (error instanceof BlockedUrlError) {
        console.error("");
        console.error(chalk.red(`  ${error.message}`));
        if (/private network/.test(error.message)) {
          console.error(chalk.dim("  If this is your own app or staging box, re-run with --allow-private"));
        }
        console.error("");
        process.exit(1);
      }
      throw error;
    }

    if (options.session) {
      try {
        resolveSessionFile(options.session);
      } catch (error) {
        if (error instanceof SessionError) {
          console.error("");
          console.error(chalk.red(`  ${error.message}`));
          console.error("");
          process.exit(1);
        }
        throw error;
      }
    }

    // Validated before the crawl so a malformed file fails in seconds, not after the scan.
    let suppressions: Suppression[] = [];
    if (options.suppressions) {
      try {
        suppressions = loadSuppressions(options.suppressions);
      } catch (error) {
        if (error instanceof SuppressionsError) {
          console.error("");
          console.error(chalk.red(error.message));
          console.error("");
          process.exit(1);
        }
        throw error;
      }
    }

    console.log("");
    console.log(chalk.bold(`  Personaudit v${pkg.version}`));
    console.log(chalk.dim(`  Scanning: ${url}`));
    if (options.session) console.log(chalk.dim(`  Signed in via: ${options.session}`));
    console.log("");

    const spinner = ora("Crawling...").start();
    const result = await crawl(url, {
      sessionFile: options.session,
      maxPages: options.maxPages,
      allowPrivate: options.allowPrivate,
      onPage: (pageUrl, i) => {
        spinner.text = `Crawling... ${i + 1} states, at ${pageUrl}`;
      },
    });
    spinner.succeed(`Scanned ${result.pagesVisited.length} states`);

    const groups = groupAxeByRule(result.findings);
    const groupSev = (sev: string) => groups.filter((g) => g.severity === sev).length;

    // The baseline is read before the reports are written so scan.json can say which
    // defects are new. --update-baseline skips it: that run replaces the file anyway.
    let baseline: Baseline | null = null;
    if (!options.updateBaseline && options.baseline && fs.existsSync(options.baseline)) {
      try {
        baseline = JSON.parse(fs.readFileSync(options.baseline, "utf8"));
      } catch {
        console.error(chalk.red(`  Could not read baseline ${options.baseline}`));
        process.exit(1);
      }
    }
    const gate = evaluateGate(result.findings, { failOn: (options.failOn as Severity | undefined) ?? "minor", baseline, suppressions });

    fs.mkdirSync(options.output, { recursive: true });
    const reportPath = path.join(options.output, "scan.md");
    fs.writeFileSync(reportPath, generateScanReport(url, result.findings, result.pagesVisited, result.skipped, options.suppressions ? gate.suppressions : undefined, result.brokenLinks, result.needsReview));
    const jsonPath = path.join(options.output, "scan.json");
    fs.writeFileSync(
      jsonPath,
      JSON.stringify(
        buildScanJson({
          url,
          version: pkg.version,
          findings: result.findings,
          pagesVisited: result.pagesVisited,
          skipped: result.skipped,
          brokenLinks: result.brokenLinks,
          needsReview: result.needsReview,
          baselineKeys: baseline ? new Set(baseline.keys) : null,
          baselinePath: options.baseline,
          fixed: gate.fixed,
          suppressions: gate.suppressions,
        }),
        null,
        2,
      ),
    );

    console.log("");
    // "Defect" means one rule on one element (the baseline and gate unit). This line counts
    // rules, so it says rules: calling both "defects" printed 10 here and 19 on the gate line.
    console.log(`  Accessibility: ${groups.length} failing rule${groups.length === 1 ? "" : "s"}` +
      chalk.dim(` (${groupSev("critical")} critical, ${groupSev("serious")} serious) across ${result.findings.length} elements`));
    if (result.brokenLinks.length > 0) {
      console.log(chalk.yellow(`  Broken links: ${result.brokenLinks.length} same-site link(s) returned an error (listed in the report)`));
    }
    if (result.needsReview.length > 0) {
      console.log(chalk.dim(`  Needs review: ${result.needsReview.length} item(s) axe could not decide (listed in the report, not counted)`));
    }
    if (result.skipped.length > 0) {
      console.log(chalk.yellow(`  Budget reached: ${result.skipped.length} more states not scanned (raise --max-pages)`));
    }
    console.log(chalk.dim(`  Report: ${reportPath} (+ scan.json)`));

    for (const s of gate.suppressions.unmatched) {
      console.log(chalk.yellow(`  Suppression matches no current defect: ${s.key} (owner ${s.owner}). Remove it if the defect is fixed.`));
    }
    if (gate.suppressed.length > 0) console.log(chalk.dim(`  ${gate.suppressed.length} defect(s) suppressed (accepted risk)`));

    // --update-baseline: snapshot current defects, exit clean.
    if (options.updateBaseline) {
      const baselinePath = options.baseline ?? "./personaudit-baseline.json";
      const snapshot = baselineFromFindings(result.findings, { url, createdAt: new Date().toISOString() });
      fs.writeFileSync(baselinePath, JSON.stringify(snapshot, null, 2));
      console.log(chalk.green(`  Baseline written to ${baselinePath} (${snapshot.keys.length} defects)`));
      console.log("");
      return;
    }

    // --fail-on: the CI gate. Fail only on NEW defects at/above the threshold.
    if (options.failOn) {
      if (options.baseline && !baseline) {
        console.log(chalk.yellow(`  No baseline at ${options.baseline} yet, so every current defect counts as new. Create one with --update-baseline.`));
      }

      console.log("");
      if (gate.fixed.length > 0) console.log(chalk.green(`  ${gate.fixed.length} defect(s) fixed since the baseline`));
      if (gate.passed) {
        console.log(chalk.green(`  Gate passed: no new defects at/above ${options.failOn}` + (gate.newDefects.length ? ` (${gate.newDefects.length} new below threshold)` : "")));
        console.log("");
        return;
      }
      // The new-defect count stays on its own "Gate FAILED: N new defect" line: the GitHub Action parses it.
      if (gate.failing.length > 0) {
        console.log(chalk.red(`  Gate FAILED: ${gate.failing.length} new defect(s) at/above ${options.failOn}`));
        for (const d of [...gate.failing].sort((a, b) => severityRank(a.severity) - severityRank(b.severity)).slice(0, 10)) {
          console.log(chalk.dim(`    [${d.severity}] ${d.title}  ${d.target ?? ""}`));
        }
        if (gate.failing.length > 10) console.log(chalk.dim(`    …and ${gate.failing.length - 10} more`));
      }
      if (gate.suppressions.expired.length > 0) {
        console.log(chalk.red(`  Gate FAILED: ${gate.suppressions.expired.length} expired suppression(s) on defects that are still present`));
        for (const s of gate.suppressions.expired) {
          console.log(chalk.dim(`    ${s.key}  owner ${s.owner}, expired ${s.expires}: ${s.reason}`));
        }
        console.log(chalk.dim("    Fix the defect, or renew the suppression with a new expiry."));
      }
      console.log("");
      process.exit(gate.exitCode);
    }

    console.log("");
  });

// --- MCP server ---

program
  .command("mcp")
  .description("Run an MCP server over stdio so a coding agent can scan and check the baseline gate (deterministic, no AI)")
  .option("--allow-private", "Let the tools scan localhost / private-network targets. Your choice at start-up, never the agent's.")
  .action(async (options: { allowPrivate?: boolean }) => {
    // stdout is the protocol channel: nothing else may print to it from here on.
    const { serveStdio } = await import("./mcp.js");
    await serveStdio(pkg.version, { allowPrivate: options.allowPrivate });
  });

// --- Grade command (Fast, keyless, Deque-weighted public score) ---

program
  .command("grade")
  .description("Crawl and grade a public site on WCAG A/AA axe-core findings (fast, deterministic, keyless)")
  .argument("<url>", "Public URL to grade")
  .option("--max-pages <n>", "How many pages to crawl and grade", positiveIntOption("--max-pages", MAX_PAGES_LIMIT), 10)
  .option("--json", "Output raw JSON report")
  .action(async (url: string, options: { maxPages: number; json?: boolean }) => {
    try {
      await assertUrlAllowed(url);
    } catch (error) {
      if (error instanceof BlockedUrlError) {
        console.error("");
        console.error(chalk.red(`  ${error.message}`));
        console.error("");
        process.exit(1);
      }
      throw error;
    }

    console.log("");
    console.log(chalk.bold(`  Personaudit v${pkg.version}`));
    console.log(chalk.dim(`  Grading public site: ${url}`));
    console.log("");

    const spinner = ora("Grading...").start();
    const result = await gradeScan(url, {
      maxPages: options.maxPages,
      onPage: (pageUrl, i) => {
        spinner.text = `Grading... ${i + 1} states, at ${pageUrl}`;
      },
    });
    spinner.succeed(`Graded ${result.pagesVisited.length} states`);

    if (options.json) {
      console.log(JSON.stringify(result.report, null, 2));
      return;
    }

    const { grade, score, byImpact, wcagAAViolations, rules, totalViolations, cappedBy } = result.report;
    const gradeColor =
      grade === "A" || grade === "B"
        ? chalk.cyan
        : grade === "C"
          ? chalk.yellow
          : chalk.red;

    console.log("");
    console.log(`  Grade: ${gradeColor.bold(grade)}  Score: ${chalk.bold(`${score}/100`)}`);
    if (cappedBy) {
      // Without this, "Grade C, Score 98" reads as a bug in the grader.
      console.log(chalk.dim(`  Letter held at ${cappedBy.maxGrade}: a ${cappedBy.impact} WCAG A/AA failure caps the grade, whatever the score.`));
    }
    console.log(chalk.dim(`  Scanned ${result.pagesVisited.length} public state(s)`));
    console.log("");
    console.log(chalk.bold("  Violations by Impact:"));
    console.log(`    ■ Critical: ${byImpact.critical}`);
    console.log(`    ▲ Serious:  ${byImpact.serious}`);
    console.log(`    ◆ Moderate: ${byImpact.moderate}`);
    console.log(`    ● Minor:    ${byImpact.minor}`);
    console.log(chalk.dim(`    WCAG 2.x A/AA violations: ${wcagAAViolations}`));
    console.log(chalk.dim(`    Total violations across all nodes: ${totalViolations}`));

    if (rules.length > 0) {
      console.log("");
      console.log(chalk.bold("  Top Rules Found:"));
      for (const r of rules.slice(0, 6)) {
        const flag = r.wcagAA ? "" : chalk.dim(" (best-practice)");
        console.log(`    [${r.impact}] ${chalk.cyan(r.id)}${flag}: ${r.help} (${r.nodes} node${r.nodes === 1 ? "" : "s"})`);
      }
    }

    console.log("");
  });

// --- AI readiness command (deterministic, keyless, no browser) ---

program
  .command("ai-readiness")
  .description("Check whether a site is ready for AI crawlers and agents: llms.txt, robots.txt rules, JSON-LD, server-rendered content, sitemap")
  .argument("<url>", "Site URL to check")
  .option("--json", "Output the raw JSON report")
  .option("--allow-private", "Allow localhost / private-network targets. For your own dev server or staging box only.")
  .option("--fail-on <level>", "Exit non-zero if any item is at this level or worse: warn or fail (default: always exit 0)")
  .action(async (url: string, options: { json?: boolean; allowPrivate?: boolean; failOn?: string }) => {
    if (options.failOn && options.failOn !== "warn" && options.failOn !== "fail") {
      console.error(chalk.red("  --fail-on must be one of: warn, fail"));
      process.exit(1);
    }
    try {
      await assertUrlAllowed(url, { allowPrivate: options.allowPrivate });
    } catch (error) {
      if (error instanceof BlockedUrlError) {
        console.error("");
        console.error(chalk.red(`  ${error.message}`));
        if (/private network/.test(error.message)) {
          console.error(chalk.dim("  If this is your own app or staging box, re-run with --allow-private"));
        }
        console.error("");
        process.exit(1);
      }
      throw error;
    }

    const report = await checkAiReadiness(url, { urlGuard: { allowPrivate: options.allowPrivate } });
    const code = exitCodeFor(report, options.failOn as "warn" | "fail" | undefined);
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      process.exit(code);
    }

    console.log("");
    console.log(chalk.bold(`  Personaudit v${pkg.version}`));
    console.log(chalk.dim(`  AI readiness: ${url}`));
    console.log("");
    for (const line of formatReport(report).split("\n")) {
      const color = line.startsWith("PASS") ? chalk.green : line.startsWith("WARN") ? chalk.yellow : line.startsWith("FAIL") ? chalk.red : chalk.dim;
      console.log(`  ${color(line)}`);
    }
    console.log("");
    process.exit(code);
  });

// --- Auth command ---

program
  .command("auth")
  .description("Log in to a site once and save the session, so personas can test past the login wall")
  .argument("<url>", "URL of the site's login page")
  .option("-s, --save <file>", "Where to save the session", "./.personaudit-session.json")
  .option(
    "--allow-private",
    "Allow localhost / private-network targets. For your own app or staging box."
  )
  .action(async (url: string, options: { save: string; allowPrivate?: boolean }) => {
    console.log("");
    console.log(chalk.bold(`  Personaudit v${pkg.version}`));
    console.log(chalk.dim(`  Opening ${url} in a browser.`));
    console.log("");
    console.log("  Sign in yourself, however you normally do: password, SSO, 2FA, a magic link.");
    console.log(chalk.dim("  Your password is never sent to the AI. Only the resulting session is saved."));

    try {
      await captureSession(url, options.save, { allowPrivate: options.allowPrivate });
    } catch (error) {
      console.error("");
      if (error instanceof BlockedUrlError || error instanceof SessionError) {
        console.error(chalk.red(`  ${error.message}`));
        if (error instanceof BlockedUrlError && /private network/.test(error.message)) {
          console.error(chalk.dim("  If this is your own app or staging box, re-run with --allow-private"));
        }
        console.error("");
        process.exit(1);
      }
      throw error;
    }

    console.log("");
    console.log(chalk.green(`  Session saved to ${options.save}`));
    console.log(chalk.yellow("  Treat that file like a password. Anyone who has it is signed in as you."));
    console.log(chalk.dim(`  Use it:  personaudit run ${url} --session ${options.save}`));
    console.log("");
  });

// --- Run command ---

program
  .command("run")
  .description("Run persona tests against a URL")
  .argument("<url>", "URL to test")
  .option(
    "-p, --personas <names>",
    "Comma-separated persona IDs (default: all)",
    "all"
  )
  .option("-o, --output <path>", "Output directory", "./personaudit-report")
  .option("--no-axe", "Skip axe-core accessibility scan")
  .option("--parallel", "Run personas concurrently (default)", true)
  .option("--sequential", "Run personas one at a time")
  .option("--count <n>", "Auto-generate N personas from the URL", positiveIntOption("--count", MAX_PERSONA_COUNT))
  .option("--describe <text>", "Generate personas from a text description")
  .option(
    "--allow-private",
    "Allow localhost / private-network targets. For scanning your own app or staging box. Only pass this for a site you own."
  )
  .option(
    "--session <file>",
    "Saved session from `personaudit auth`, so personas test the app itself instead of its login page."
  )
  .option(
    "--block-destructive-actions",
    "Refuse irreversible clicks (place order, pay, delete account). Pass this when testing a real site you do not want personas transacting against."
  )
  .option("--task-baseline <file>", "Compare task success against this baseline: a persona goal that achieved in it must still achieve")
  .option("--update-task-baseline", "Write each persona's outcome (achieved or blocked; errored runs are omitted) to --task-baseline (or ./personaudit-task-baseline.json) and exit 0")
  .option("--fail-on-task-regression", "Exit 2 if a persona goal that achieved in --task-baseline is now blocked; exit 1 if that persona errored. For CI.")
  .action(async (url: string, options: {
    personas: string;
    output: string;
    axe: boolean;
    parallel: boolean;
    sequential: boolean;
    count?: number;
    describe?: string;
    allowPrivate?: boolean;
    session?: string;
    blockDestructiveActions?: boolean;
    taskBaseline?: string;
    updateTaskBaseline?: boolean;
    failOnTaskRegression?: boolean;
  }) => {
    requireModelKey("run");

    if (options.failOnTaskRegression && !options.taskBaseline) {
      console.error(chalk.red("  --fail-on-task-regression needs --task-baseline <file>"));
      process.exit(1);
    }
    // A gate with nothing to compare against has not passed. Exiting 0 let a typo'd path, or a
    // baseline never committed, pass CI forever (ENG-003). Checked before any model call.
    if (options.failOnTaskRegression && !options.updateTaskBaseline && options.taskBaseline && !fs.existsSync(options.taskBaseline)) {
      console.error(chalk.red(`  Task gate cannot run: no task baseline at ${options.taskBaseline}. Create and commit one with --update-task-baseline.`));
      process.exit(1);
    }
    // Validated before any model call so a malformed file fails in seconds, not after the run.
    let taskBaseline: TaskBaseline | null = null;
    if (!options.updateTaskBaseline && options.taskBaseline && fs.existsSync(options.taskBaseline)) {
      try {
        taskBaseline = taskBaselineSchema.parse(JSON.parse(fs.readFileSync(options.taskBaseline, "utf8")));
      } catch (error) {
        console.error("");
        console.error(chalk.red(`  Could not read task baseline ${options.taskBaseline}`));
        console.error(chalk.dim(`  ${error instanceof z.ZodError ? error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ") : error instanceof Error ? error.message : String(error)}`));
        console.error(chalk.dim('  Expected { "tasks": { "<personaId>": "achieved" | "blocked" } }. Recreate it with --update-task-baseline.'));
        console.error("");
        process.exit(1);
      }
    }

    // Vet the target first. runMultiPersonaTest checks again, but persona
    // generation runs before it and costs model calls — no reason to spend them
    // on a URL we are going to refuse.
    try {
      await assertUrlAllowed(url, { allowPrivate: options.allowPrivate });
    } catch (error) {
      if (error instanceof BlockedUrlError) {
        console.error("");
        console.error(chalk.red(`  ${error.message}`));
        if (/private network/.test(error.message)) {
          console.error(chalk.dim(`  If this is your own app or staging box, re-run with --allow-private`));
        }
        console.error("");
        process.exit(1);
      }
      throw error;
    }

    // Validate the session before persona generation spends model calls, and
    // warn on a stale one: a run with an expired session silently audits the
    // login page and reports its problems as the application's.
    if (options.session) {
      try {
        resolveSessionFile(options.session);
      } catch (error) {
        if (error instanceof SessionError) {
          console.error("");
          console.error(chalk.red(`  ${error.message}`));
          console.error("");
          process.exit(1);
        }
        throw error;
      }

      const live = await sessionIsLive(url, options.session, { allowPrivate: options.allowPrivate });
      if (!live) {
        console.error("");
        console.error(chalk.red("  That session no longer signs you in. It has probably expired."));
        console.error(chalk.dim(`  Refresh it with:  personaudit auth ${url} --save ${options.session}`));
        console.error(chalk.dim("  Continuing would audit the login page and report its issues as your app's."));
        console.error("");
        process.exit(1);
      }
    }

    console.log("");
    console.log(chalk.bold(`  Personaudit v${pkg.version}`));
    console.log(chalk.dim(`  Testing: ${url}`));
    if (options.session) console.log(chalk.dim(`  Signed in via: ${options.session}`));
    console.log("");

    // Resolve personas
    let personas: Persona[];

    if (options.count) {
      const count = options.count;
      const genSpinner = ora(`Generating ${count} personas from URL...`).start();
      try {
        personas = await generatePersonasFromUrl(url, count, {
          allowPrivate: options.allowPrivate,
          sessionFile: options.session,
        });
        genSpinner.succeed(`Generated ${personas.length} personas`);
      } catch (error) {
        genSpinner.fail(`Failed to generate personas: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    } else if (options.describe) {
      const count = 4;
      const genSpinner = ora(`Generating personas from description...`).start();
      try {
        personas = await generatePersonasFromDescription(options.describe, count);
        genSpinner.succeed(`Generated ${personas.length} personas`);
      } catch (error) {
        genSpinner.fail(`Failed to generate personas: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
      }
    } else {
      const allPersonas = getAllPersonas();

      // "all" means this project's personas when it has any. The built-in
      // library describes generic web users, and generic users find generic
      // problems; a project that has written down its own users has said who
      // matters, so mixing the library back in only dilutes the run. Name them
      // explicitly with --personas to get a built-in anyway.
      const useProject = options.personas === "all" && hasProjectPersonas();
      const personaIds =
        options.personas === "all"
          ? Object.keys(allPersonas).filter((id) => !useProject || personaSource(id) === "project")
          : options.personas.split(",").map((s) => s.trim());

      if (useProject) {
        console.log(chalk.dim(`  Using ${personaIds.length} personas from ./${PROJECT_DIR}/`));
      }

      personas = personaIds.map((id) => {
        const persona = allPersonas[id];
        if (!persona) {
          const replacement = RETIRED_PERSONA_IDS[id];
          if (replacement !== undefined) {
            console.error(chalk.red(`Persona "${id}" has been retired.`));
            console.error(
              chalk.dim(
                replacement
                  ? `  Use "${replacement}" instead. We no longer simulate disabled users.
  Accessibility is measured by axe-core at every state reached.
  See docs/PLAN-2026-07-15-repositioning.md`
                  : `  It was removed: colour contrast is checked deterministically by axe-core,
  which is more reliable than a model roleplaying a disability.
  See docs/PLAN-2026-07-15-repositioning.md`
              )
            );
            process.exit(1);
          }
          console.error(chalk.red(`Unknown persona: ${id}`));
          console.error(
            chalk.dim(
              `Available: ${Object.keys(allPersonas).join(", ")}`
            )
          );
          process.exit(1);
        }
        return persona;
      });
    }

    console.log(
      chalk.dim(
        `  Personas: ${personas.map((p) => `${p.name} (${p.id})`).join(", ")}`
      )
    );
    console.log("");

    const outputDir = path.resolve(options.output);
    const isParallel = !options.sequential;

    // Track spinners per persona
    const spinners = new Map<string, ReturnType<typeof ora>>();

    // Opt-in agent tracing (PERSONAUDIT_SENTRY_DSN). No-op when unset.
    await initTracing();
    const result = await runMultiPersonaTest({
      url,
      personas,
      outputDir,
      parallel: isParallel,
      runAxe: options.axe,
      allowPrivate: options.allowPrivate,
      sessionFile: options.session,
      blockDestructiveActions: options.blockDestructiveActions,
      onProgress: (event: ProgressEvent) => {
        switch (event.type) {
          case "axe_start": {
            const s = ora(event.message).start();
            spinners.set("axe", s);
            break;
          }
          case "axe_complete": {
            const s = spinners.get("axe");
            if (s) {
              if (event.message.includes("failed")) s.fail(event.message);
              else s.succeed(event.message);
            }
            break;
          }
          case "persona_start": {
            const s = ora(event.message).start();
            if (event.persona) spinners.set(event.persona, s);
            break;
          }
          case "persona_complete": {
            const s = event.persona ? spinners.get(event.persona) : undefined;
            if (s) {
              if (event.message.includes("failed")) s.fail(event.message);
              else s.succeed(event.message);
            }
            break;
          }
          case "report_start": {
            const s = ora(event.message).start();
            spinners.set("report", s);
            break;
          }
          case "report_complete": {
            const s = spinners.get("report");
            if (s) s.succeed(event.message);
            break;
          }
        }
      },
    }).finally(() => flushTracing()); // before any process.exit below drops buffered spans

    console.log("");

    // Print conflicts if any
    if (result.conflicts.length > 0) {
      console.log(chalk.yellow(`  ${result.conflicts.length} persona conflict(s) detected:`));
      for (const c of result.conflicts.slice(0, 5)) {
        console.log(chalk.dim(`    - ${c.description}`));
      }
      console.log("");
    }

    // Lead with task success: it is the number that means something and the
    // one that moves when the site improves.
    const { achieved, total, errored } = result.taskSuccess;
    const uxFindings = result.personas.flatMap((p) => p.agentResult.findings);
    const states = new Set(result.personas.flatMap((p) => p.agentResult.pagesVisited));
    const sev = (list: typeof uxFindings, s: string) => list.filter((f) => f.severity === s).length;

    console.log("");
    const successColour = achieved === total ? chalk.green : achieved === 0 ? chalk.red : chalk.yellow;
    console.log(successColour(`  Task success: ${achieved}/${total} personas achieved their goal`));
    if (errored > 0) {
      console.log(chalk.red(`  ${errored} persona run${errored === 1 ? "" : "s"} errored before a first step; see the report.`));
    }
    console.log(chalk.dim(`  States reached: ${states.size}`));
    // Count distinct rules, matching the report. Counting elements says "94
    // defects" where the report says 15, and two numbers for one thing is how a
    // buyer decides neither is true.
    const axeGroups = groupAxeByRule(result.axeFindings);
    const groupSev = (s: string) => axeGroups.filter((g) => g.severity === s).length;
    console.log(
      `  Accessibility: ${axeGroups.length} failing rule${axeGroups.length === 1 ? "" : "s"}` +
        chalk.dim(` (${groupSev("critical")} critical, ${groupSev("serious")} serious) across ${result.axeFindings.length} elements · axe-core`),
    );
    console.log(
      `  UX observations: ${uxFindings.length}` +
        chalk.dim(` (${sev(uxFindings, "critical")} critical, ${sev(uxFindings, "serious")} serious) · AI judgement`),
    );
    console.log(chalk.dim(`  Report: ${result.reportPath}`));
    console.log("");
    // Every run broke: that is a failed command, not a site where nobody succeeded.
    if (total > 0 && errored === total) process.exit(1);

    // --update-task-baseline: snapshot current outcomes, exit clean.
    if (options.updateTaskBaseline) {
      const baselinePath = options.taskBaseline ?? "./personaudit-task-baseline.json";
      let previousBaseline: TaskBaseline | null = null;
      if (fs.existsSync(baselinePath)) {
        try {
          previousBaseline = taskBaselineSchema.parse(JSON.parse(fs.readFileSync(baselinePath, "utf8")));
        } catch {
          console.log(chalk.yellow(`  Existing baseline at ${baselinePath} could not be read; writing a fresh one.`));
        }
      }
      const snapshot = taskBaselineFromResults(result.personas, { url, createdAt: new Date().toISOString() }, previousBaseline);
      fs.writeFileSync(baselinePath, JSON.stringify(snapshot, null, 2));
      console.log(chalk.green(`  Task baseline written to ${baselinePath} (${Object.keys(snapshot.tasks).length} persona goals)`));
      if (errored > 0) console.log(chalk.yellow(`  ${errored} errored run(s) kept their previous baseline entry, if any.`));
      console.log("");
      return;
    }

    // --fail-on-task-regression: the CI gate. Fail only when a goal that achieved in the baseline no longer does.
    if (options.failOnTaskRegression) {
      if (!taskBaseline) {
        // Unreachable after the pre-run check; kept fail-closed in case the file vanished mid-run.
        console.log(chalk.red(`  Task gate cannot run: no task baseline at ${options.taskBaseline}.`));
        console.log("");
        process.exit(1);
      }
      const gate = evaluateTaskGate(taskStatuses(result.personas), taskBaseline);
      if (gate.newlyAchieved.length > 0) {
        console.log(chalk.green(`  ${gate.newlyAchieved.length} persona goal(s) newly achieved since the baseline: ${gate.newlyAchieved.join(", ")}`));
      }
      if (gate.passed) {
        console.log(chalk.green("  Task gate passed: no persona goal regressed"));
        console.log("");
        return;
      }
      if (gate.regressed.length > 0) {
        console.log(chalk.red(`  Task gate FAILED: ${gate.regressed.length} persona goal${gate.regressed.length === 1 ? "" : "s"} regressed: ${gate.regressed.join(", ")}`));
      }
      if (gate.incomplete) {
        const blockers = gate.errored.filter((id) => taskBaseline.tasks[id] === "achieved");
        console.log(chalk.red(`  Task gate INCOMPLETE: ${blockers.length} persona${blockers.length === 1 ? "" : "s"} that achieved in the baseline errored, so the result is unknown: ${blockers.join(", ")}`));
        console.log(chalk.dim("    Fix the run error and re-run. An errored run is neither a pass nor a regression."));
      }
      console.log("");
      process.exit(gate.exitCode);
    }
  });

// --- Generate command ---

program
  .command("generate")
  .description("Generate personas for a URL without running tests")
  .argument("<url>", "URL to generate personas for")
  .option("--count <n>", "Number of personas to generate", positiveIntOption("--count", MAX_PERSONA_COUNT), 4)
  .option("--describe <text>", "Generate personas from a text description instead of URL analysis")
  .option("--allow-private", "Allow localhost / private-network targets. For your own app or staging box.")
  .option("--session <file>", "Saved session from `personaudit auth`, so personas are derived from the signed-in app.")
  .option("--save", "Write the personas into ./mpersonas/ so you can edit and commit them")
  .action(async (url: string, options: { count: number; describe?: string; allowPrivate?: boolean; session?: string; save?: boolean }) => {
    requireModelKey("generate");
    const count = options.count;
    const spinner = ora(`Generating ${count} personas...`).start();

    try {
      const personas = options.describe
        ? await generatePersonasFromDescription(options.describe, count)
        : await generatePersonasFromUrl(url, count, {
            allowPrivate: options.allowPrivate,
            sessionFile: options.session,
          });

      spinner.succeed(`Generated ${personas.length} personas`);
      console.log("");

      const saved: string[] = [];
      for (const persona of personas) {
        if (options.save) saved.push(saveCustomPersona(persona));
        console.log(`  ${chalk.cyan(persona.id)}`);
        console.log(`    ${persona.name}: ${persona.description}`);
        console.log(
          chalk.dim(
            `    Tech: ${persona.techProficiency}/5 | Steps: ${persona.maxSteps} | ${persona.isMobile ? "Mobile" : "Desktop"} | ${persona.connectionSpeed}`
          )
        );
        if (persona.inputModality === "keyboard") {
          console.log(chalk.dim(`    Input: keyboard only`));
        }
        console.log(chalk.dim(`    Goals: ${persona.goals.join("; ")}`));
        console.log("");
      }

      // Generated personas are a first draft. You know your users; the model
      // only saw your markup. Editing them is the point, so say so.
      if (options.save) {
        console.log(chalk.green(`  Saved ${saved.length} personas to ./${PROJECT_DIR}/`));
        console.log(chalk.dim("  Edit their goals to match what you actually care about, then commit them."));
        console.log(chalk.dim(`  They are picked up automatically by:  personaudit run ${url}`));
      } else {
        console.log(chalk.dim(`  Re-run with --save to write these into ./${PROJECT_DIR}/ so you can edit and commit them.`));
      }
      console.log("");
    } catch (error) {
      spinner.fail(`Failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });

// --- List command ---

program
  .command("list")
  .description("List available personas")
  .option("-c, --category <category>", "Filter by category")
  .action((options: { category?: string }) => {
    const allPersonas = getAllPersonas();

    let filteredIds: string[];
    if (options.category) {
      const categoryIds = personasByCategory[options.category];
      if (!categoryIds) {
        console.error(chalk.red(`Unknown category: ${options.category}`));
        console.error(
          chalk.dim(`Available categories: ${Object.keys(personasByCategory).join(", ")}`)
        );
        process.exit(1);
      }
      filteredIds = categoryIds.filter((id) => Object.hasOwn(allPersonas, id));
    } else {
      filteredIds = Object.keys(allPersonas);
    }

    console.log("");
    console.log(chalk.bold("  Available Personas"));
    if (options.category) {
      console.log(chalk.dim(`  Category: ${options.category}`));
    }
    console.log("");

    for (const id of filteredIds) {
      const persona = allPersonas[id];
      if (!persona) continue;
      const customTag = isCustomPersona(id) ? chalk.yellow(" [custom]") : "";
      console.log(`  ${chalk.cyan(id)}${customTag}`);
      console.log(`    ${persona.name}: ${persona.description}`);
      console.log(
        chalk.dim(
          `    Tech: ${persona.techProficiency}/5 | Steps: ${persona.maxSteps} | ${persona.isMobile ? "Mobile" : "Desktop"} | ${persona.connectionSpeed}`
        )
      );
      if (persona.inputModality === "keyboard") {
        console.log(chalk.dim(`    Input: keyboard only`));
      }
      console.log("");
    }
  });

// --- Create command ---

function toKebabCase(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function parseConnectionSpeed(input: string): "fast" | "3g" | "slow-3g" {
  const normalized = input.trim().toLowerCase();
  if (normalized === "3g") return "3g";
  if (normalized === "slow-3g") return "slow-3g";
  return "fast";
}

function parsePatienceLevel(input: string): "low" | "medium" | "high" {
  const normalized = input.trim().toLowerCase();
  if (normalized === "low") return "low";
  if (normalized === "high") return "high";
  return "medium";
}

function parseTechProficiency(input: string): 1 | 2 | 3 | 4 | 5 {
  const n = parseInt(input, 10);
  if (n >= 1 && n <= 5) return n as 1 | 2 | 3 | 4 | 5;
  return 3;
}

function parseViewport(device: string): { viewport: { width: number; height: number }; isMobile: boolean } {
  if (device.trim().toLowerCase() === "mobile") {
    return { viewport: { width: 390, height: 844 }, isMobile: true };
  }
  return { viewport: { width: 1440, height: 900 }, isMobile: false };
}

program
  .command("create")
  .description("Create a custom persona")
  .option("--from-json <path>", "Import persona from a JSON file")
  .action(async (options: { fromJson?: string }) => {
    if (options.fromJson) {
      try {
        const content = fs.readFileSync(path.resolve(options.fromJson), "utf-8");
        const data = JSON.parse(content);

        const parsed = importedPersonaSchema.safeParse(data);
        if (!parsed.success) {
          console.error(chalk.red(`Invalid persona format: ${parsed.error.message}`));
          process.exit(1);
        }

        const persona: Persona = {
          ...parsed.data,
          systemPrompt: parsed.data.systemPrompt || generateSystemPrompt(parsed.data),
        };
        saveCustomPersona(persona);
        console.log(chalk.green(`Saved custom persona: ${persona.id} (${persona.name})`));
      } catch (error) {
        console.error(chalk.red(`Failed to import: ${error instanceof Error ? error.message : String(error)}`));
        process.exit(1);
      }
      return;
    }

    // Interactive prompts
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    try {
      const name = (await rl.question("Name (required): ")).trim();
      if (!name) {
        console.error(chalk.red("Name is required"));
        process.exit(1);
      }

      const suggestedId = toKebabCase(name);
      const idInput = (await rl.question(`ID [${suggestedId}]: `)).trim();
      const id = idInput || suggestedId;

      const description = (await rl.question("Description (required): ")).trim();
      if (!description) {
        console.error(chalk.red("Description is required"));
        process.exit(1);
      }

      const goalsInput = (await rl.question("Goals (comma-separated): ")).trim();
      const goals = goalsInput ? goalsInput.split(",").map((s) => s.trim()).filter(Boolean) : [];

      const frustInput = (await rl.question("Frustrations (comma-separated): ")).trim();
      const frustrations = frustInput ? frustInput.split(",").map((s) => s.trim()).filter(Boolean) : [];

      const techInput = (await rl.question("Tech proficiency (1-5) [3]: ")).trim();
      const techProficiency = parseTechProficiency(techInput || "3");

      const deviceInput = (await rl.question("Device (desktop/mobile) [desktop]: ")).trim();
      const { viewport, isMobile } = parseViewport(deviceInput || "desktop");

      const connInput = (await rl.question("Connection speed (fast/3g/slow-3g) [fast]: ")).trim();
      const connectionSpeed = parseConnectionSpeed(connInput || "fast");

      // Deliberately no "accessibility needs" prompt. Custom personas are UX
      // opinion profiles; accessibility comes from axe at every state and the
      // keyboard-traversal profile, never from a persona claiming a disability.
      const keyboardInput = (await rl.question("Keyboard-only navigation? (y/N): ")).trim().toLowerCase();
      const inputModality = keyboardInput === "y" || keyboardInput === "yes" ? "keyboard" : "pointer";

      const stepsInput = (await rl.question("Max steps [20]: ")).trim();
      const maxSteps = parseInt(stepsInput || "20", 10) || 20;

      const patienceInput = (await rl.question("Patience level (low/medium/high) [medium]: ")).trim();
      const patienceLevel = parsePatienceLevel(patienceInput || "medium");

      const partial: Omit<Persona, "systemPrompt"> = {
        id,
        name,
        description,
        goals,
        frustrations,
        techProficiency,
        kind: "ux",
        viewport,
        isMobile,
        connectionSpeed,
        inputModality,
        maxSteps,
        patienceLevel,
      };

      const persona: Persona = {
        ...partial,
        systemPrompt: generateSystemPrompt(partial),
      };

      const savedTo = saveCustomPersona(persona);
      console.log("");
      console.log(chalk.green(`Saved persona: ${id} (${name})`));
      console.log(chalk.dim(`  File: ${savedTo}`));
      console.log(chalk.dim("  Commit it: personas belong with the code they describe."));
    } finally {
      rl.close();
    }
  });

// --- Delete command ---

program
  .command("delete")
  .description("Delete a custom persona")
  .argument("<id>", "Persona ID to delete")
  .action((id: string) => {
    if (isBuiltinPersonaId(id) && !isCustomPersona(id)) {
      console.error(chalk.red(`Cannot delete built-in persona: ${id}`));
      process.exit(1);
    }

    if (!isCustomPersona(id)) {
      console.error(chalk.red(`Custom persona not found: ${id}`));
      process.exit(1);
    }

    try {
      deleteCustomPersona(id);
    } catch (error) {
      // A file saved before the id rule loads and runs, but its id fails validation here.
      console.error(chalk.red(`  ${error instanceof Error ? error.message : String(error)}`));
      console.error(chalk.dim("  Delete its JSON file under ./mpersonas/ (or ~/.mpersonas/personas/) by hand."));
      process.exit(1);
    }
    console.log(chalk.green(`Deleted custom persona: ${id}`));
  });

// Before the action, so the question never competes with a spinner.
program.hook("preAction", async (_program, command) => {
  if (["scan", "grade", "auth"].includes(command.name())) await offerBrowserInstall();
});

program.parseAsync().catch((error: unknown) => {
  if (error instanceof BrowserMissingError) {
    console.error(chalk.red(`  ${error.message}`));
    process.exit(1);
  }
  // Expected failures (an entry URL that 404s, a failed scan) get one red line, not a stack.
  // Exit 1 is error; 2 stays reserved for gate failures.
  console.error(chalk.red(`  ${error instanceof Error ? error.message : String(error)}`));
  if (process.env.DEBUG && error instanceof Error && error.stack) console.error(chalk.dim(error.stack));
  process.exit(1);
});
