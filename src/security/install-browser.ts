import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import * as readline from "node:readline/promises";
import { chromium } from "playwright";
import { shellEnv } from "./shell-env.js";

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

/** Shell values only, plus the folder this process looks in, so both use the same one. */
export function installerEnv(
  shell: Readonly<Record<string, string | undefined>> = shellEnv,
  current: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string | undefined> {
  return { ...shell, PLAYWRIGHT_BROWSERS_PATH: current.PLAYWRIGHT_BROWSERS_PATH };
}

/**
 * Offers to install Chromium before a command starts, when it is missing. If the person
 * declines or the install fails, the command goes on and the launch error names the fix.
 * Writes to stderr only: stdout may be `--json` output.
 */
export async function offerBrowserInstall(): Promise<void> {
  if (!canOfferInstall() || existsSync(chromium.executablePath())) return;
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  let answer: string;
  try {
    answer = await rl.question("  Chromium is needed once and is not installed. Install it now? [Y/n] ");
  } finally {
    rl.close();
  }
  if (!isYes(answer)) return;
  spawnSync(process.execPath, [bundledPlaywrightCli(), "install", "chromium"], {
    stdio: ["inherit", 2, 2],
    env: installerEnv(),
  });
}
