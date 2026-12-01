import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json, TablesInsert, TablesUpdate } from "@/lib/supabase/types";
import { removeProjectReplayFiles } from "@/lib/replay-files";
import { toProjectLimitError } from "@/lib/project-limit";

type SB = SupabaseClient<Database>;

export interface ProjectListItem {
  id: string;
  name: string;
  url: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  /** Listed so the dashboard run form can say which goal a run will test. */
  task_definition: Json | null;
}

export interface Project extends ProjectListItem {
  user_id: string;
}

const LIST_COLUMNS = "id,name,url,description,created_at,updated_at,task_definition";
const DETAIL_COLUMNS = `${LIST_COLUMNS},user_id`;

/**
 * List the caller's projects, newest first. RLS scopes rows to the caller, so no
 * explicit `user_id` filter is needed here (mirrors lib/audits.ts).
 */
export async function listProjects(supabase: SB): Promise<ProjectListItem[]> {
  const { data, error } = await supabase
    .from("projects")
    .select(LIST_COLUMNS)
    .order("created_at", { ascending: false });
  // Throw so a DB/RLS failure is not rendered as an empty project list.
  if (error) throw new Error(`Could not load projects: ${error.message}`);
  return data ?? [];
}

/** PostgREST code for `.single()` matching zero rows. */
const NO_ROWS_CODE = "PGRST116";
/** Postgres code for an invalid input syntax, e.g. a non-uuid string cast to uuid. */
const INVALID_TEXT_CODE = "22P02";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Fetch a single project by id. Returns null if missing or not owned (RLS).
 * Throws on any other read failure so it is distinguishable from "not found".
 */
export async function getProject(supabase: SB, id: string): Promise<Project | null> {
  // A malformed id can never match a row; Postgres would throw on the uuid cast and
  // surface as the generic error boundary instead of a 404.
  if (!UUID_RE.test(id)) return null;
  const { data, error } = await supabase
    .from("projects")
    .select(DETAIL_COLUMNS)
    .eq("id", id)
    .single();
  if (error && error.code !== NO_ROWS_CODE && error.code !== INVALID_TEXT_CODE) {
    throw new Error(`Could not load project: ${error.message}`);
  }
  return data ?? null;
}

export interface CreateProjectInput {
  name: string;
  url: string;
  description?: string | null;
}

/**
 * Create a project owned by `userId`. Caller must supply the authenticated user's id.
 * Throws ProjectLimitError when the database refuses the insert at the plan cap.
 */
export async function createProject(
  supabase: SB,
  userId: string,
  input: CreateProjectInput,
): Promise<Project | null> {
  const row: TablesInsert<"projects"> = {
    user_id: userId,
    name: input.name,
    url: input.url,
    description: input.description ?? null,
  };
  const { data, error } = await supabase
    .from("projects")
    .insert(row)
    .select(DETAIL_COLUMNS)
    .single();
  if (error) throw toProjectLimitError(error) ?? new Error(error.message);
  return data ?? null;
}

export interface UpdateProjectInput {
  task_definition?: Json | null;
  name?: string;
  url?: string;
  description?: string | null;
}

/** Update a project. RLS restricts this to rows owned by the caller. */
export async function updateProject(
  supabase: SB,
  id: string,
  input: UpdateProjectInput,
): Promise<Project | null> {
  const patch: TablesUpdate<"projects"> = { ...input };
  const { data, error } = await supabase
    .from("projects")
    .update(patch)
    .eq("id", id)
    .select(DETAIL_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return data ?? null;
}

/**
 * Delete a project. RLS restricts this to rows owned by the caller. Replay
 * screenshots are removed first, while the runs they belong to still exist.
 * The `test_runs.project_id -> on delete cascade` FK then deletes every saved
 * run and its findings. The project row is kept when screenshot removal fails.
 */
export async function deleteProject(supabase: SB, id: string): Promise<void> {
  await removeProjectReplayFiles(supabase, id);
  const { error } = await supabase.from("projects").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
