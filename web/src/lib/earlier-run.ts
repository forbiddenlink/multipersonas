import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/types";
import { pickEarlierRun } from "@/lib/persona-comparison";

type SB = SupabaseClient<Database>;

export interface EarlierRun {
  id: string;
  created_at: string;
  persona_ids: string[];
  task_definition: Json | null;
  scan_coverage?: Json | null;
}

/** How many earlier runs of the URL to look through for one with the same setup. */
const LOOK_BACK = 20;

/**
 * Find the earlier completed run that this run repeats. RLS scopes rows to the caller.
 * Throws on a read failure, so the page can tell "could not load" from "no earlier run".
 */
export async function findEarlierRun(
  supabase: SB,
  run: {
    url: string;
    created_at: string;
    project_id: string | null;
    persona_ids: string[];
    task_definition: Json | null;
  },
): Promise<EarlierRun | null> {
  const query = supabase
    .from("test_runs")
    .select("id,created_at,persona_ids,task_definition,scan_coverage")
    .eq("status", "completed")
    .eq("url", run.url)
    .lt("created_at", run.created_at);
  const scoped = run.project_id
    ? query.eq("project_id", run.project_id)
    : query.is("project_id", null);
  const { data, error } = await scoped.order("created_at", { ascending: false }).limit(LOOK_BACK);
  if (error) throw new Error(`Could not load the earlier run: ${error.message}`);
  return pickEarlierRun(run, data ?? []);
}
