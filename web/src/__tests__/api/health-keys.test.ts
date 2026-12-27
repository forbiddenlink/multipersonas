// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/health/keys/route";

vi.mock("server-only", () => ({}));

const TOKEN = "t".repeat(64);
type Reply = { status: number; body?: string } | "throw";
let replies: Record<string, Reply>;
const providerFetch = vi.fn<typeof fetch>();

function request(authorization = `Bearer ${TOKEN}`): Request {
  return new Request("http://localhost/api/health/keys", { headers: { authorization } });
}

async function checks(overrides: Record<string, Reply> = {}) {
  Object.assign(replies, overrides);
  return (await (await GET(request())).json()).checks;
}

beforeEach(() => {
  vi.stubEnv("HEALTH_KEYS_TOKEN", TOKEN);
  vi.stubEnv("STRIPE_SECRET_KEY", "rk_live_synthetic");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-key");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example.test");
  vi.stubEnv("RESEND_API_KEY", "re_synthetic");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "synthetic-turnstile-secret");
  replies = {
    "api.stripe.com": { status: 200 },
    "project.example.test": { status: 200 },
    "api.resend.com": { status: 422, body: '{"name":"missing_required_field"}' },
    "challenges.cloudflare.com": { status: 200, body: '{"success":false,"error-codes":["invalid-input-response"]}' },
  };
  providerFetch.mockReset();
  providerFetch.mockImplementation(async (input) => {
    const reply = replies[new URL(String(input)).host];
    if (!reply || reply === "throw") throw new Error("network down");
    return new Response(reply.body ?? "{}", { status: reply.status });
  });
  vi.stubGlobal("fetch", providerFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /api/health/keys", () => {
  it("returns 404 and probes nothing without the right bearer or a configured token", async () => {
    for (const authorization of ["", "Bearer wrong", TOKEN]) {
      expect((await GET(request(authorization))).status).toBe(404);
    }
    vi.stubEnv("HEALTH_KEYS_TOKEN", "");
    expect((await GET(request("Bearer "))).status).toBe(404);
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("passes every working key and probes Stripe with a checkout call", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      status: "pass",
      checks: {
        stripe: { status: "pass" },
        supabase: { status: "pass" },
        resend: { status: "pass" },
        turnstile: { status: "pass" },
      },
    });
    expect(providerFetch.mock.calls.map(([url]) => String(url))).toContain(
      "https://api.stripe.com/v1/checkout/sessions?limit=1",
    );
  });

  it.each([401, 403])("fails a Stripe key answered with %i", async (status) => {
    const response = await GET(request());
    expect((await response.json()).status).toBe("pass");
    expect((await checks({ "api.stripe.com": { status } })).stripe).toEqual({
      status: "fail",
      reason: "auth",
      http: status,
    });
  });

  it("fails rejected Supabase, Resend and Turnstile keys", async () => {
    const result = await checks({
      "project.example.test": { status: 401 },
      "api.resend.com": { status: 400, body: '{"message":"API key is invalid"}' },
      "challenges.cloudflare.com": { status: 200, body: '{"error-codes":["invalid-input-secret"]}' },
    });
    for (const name of ["supabase", "resend", "turnstile"]) {
      expect(result[name]).toMatchObject({ status: "fail", reason: "auth" });
    }
  });

  it("warns, not fails, on outages and rate limits, and fails an exhausted quota", async () => {
    const result = await checks({
      "api.stripe.com": "throw",
      "project.example.test": { status: 503 },
      "api.resend.com": { status: 429, body: '{"name":"daily_quota_exceeded"}' },
      "challenges.cloudflare.com": { status: 429 },
    });
    expect(result.stripe).toEqual({ status: "warn", reason: "network" });
    expect(result.supabase).toMatchObject({ status: "warn", reason: "network" });
    expect(result.resend).toMatchObject({ status: "fail", reason: "billing" });
    expect(result.turnstile).toMatchObject({ status: "warn", reason: "rate_limit" });
  });

  it("never returns provider text or key fragments", async () => {
    replies["api.stripe.com"] = { status: 401, body: '{"error":{"message":"Expired API Key: rk_live_synth"}}' };
    const text = await (await GET(request())).text();
    expect(text).not.toContain("rk_live");
    expect(text).not.toContain("Expired");
  });

  it("probes again on every request and skips providers with no key", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    expect(Object.keys(await checks())).toEqual(["stripe"]);
    await checks();
    expect(providerFetch).toHaveBeenCalledTimes(2);
  });
});
