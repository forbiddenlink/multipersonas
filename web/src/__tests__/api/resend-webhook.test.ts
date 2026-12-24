import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createAdminClient, update, eq, range, getUserById } = vi.hoisted(() => ({
  createAdminClient: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
  range: vi.fn(),
  getUserById: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

import { POST } from "@/app/api/resend/webhook/route";

const SECRET = `whsec_${Buffer.from("test-signing-key").toString("base64")}`;
const OWN = "Personaudit <scans@elizabethannstein.com>";

function signed(payload: unknown, opts: { age?: number; tamper?: boolean } = {}): Request {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000) - (opts.age ?? 0));
  const signature = createHmac("sha256", Buffer.from("test-signing-key"))
    .update(`msg_1.${timestamp}.${body}`)
    .digest("base64");
  return new Request("https://personaudit.com/api/resend/webhook", {
    method: "POST",
    headers: {
      "svix-id": "msg_1",
      "svix-timestamp": timestamp,
      "svix-signature": `v1,AAAA v1,${signature}`,
    },
    body: opts.tamper ? `${body} ` : body,
  });
}

const event = (type: string, over: Record<string, unknown> = {}) => ({
  type,
  data: { email_id: "e1", from: OWN, to: ["Rider@Example.com"], ...over },
});

const EMAILS: Record<string, string> = { "owner-1": "rider@example.com", "owner-2": "else@example.com" };

beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_WEBHOOK_SECRET = SECRET;
  process.env.SCAN_EMAIL_FROM = OWN;
  range.mockResolvedValue({ data: [{ user_id: "owner-1" }, { user_id: "owner-1" }, { user_id: "owner-2" }], error: null });
  eq.mockResolvedValue({ error: null });
  update.mockReturnValue({ eq });
  getUserById.mockImplementation(async (id: string) => ({ data: { user: { email: EMAILS[id] } }, error: null }));
  createAdminClient.mockReturnValue({
    from: () => ({ select: () => ({ eq: () => ({ order: () => ({ range }) }) }), update }),
    auth: { admin: { getUserById } },
  });
});

describe("POST /api/resend/webhook", () => {
  it.each([
    ["a permanent bounce", event("email.bounced", { bounce: { type: "Permanent" } })],
    ["a bounce with no type", event("email.bounced")],
    ["a spam complaint", event("email.complained")],
  ])("stops email after %s", async (_name, payload) => {
    expect((await POST(signed(payload))).status).toBe(200);
    expect(update).toHaveBeenCalledExactlyOnceWith({ notify_email: false });
    expect(eq).toHaveBeenCalledWith("user_id", "owner-1");
  });

  it.each([
    ["a temporary bounce", event("email.bounced", { bounce: { type: "Transient" } })],
    ["a delivery", event("email.delivered")],
    [
      "another app on the same domain",
      event("email.bounced", { from: "Other <other@elizabethannstein.com>" }),
    ],
  ])("ignores %s", async (_name, payload) => {
    expect((await POST(signed(payload))).status).toBe(200);
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects a changed body, an old timestamp and a missing signature", async () => {
    const bounce = event("email.bounced");
    expect((await POST(signed(bounce, { tamper: true }))).status).toBe(401);
    expect((await POST(signed(bounce, { age: 600 }))).status).toBe(401);
    expect((await POST(new Request("http://localhost", { method: "POST", body: "{}" }))).status).toBe(401);
    expect(update).not.toHaveBeenCalled();
  });

  it("fails so Resend retries when the secret is missing", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    expect((await POST(signed(event("email.bounced")))).status).toBe(500);
  });

  it("skips an owner whose account was deleted", async () => {
    getUserById.mockImplementation(async (id: string) =>
      id === "owner-2"
        ? { data: { user: null }, error: { status: 404, message: "User not found" } }
        : { data: { user: { email: EMAILS[id] } }, error: null });
    expect((await POST(signed(event("email.bounced")))).status).toBe(200);
    expect(update).toHaveBeenCalledOnce();
  });

  it("returns 500 when the switch cannot be saved", async () => {
    eq.mockResolvedValue({ error: { message: "down" } });
    expect((await POST(signed(event("email.bounced")))).status).toBe(500);
  });
});
