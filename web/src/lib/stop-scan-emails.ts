import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";

const PAGE = 200;

/**
 * Turns off scheduled scan emails for the owners of these addresses. Schedules hold a user id and
 * the address lives in Supabase Auth, so each owner who still gets email is looked up. Safe to repeat.
 */
export async function stopScanEmails(admin: SupabaseClient<Database>, emails: string[]): Promise<void> {
  const stop = new Set(emails);
  const owners = new Set<string>();
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await admin
      .from("project_scan_schedules")
      .select("user_id")
      .eq("notify_email", true)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) owners.add(row.user_id);
    if ((data ?? []).length < PAGE) break;
  }

  for (const userId of owners) {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error && error.status !== 404) throw new Error(error.message);
    const email = data.user?.email?.toLowerCase();
    if (!email || !stop.has(email)) continue;
    const { error: updateError } = await admin
      .from("project_scan_schedules")
      .update({ notify_email: false })
      .eq("user_id", userId);
    if (updateError) throw new Error(updateError.message);
  }
}
