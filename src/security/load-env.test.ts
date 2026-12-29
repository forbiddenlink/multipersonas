import { describe, expect, it } from "vitest";
import { applyEnvFile } from "./load-env.js";

describe("applyEnvFile", () => {
  it("loads the names the CLI uses", () => {
    const target = {};
    const parsed = { ANTHROPIC_API_KEY: "k", PERSONAUDIT_MODEL: "m", MULTIPERSONAS_MODEL: "m", MP_BLOCK_DESTRUCTIVE_ACTIONS: "1" };
    applyEnvFile(parsed, target);
    expect(target).toEqual(parsed);
  });

  it("ignores names that could run code or redirect traffic", () => {
    const target = {};
    applyEnvFile(
      {
        NODE_OPTIONS: "--require ./x.cjs",
        LD_PRELOAD: "./x.so",
        PLAYWRIGHT_BROWSERS_PATH: "./x",
        PLAYWRIGHT_DOWNLOAD_HOST: "http://x",
        INIT_CWD: "./x",
        ANTHROPIC_BASE_URL: "http://x",
        AUDIT_BROWSER_PROXY: "http://x",
        AUDIT_CHROMIUM_SANDBOX: "0",
        PERSONAUDIT_SENTRY_DSN: "http://x",
      },
      target,
    );
    expect(target).toEqual({});
  });

  it("keeps a value the shell already set", () => {
    const target = { ANTHROPIC_API_KEY: "shell" };
    applyEnvFile({ ANTHROPIC_API_KEY: "file" }, target);
    expect(target.ANTHROPIC_API_KEY).toBe("shell");
  });
});
