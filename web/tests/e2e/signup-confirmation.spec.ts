import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { TEST_USER } from "./constants";

test.use({ storageState: { cookies: [], origins: [] } });

test("confirms a new account through the local signup email and preserves its destination", async ({ page, request, baseURL }) => {
  const app = new URL(baseURL ?? "");
  const auth = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  const loopback = ["localhost", "127.0.0.1"];
  expect(loopback).toContain(app.hostname);
  expect(loopback).toContain(auth.hostname);

  const email = `signup-${randomUUID()}@personaudit.test`;
  await page.goto("/auth/signup?returnTo=%2Fprojects");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(TEST_USER.password);
  await page.getByLabel("Confirm password", { exact: true }).fill(TEST_USER.password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const inbox = new URL("http://127.0.0.1:54324/view/latest.html");
  inbox.searchParams.set("query", `to:${email}`);
  await expect.poll(async () => (await request.get(inbox.href)).status(), { timeout: 15_000 }).toBe(200);

  const emailPage = await page.context().newPage();
  await emailPage.goto(inbox.href);
  const link = await emailPage.getByRole("link", { name: "Confirm email address", exact: true }).getAttribute("href");
  const confirmation = new URL(link ?? "");
  expect(loopback).toContain(confirmation.hostname);
  await emailPage.close();

  // Use the original tab context so the verifier cookie from signup is available.
  await page.goto(confirmation.href);
  await expect(page).toHaveURL(new URL("/projects", app).href);
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
});
