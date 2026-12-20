import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/types";
import { isUuid } from "@/lib/uuid";
import { withCurrentSeverityCap, type GradeReport } from "@engine/grader/score";

export type ClaimedGrade = {
  token: string;
  entry_url: string;
  status: string;
  letter: string | null;
  created_at: string;
};

/**
 * A stored report as it should read today. Reports saved before the severity cap kept the
 * letter the average alone earned; every read path (page, badge, share image, history)
 * goes through here so none of them can show that stale letter.
 */
export function currentGradeReport(report: Json | null): Json | null {
  if (!report || typeof report !== "object" || Array.isArray(report)) return report;
  const stored = report as unknown as GradeReport;
  if (typeof stored.grade !== "string") return report;
  return withCurrentSeverityCap(stored) as unknown as Json;
}

export function gradeLetterFromReport(report: Json | null): string | null {
  const current = currentGradeReport(report);
  if (!current || typeof current !== "object" || Array.isArray(current)) return null;
  const letter = (current as { grade?: unknown }).grade;
  return typeof letter === "string" ? letter : null;
}

export function gradeStatusFromJob({
  scanStatus,
  jobStatus,
}: {
  scanStatus: string;
  jobStatus: string | null;
}): string {
  return jobStatus ?? scanStatus;
}

// Read a grader result by its share token. grader_scans has NO public-read RLS policy
// (migration 016 removed the `using(true)` that let anyone enumerate every scan via the
// anon key), so reads go through the service-role client scoped to the exact token — the
// same capability-URL pattern as the audit_jobs poll. The token is an unguessable UUID;
// possession of it is the authorization. Returns null when the service key is unset.
export function isGradeToken(token: unknown): token is string {
  return isUuid(token);
}

export async function getGraderScan(token: string) {
  // A malformed token can never match a row; Postgres would throw on the uuid cast.
  if (!isGradeToken(token)) return null;
  const admin = createAdminClient();
  if (!admin) return null;
  const { data, error } = await admin
    .from("grader_scans")
    .select("token, entry_url, status, report, pages_visited, error, created_at, job_id")
    .eq("token", token)
    .maybeSingle();
  if (error) throw new Error("Could not load scan result.");
  if (!data) return null;

  let jobStatus: string | null = null;
  let jobError: string | null = null;
  let completedAt: string | null = null;
  if (data.job_id) {
    const { data: job, error: jobReadError } = await admin
      .from("audit_jobs")
      .select("status,error,completed_at")
      .eq("id", data.job_id)
      .maybeSingle();
    if (jobReadError) throw new Error("Could not load scan status.");
    jobStatus = job?.status ?? null;
    jobError = job?.error ?? null;
    completedAt = job?.status === "completed" ? job.completed_at ?? null : null;
  }

  return {
    ...data,
    report: currentGradeReport(data.report),
    status: gradeStatusFromJob({ scanStatus: data.status, jobStatus }),
    error: data.error ?? jobError,
    completedAt,
  };
}

export async function listGraderScansForUser(userId: string): Promise<ClaimedGrade[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  const { data, error } = await admin
    .from("grader_scans")
    .select("token, entry_url, status, report, created_at, audit_jobs(status)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error("Could not load saved grades.");
  return (data ?? []).map((row) => ({
    token: row.token,
    entry_url: row.entry_url,
    status: gradeStatusFromJob({ scanStatus: row.status, jobStatus: row.audit_jobs?.status ?? null }),
    letter: gradeLetterFromReport(row.report),
    created_at: row.created_at,
  }));
}
