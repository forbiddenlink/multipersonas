/**
 * Compare models on a fixed set of persona walks. See experiments/eval-walks/README.md.
 *
 *   pnpm exec tsx scripts/eval-walks.ts --models claude-sonnet-5,claude-sonnet-5-5
 *
 * Options: --max-calls N (default 150, whole run)  --step-cap N (default 10)
 *          --repeat N (default 1: run each case N times, for percentiles worth reading)
 *          --out DIR (default /Volumes/LizsDisk/_wt/eval-walks-<timestamp>)
 *
 * Prints only whether the API key is set, never its value.
 */
import "dotenv/config";
import { spawn, type ChildProcess } from "node:child_process";
import { runEval, formatTable, repeatCases, WALK_CASES } from "../experiments/eval-walks/harness.js";
import { initTracing, flushTracing } from "../src/telemetry/sentry.js";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

async function startFixture(port: number): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["--import", "tsx", "experiments/task-success-validity/saved-task-fixture.ts"], {
    env: { ...process.env, FIXTURE_PORT: String(port) }, stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (c) => reject(new Error(`fixture exited early (${c})`)));
    child.stdout!.on("data", (d: Buffer) => { if (String(d).includes("listening")) resolve(); });
  });
  return child;
}

async function main(): Promise<void> {
  const keySet = Boolean(process.env["ANTHROPIC_API_KEY"]);
  console.log(`ANTHROPIC_API_KEY: ${keySet ? "set" : "unset"}`);
  if (!keySet) {
    console.log("Skipping: no key. Run with a key available:\n  pnpm exec tsx scripts/eval-walks.ts --models claude-sonnet-5,claude-sonnet-5-5");
    process.exit(2);
  }
  const models = arg("models", "claude-sonnet-5,claude-sonnet-5-5").split(",").map((s) => s.trim()).filter(Boolean);
  const outDir = arg("out", `/Volumes/LizsDisk/_wt/eval-walks-${Date.now()}`);
  const port = 3189;
  // Opt-in agent tracing (PERSONAUDIT_SENTRY_DSN): one trace per walk.
  await initTracing();
  const fixture = await startFixture(port);
  try {
    const report = await runEval({
      modelIds: models, baseUrl: `http://127.0.0.1:${port}`, outDir,
      cases: repeatCases(WALK_CASES, Number(arg("repeat", "1"))),
      maxCalls: Number(arg("max-calls", "150")), stepCap: Number(arg("step-cap", "10")),
    });
    console.log(formatTable(report));
    console.log(`\nJSON: ${outDir}/eval-walks.json`);
  } finally {
    fixture.removeAllListeners("exit");
    fixture.kill();
    await flushTracing();
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
