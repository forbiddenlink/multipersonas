import { existsSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { bundledPlaywrightCli, canOfferInstall, isYes, offerBrowserInstall } from "./install-browser.js";

const { launch, question } = vi.hoisted(() => ({ launch: vi.fn(), question: vi.fn(async () => "n") }));
// The full Chromium "exists" (this node binary stands in for it); the headless shell may not.
vi.mock("playwright", () => ({ chromium: { executablePath: () => process.execPath, launch } }));
vi.mock("node:readline/promises", () => ({ createInterface: () => ({ question, close: () => {} }) }));

describe("install-browser", () => {
  it("finds the CLI of the installed playwright", () => {
    expect(existsSync(bundledPlaywrightCli())).toBe(true);
  });

  it("asks only at an interactive terminal", () => {
    expect(canOfferInstall({}, true)).toBe(true);
    expect(canOfferInstall({}, false)).toBe(false);
    expect(canOfferInstall({ CI: "true" }, true)).toBe(false);
  });

  it("treats Enter as yes and anything unclear as no", () => {
    for (const yes of ["", "y", "Y", " yes "]) expect(isYes(yes)).toBe(true);
    for (const no of ["n", "no", "what"]) expect(isYes(no)).toBe(false);
  });
});

describe("offerBrowserInstall", () => {
  async function atTerminal(run: () => Promise<void>) {
    const tty = [process.stdin, process.stderr].map((s) => [s, Object.getOwnPropertyDescriptor(s, "isTTY")] as const);
    for (const [s] of tty) Object.defineProperty(s, "isTTY", { value: true, configurable: true });
    vi.stubEnv("CI", "");
    try {
      await run();
    } finally {
      for (const [s, d] of tty) {
        if (d) Object.defineProperty(s, "isTTY", d);
        else delete (s as { isTTY?: boolean }).isTTY;
      }
      vi.unstubAllEnvs();
    }
  }

  it("offers the install when only the headless browser is missing", async () => {
    launch.mockRejectedValue(new Error("browserType.launch: Executable doesn't exist at /x/headless_shell"));
    question.mockClear();
    await atTerminal(offerBrowserInstall);
    expect(question).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when the headless browser launches", async () => {
    launch.mockResolvedValue({ close: async () => {} });
    question.mockClear();
    await atTerminal(offerBrowserInstall);
    expect(question).not.toHaveBeenCalled();
  });
});
