import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bundledPlaywrightCli, canOfferInstall, installerEnv, isYes } from "./install-browser.js";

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

  it("keeps .env values away from the installer, except the browser folder", () => {
    const current = { HOME: "/h", NODE_OPTIONS: "--require ./x.cjs", PLAYWRIGHT_DOWNLOAD_HOST: "http://x", PLAYWRIGHT_BROWSERS_PATH: "/b" };
    expect(installerEnv({ HOME: "/h" }, current)).toEqual({ HOME: "/h", PLAYWRIGHT_BROWSERS_PATH: "/b" });
  });
});
