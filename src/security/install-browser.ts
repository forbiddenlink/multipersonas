import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import * as readline from "node:readline/promises";
import { chromium } from "playwright";

/** The CLI of the playwright this package runs, so the browser build always matches it. */
export function bundledPlaywrightCli(): string {
  return path.join(path.dirname(createRequire(import.meta.url).resolve("playwright/package.json")), "cli.js");
}

/** Only a person at a terminal is asked. CI and pipes get the printed command instead. */
export function canOfferInstall(
  env: Readonly<Record<string, string | undefined>> = process.env,
  tty = Boolean(process.stdin.isTTY && process.stderr.isTTY),
): boolean {
  return tty && !env.CI;
}

/** Enter means yes. */
export function isYes(answer: string): boolean {
  return /^(y|yes)?$/i.test(answer.trim());
}

/**
 * Headless commands launch a separate headless shell, not the build `executablePath()` names,
 * so only a launch can tell whether it is there. `auth` also needs the headed build.
 */
async function browserMissing(): Promise<boolean> {
  if (!existsSync(chromium.executablePath())) return true;
  try {
    await (await chromium.launch({ headless: true })).close();
    return false;
  } catch (error) {
    return String(error).includes("Executable doesn't exist");
  }
}

/**
 * Offers to install Chromium before a command starts, when it is missing. If the person
 * declines or the install fails, the command goes on and the launch error names the fix.
 * Writes to stderr only: stdout may be `--json` output.
 */
export async function offerBrowserInstall(): Promise<void> {
  if (!canOfferInstall() || !(await browserMissing())) return;
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  let answer: string;
  try {
    answer = await rl.question("  Chromium is needed once and is not installed. Install it now? [Y/n] ");
  } finally {
    rl.close();
  }
  if (!isYes(answer)) return;
  spawnSync(process.execPath, [bundledPlaywrightCli(), "install", "chromium"], { stdio: ["inherit", 2, 2] });
}
