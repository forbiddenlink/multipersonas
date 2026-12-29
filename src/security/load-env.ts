import { config } from "dotenv";

/**
 * The only names a project's `.env` may set. The file comes from the current folder, which
 * may be someone else's repo. Anything that can run code, or choose where traffic or trace
 * data goes (NODE_OPTIONS, PLAYWRIGHT_BROWSERS_PATH, AUDIT_BROWSER_PROXY,
 * PERSONAUDIT_SENTRY_DSN), must come from the shell. List exact names, never a prefix.
 */
const ALLOWED: ReadonlySet<string> = new Set([
  "ANTHROPIC_API_KEY",
  "PERSONAUDIT_MODEL",
  "MULTIPERSONAS_MODEL",
  "MP_BLOCK_DESTRUCTIVE_ACTIONS",
]);

/** Copies allowed names into `target`. A value the shell already set wins. */
export function applyEnvFile(
  parsed: Readonly<Record<string, string>>,
  target: Record<string, string | undefined> = process.env,
): void {
  for (const [name, value] of Object.entries(parsed)) {
    if (ALLOWED.has(name) && target[name] === undefined) target[name] = value;
  }
}

// Runs on import, because playwright reads its settings when it is imported.
applyEnvFile(config({ processEnv: {}, quiet: true }).parsed ?? {});
