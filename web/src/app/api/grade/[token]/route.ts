import { NextResponse } from "next/server";
import { getGraderScan } from "@/lib/grade";
import * as Sentry from "@sentry/nextjs";

// Poll a grade by token. The client form calls this until status is completed/failed.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let scan: Awaited<ReturnType<typeof getGraderScan>>;
  try {
    scan = await getGraderScan(token);
  } catch (error) {
    console.error("grade poll read failed", error);
    Sentry.captureException(error, { tags: { route: "grade-poll", stage: "read" } });
    return NextResponse.json(
      { error: "Could not load scan result. Try again shortly." },
      { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "5" } },
    );
  }
  if (!scan) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({
    status: scan.status,
    report: scan.report,
    entryUrl: scan.entry_url,
    pagesVisited: scan.pages_visited,
    error: scan.error,
  });
}
