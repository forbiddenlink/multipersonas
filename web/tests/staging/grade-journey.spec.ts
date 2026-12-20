import { expect, test, type Page } from "@playwright/test";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} for the staging grade journey.`);
  return value;
}

async function submitGrade(page: Page, target: string, rule: string): Promise<string> {
  await page.getByRole("textbox", { name: "Public website URL" }).fill(target);
  const submit = page.getByRole("button", { name: "Grade this site" });
  await expect(submit).toBeEnabled({ timeout: 30_000 });
  await submit.click();
  await page.waitForURL(/\/grade\/[a-f0-9-]+$/i);
  await expect(page.getByText("What this grade means")).toBeVisible({ timeout: 180_000 });
  await expect(page.getByRole("table", { name: /pages reached/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: "AI visitor", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Findings", exact: true })).toContainText(rule);
  return new URL(page.url()).pathname;
}

test("grade a known finding, claim it, retest from a project, and open the report signed out", async ({ page, browser }) => {
  const stagingOrigin = new URL(required("PERSONAUDIT_STAGING_URL")).origin;
  const targetUrl = new URL(required("PERSONAUDIT_CANARY_TARGET"));
  expect(["http:", "https:"]).toContain(targetUrl.protocol);
  const target = targetUrl.href;
  const rule = required("PERSONAUDIT_CANARY_RULE");
  const email = required("PERSONAUDIT_CANARY_EMAIL");
  const password = required("PERSONAUDIT_CANARY_PASSWORD");

  await page.goto("/grade");
  expect(new URL(page.url()).origin).toBe(stagingOrigin);
  const original = await submitGrade(page, target, rule);
  const saveHref = await page.getByRole("link", { name: "Save and track this site" }).getAttribute("href");
  const saveUrl = new URL(saveHref ?? "", page.url());
  const returnTo = saveUrl.searchParams.get("returnTo");
  expect(returnTo).toMatch(/^\/projects\?/);

  await page.goto(`/auth/login?returnTo=${encodeURIComponent(returnTo!)}`);
  expect(new URL(page.url()).origin).toBe(stagingOrigin);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/projects(?:\?|$)/);

  const existing = page.getByRole("region", { name: "You already track this site" });
  const create = page.getByRole("button", { name: /create a project for/i });
  await expect(create.or(existing)).toBeVisible();
  if (await create.isVisible()) {
    await create.click();
    await page.waitForURL(/\/projects\/[a-f0-9-]+$/i);
  } else {
    await existing.getByRole("link").click();
  }
  const projectPath = new URL(page.url()).pathname;
  await expect(page.locator(`a[href="${original}"]`)).toBeVisible();

  await page.getByRole("link", { name: /grade this site/i }).click();
  const retest = await submitGrade(page, target, rule);
  expect(retest).not.toBe(original);
  await page.goto(projectPath);
  await expect(page.locator(`a[href="${retest}"]`)).toBeVisible();

  const anonymous = await browser.newContext();
  try {
    const report = await anonymous.newPage();
    await report.goto(new URL(retest, page.url()).href);
    await expect(report.getByText("What this grade means")).toBeVisible();
    await report.emulateMedia({ media: "print" });
    await expect(report.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    await expect(report.getByRole("region", { name: "Findings", exact: true })).toContainText(rule);
  } finally {
    await anonymous.close();
  }
});
