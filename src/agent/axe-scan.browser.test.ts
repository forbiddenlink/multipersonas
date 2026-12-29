import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chromium, type Browser, type Page } from "playwright";

// Only the clickable-not-focusable probe is under test here; stub axe itself.
vi.mock("@axe-core/playwright", () => ({
  AxeBuilder: class {
    options(): this { return this; }
    withTags(): this { return this; }
    async analyze(): Promise<{ violations: never[] }> { return { violations: [] }; }
  },
}));

import { CLICKABLE_NOT_FOCUSABLE, runAxeScanDetailed } from "./axe-scan.js";

// Opt-in locally (MP_BROWSER_TESTS=1); CI installs Chromium and runs this suite.
describe.runIf(process.env.MP_BROWSER_TESTS === "1")("clickable-not-focusable in a real page", () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
  });
  afterAll(async () => { await browser?.close(); });

  const clickables = async (html: string) => {
    await page.setContent(html);
    return (await runAxeScanDetailed(page)).needsReview.filter((f) => f.ruleId === CLICKABLE_NOT_FOCUSABLE);
  };

  it("flags a bare div with an inline click handler", async () => {
    expect(await clickables(`<div onclick="x()">Go</div>`)).toHaveLength(1);
  });

  it("skips a clickable inside a button", async () => {
    expect(await clickables(`<button><span onclick="x()">Go</span></button>`)).toHaveLength(0);
  });

  it("skips a clickable inside a link with href", async () => {
    expect(await clickables(`<a href="/x"><div onclick="x()">Go</div></a>`)).toHaveLength(0);
  });

  it("flags a clickable inside a tabindex=-1 container, which Tab cannot reach", async () => {
    expect(await clickables(`<main tabindex="-1"><div onclick="x()">Go</div></main>`)).toHaveLength(1);
  });

  it("skips a clickable inside a role=button or tabindex ancestor", async () => {
    expect(await clickables(`<div role="button"><span onclick="x()">Go</span></div>`)).toHaveLength(0);
    expect(await clickables(`<div tabindex="0"><span onclick="x()">Go</span></div>`)).toHaveLength(0);
  });

  it("skips a clickable wrapper that contains a focusable control", async () => {
    expect(await clickables(`<div onclick="x()"><button>Go</button></div>`)).toHaveLength(0);
  });

  it("still flags a wrapper whose only descendant is out of the tab order", async () => {
    expect(await clickables(`<div onclick="x()"><span tabindex="-1">Go</span></div>`)).toHaveLength(1);
  });
});
