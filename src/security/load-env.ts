import { config } from "dotenv";

/**
 * The only names a project's `.env` may set. The file comes from the current folder, which
 * may be someone else's repo. Names such as NODE_OPTIONS, LD_PRELOAD or
 * PLAYWRIGHT_BROWSERS_PATH would let it run its own code, so everything else is ignored.
 */
const ALLOWED = /^(ANTHROPIC_API_KEY|MULTIPERSONAS_MODEL|MP_BLOCK_DESTRUCTIVE_ACTIONS|DEBUG|(PERSONAUDIT|AUDIT)_[A-Z_]+)$/;

/** Copies allowed names into `target`. A value the shell already set wins. */
export function applyEnvFile(
  parsed: Readonly<Record<string, string>>,
  target: Record<string, string | undefined> = process.env,
): void {
  for (const [name, value] of Object.entries(parsed)) {
    if (ALLOWED.test(name) && target[name] === undefined) target[name] = value;
  }
}

// Runs on import, because playwright reads its settings when it is imported.
applyEnvFile(config({ processEnv: {}, quiet: true }).parsed ?? {});
