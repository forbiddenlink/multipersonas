import { bearerMatches } from "@/lib/cron-auth";

// Never cached: a key that expired since the last hit has to show up on this one.
export const dynamic = "force-dynamic";

const TIMEOUT_MS = 5000;
const BILLING = /insufficient_quota|billing|credit|spend_limit|spend limit|usage limit|quota/i;

type Status = "pass" | "warn" | "fail";
type Reason = "ok" | "auth" | "billing" | "rate_limit" | "network" | "unexpected";
interface Check {
  status: Status;
  reason: Reason;
  http?: number;
}
type Classify = (http: number, body: string) => Check;

const classify: Classify = (http, body) => {
  if (http >= 200 && http < 300) return { status: "pass", reason: "ok", http };
  // 403 included: a restricted Stripe key without the permission cannot run checkout.
  if (http === 401 || http === 403) return { status: "fail", reason: "auth", http };
  if (http === 402) return { status: "fail", reason: "billing", http };
  if (http === 429) {
    return BILLING.test(body)
      ? { status: "fail", reason: "billing", http }
      : { status: "warn", reason: "rate_limit", http };
  }
  if (http >= 500) return { status: "warn", reason: "network", http };
  return { status: "warn", reason: "unexpected", http };
};

// The probe posts an empty email, so nothing is sent: a working key gets as far as field
// validation (422). A send-only key is refused by Resend's read endpoints, hence the POST.
const classifyResend: Classify = (http, body) => {
  if (http === 422) return { status: "pass", reason: "ok", http };
  if (http === 400 && /api key/i.test(body)) return { status: "fail", reason: "auth", http };
  return classify(http, body);
};

// siteverify answers 200 for a bad secret too; only the error code tells them apart. The
// probe's token is deliberately invalid, so that error alone means the secret was accepted.
const classifyTurnstile: Classify = (http, body) => {
  if (http !== 200) return classify(http, body);
  if (body.includes("invalid-input-secret")) return { status: "fail", reason: "auth", http };
  if (body.includes("invalid-input-response")) return { status: "pass", reason: "ok", http };
  return { status: "warn", reason: "unexpected", http };
};

/** The response body is only matched against, never returned: it can echo key fragments. */
async function probe(url: string, init: RequestInit, read: Classify = classify): Promise<Check> {
  try {
    const response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    return read(response.status, (await response.text()).slice(0, 2000));
  } catch {
    return { status: "warn", reason: "network" };
  }
}

function probes(): Record<string, Promise<Check>> {
  const env = process.env;
  const out: Record<string, Promise<Check>> = {};
  if (env.STRIPE_SECRET_KEY) {
    // A call checkout itself makes. The restricted key has no balance or account access.
    out.stripe = probe("https://api.stripe.com/v1/checkout/sessions?limit=1", {
      headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
    });
  }
  const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  if (supabaseKey && supabaseUrl?.startsWith("https://")) {
    // Admin endpoint, so an anon key cannot look healthy. sb_secret_ keys are not JWTs and
    // go in the apikey header only.
    const headers: Record<string, string> = supabaseKey.startsWith("sb_")
      ? { apikey: supabaseKey }
      : { apikey: supabaseKey, authorization: `Bearer ${supabaseKey}` };
    out.supabase = probe(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/admin/users?per_page=1`, { headers });
  }
  const resendKey = env.RESEND_API_KEY?.trim();
  if (resendKey) {
    out.resend = probe(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: { authorization: `Bearer ${resendKey}`, "content-type": "application/json" },
        body: "{}",
      },
      classifyResend,
    );
  }
  if (env.TURNSTILE_SECRET_KEY) {
    out.turnstile = probe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: "key-health-probe" }),
      },
      classifyTurnstile,
    );
  }
  return out;
}

/**
 * Whether this deployment's provider keys still work, so an expired or revoked key is found
 * by the daily key-health job instead of by a customer. Requires the HEALTH_KEYS_TOKEN
 * bearer; anyone else, or a deployment without the token, gets a 404.
 */
export async function GET(request: Request) {
  const token = process.env.HEALTH_KEYS_TOKEN;
  if (!token || !bearerMatches(request.headers.get("authorization") ?? "", token)) {
    return new Response("Not Found", { status: 404 });
  }

  const pending = Object.entries(probes());
  const checks = Object.fromEntries(await Promise.all(pending.map(async ([name, check]) => [name, await check] as const)));
  const all = Object.values(checks).map((check) => check.status);
  const status: Status = all.includes("fail") ? "fail" : all.includes("warn") ? "warn" : "pass";
  return Response.json(
    { status, checkedAt: new Date().toISOString(), checks },
    { headers: { "cache-control": "no-store" } },
  );
}
