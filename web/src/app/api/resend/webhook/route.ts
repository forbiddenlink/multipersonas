import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { addressesToStop, verifyResendEvent } from "@/lib/resend-webhook";
import { stopScanEmails } from "@/lib/stop-scan-emails";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/** Resend delivery events: turns off scan emails after a permanent bounce or spam complaint. */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  const sender = process.env.SCAN_EMAIL_FROM?.trim();
  const admin = createAdminClient();
  if (!secret || !sender || !admin) {
    Sentry.captureMessage("Resend webhook is not configured", { level: "error", tags: { route: "resend-webhook" } });
    return NextResponse.json({ error: "Not configured" }, { status: 500 });
  }

  const event = verifyResendEvent(await request.text(), request.headers, secret);
  if (!event) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  const emails = addressesToStop(event, sender);
  if (emails.length > 0) {
    try {
      await stopScanEmails(admin, emails);
    } catch (error) {
      Sentry.captureException(error, { tags: { route: "resend-webhook" } });
      return NextResponse.json({ error: "Could not record the event" }, { status: 500 });
    }
  }
  return NextResponse.json({ received: true });
}
