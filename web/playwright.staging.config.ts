import { defineConfig, devices } from "@playwright/test";

const configuredUrl = process.env.PERSONAUDIT_STAGING_URL;
if (!configuredUrl) throw new Error("Set PERSONAUDIT_STAGING_URL to the deployed staging app.");

const baseURL = new URL(configuredUrl);
if (baseURL.protocol !== "https:" || ["personaudit.com", "www.personaudit.com"].includes(baseURL.hostname)) {
  throw new Error("The staging canary requires a non-production HTTPS deployment.");
}

export default defineConfig({
  testDir: "./tests/staging",
  workers: 1,
  retries: 0,
  timeout: 9 * 60_000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: baseURL.origin,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
});
