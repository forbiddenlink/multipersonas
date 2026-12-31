import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

// The seed creates two runs of this URL: the first-time visitor was blocked, then reached the
// goal; the power user did the reverse.
const REPEAT_URL = "https://repeat.example.com/";

async function repeatRunIds(): Promise<{ earlier: string; latest: string }> {
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  const { data, error } = await admin
    .from("test_runs")
    .select("id")
    .eq("url", REPEAT_URL)
    .order("created_at", { ascending: true });
  if (error || data.length !== 2) throw error ?? new Error(`expected 2 repeat runs, got ${data?.length}`);
  return { earlier: data[0]!.id, latest: data[1]!.id };
}

test("a repeat run shows what changed for each persona and links to both replays", async ({ page }) => {
  const { earlier, latest } = await repeatRunIds();
  await page.goto(`/audits/${latest}`);

  const panel = page.getByRole("region", { name: "Since the last run" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("listitem").filter({ hasText: "better" })).toHaveCount(1);
  await expect(panel.getByRole("listitem").filter({ hasText: "worse" })).toHaveCount(1);
  await expect(panel).toContainText("could be luck");

  await panel.getByRole("link", { name: /earlier run: blocked/ }).click();
  await expect(page).toHaveURL(new RegExp(`/audits/${earlier}\\?persona=first-time-visitor&step=\\d+$`));
});

test("the first run of a URL has no comparison", async ({ page }) => {
  const { earlier } = await repeatRunIds();
  await page.goto(`/audits/${earlier}`);
  await expect(page.getByRole("heading", { name: REPEAT_URL })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Since the last run" })).toHaveCount(0);
});
