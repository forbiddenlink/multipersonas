import "server-only";
import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/types";
import { createClient } from "@/lib/supabase/server";
import { isFoundingCheckoutOpen, isPlanCheckoutOpen } from "@/lib/founding-checkout";
import { readProfileWithEffectivePlan } from "@/lib/entitlements";
import { PLANS, trialPeriodDays, type PlanKey } from "@/lib/plans";
import { siteOrigin } from "@/lib/site-url";
import * as Sentry from "@sentry/nextjs";

function checkoutClient(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  return key ? new Stripe(key) : null;
}

/** The founding offer keeps its explicit launch switch; other plans gate on their price id. */
function offerOpen(plan: PlanKey): boolean {
  return plan === "founding" ? isFoundingCheckoutOpen() : isPlanCheckoutOpen(plan);
}

/** Past this many sessions, stop looking and leave the reservation to billing support. */
const MAX_SESSIONS_SEARCHED = 1000;

/**
 * Find the session a reservation created when the create response was lost. Every session
 * carries its reservation id, and creates stop 23 hours after the reservation, so listing
 * that window settles whether one exists. Returns null when none does.
 */
async function findSessionForReservation(
  stripe: Stripe,
  reservation: { id: string; created_at: string },
): Promise<Stripe.Checkout.Session | "too-many" | null> {
  const reservedAt = Math.floor(Date.parse(reservation.created_at) / 1000);
  // Five minutes of slack covers clock differences between Postgres and Stripe.
  const created = { gte: reservedAt - 5 * 60, lte: reservedAt + 24 * 60 * 60 };
  let searched = 0;
  for await (const session of stripe.checkout.sessions.list({ created, limit: 100 })) {
    if (session.metadata?.personaudit_checkout_attempt === reservation.id) return session;
    searched += 1;
    if (searched >= MAX_SESSIONS_SEARCHED) return "too-many";
  }
  return null;
}

/** Retain a reservation until Stripe proves its session can no longer charge. */
async function openReservedCheckout(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  stripe: Stripe,
  userId: string,
  plan: PlanKey,
  params: Stripe.Checkout.SessionCreateParams,
): Promise<Response> {
  // Three passes: link a lost session, retire it if it expired, then open a new one.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const inserted = await admin.from("checkout_attempts").insert({
      user_id: userId,
      id: randomUUID(),
      plan,
      params: JSON.parse(JSON.stringify(params)) as Json,
    }).select("*").single();
    if (inserted.error && inserted.error.code !== "23505") throw inserted.error;
    const stored = inserted.data ? inserted : await admin.from("checkout_attempts")
      .select("*").eq("user_id", userId).single();
    if (stored.error || !stored.data) throw new Error("Checkout reservation unavailable");
    const reservation = stored.data;
    let session: Stripe.Checkout.Session;
    if (reservation.session_id) {
      session = await stripe.checkout.sessions.retrieve(reservation.session_id);
    } else {
      const frozen = reservation.params as unknown as Stripe.Checkout.SessionCreateParams;
      // Stripe may prune idempotency keys after 24 hours. Never retry an unknown
      // outcome past that window or let a late retry extend the session lifetime.
      if (Date.now() - Date.parse(reservation.created_at) >= 23 * 60 * 60 * 1000 ||
          typeof frozen.expires_at !== "number" || frozen.expires_at <= Date.now() / 1000 + 31 * 60) {
        const found = await findSessionForReservation(stripe, reservation);
        if (found === "too-many") {
          Sentry.captureMessage("Checkout reservation needs billing support", { level: "error", tags: { route: "checkout", stage: "stale-reservation" } });
          return Response.json({ error: "This checkout needs billing support before another can be opened." }, { status: 503 });
        }
        // Both writes require session_id to still be null, so a session linked meanwhile
        // by the webhook is kept. A create still in flight cannot reach the buyer either:
        // its own session_id write fails once this row is gone.
        const pending = found
          ? admin.from("checkout_attempts").update({ session_id: found.id })
          : admin.from("checkout_attempts").delete();
        const settled = await pending.eq("id", reservation.id).eq("user_id", userId).is("session_id", null).select("id");
        if (settled.error) throw settled.error;
        continue;
      }
      if (reservation.plan !== plan) {
        return Response.json({ error: "Another checkout is already being prepared for your account. Please retry that checkout." }, { status: 409 });
      }
      const metadata = { ...frozen.metadata, personaudit_checkout_attempt: reservation.id };
      session = await stripe.checkout.sessions.create({ ...frozen, metadata }, {
        idempotencyKey: `checkout-${reservation.id}`,
      });
      if (!session.id) throw new Error("Checkout session unavailable");
      const saved = await admin.from("checkout_attempts").update({ session_id: session.id })
        .eq("id", reservation.id).eq("user_id", userId).select("id").single();
      if (saved.error || !saved.data) throw new Error("Checkout session persistence failed");
    }
    if (session.metadata?.supabase_user_id !== userId ||
        session.metadata.personaudit_checkout_attempt !== reservation.id) {
      throw new Error("Checkout session ownership mismatch");
    }
    let retired = session.status === "expired";
    if (session.status === "complete" && session.subscription) {
      const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      retired = subscription.status === "canceled" || subscription.status === "incomplete_expired";
    }
    if (retired) {
      const removed = await admin.from("checkout_attempts").delete()
        .eq("id", reservation.id).eq("user_id", userId).eq("session_id", session.id).select("id");
      if (removed.error) throw removed.error;
      continue;
    }
    if (session.status === "complete") {
      return Response.json({ error: "Your checkout is already complete. Wait for billing confirmation before trying again." }, { status: 409 });
    }
    if (reservation.plan !== plan) {
      return Response.json({ error: "A checkout for another plan is already open. Finish it or wait for it to expire before changing plans." }, { status: 409 });
    }
    if (session.status !== "open" || !session.url) throw new Error("Checkout session unavailable");
    return Response.json({ url: session.url });
  }
  throw new Error("Checkout reservation changed; retry");
}

/** Subscription states that can no longer bill. Anything else may still charge or recover. */
const TERMINAL_SUBSCRIPTION_STATUSES: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

/**
 * Reads the customer's subscription history once. It answers two questions:
 * - `blocking`: is any subscription still alive in Stripe? The profile plan is derived
 *   from the effective plan, so it reads free after a past_due grace window lapses while
 *   Stripe can keep retrying that invoice. Opening a second subscription then risks a
 *   double charge if the old one recovers. A customer id is only stored once a
 *   subscription event has been processed, so a missing id means nothing to check.
 * - `hadAny`: has this customer ever subscribed? The free trial is for a first
 *   subscription only, so a returning customer gets none.
 * Throws if Stripe cannot be read; the caller fails closed.
 */
async function readSubscriptionHistory(
  stripe: Stripe,
  customerId: string | null | undefined,
): Promise<{ blocking: boolean; hadAny: boolean }> {
  if (!customerId) return { blocking: false, hadAny: false };
  const page = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
  return {
    blocking: page.data.some((subscription) => !TERMINAL_SUBSCRIPTION_STATUSES.has(subscription.status)),
    hadAny: page.data.length > 0,
  };
}

/**
 * Open a Stripe Checkout session for one paid plan. Shared by every /api/checkout/*
 * route so the sign-in gate, the already-paid guard, and the metadata contract cannot
 * drift between tiers.
 */
export async function startPlanCheckout(plan: PlanKey): Promise<Response> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email) {
    return Response.json({ error: "Sign in before starting checkout." }, { status: 401 });
  }

  if (!offerOpen(plan)) {
    return Response.json({ error: "Checkout is not available yet." }, { status: 503 });
  }

  const stripe = checkoutClient();
  const price = process.env[PLANS[plan].priceEnv];
  if (!stripe || !price) {
    return Response.json({ error: "Checkout is not available yet." }, { status: 503 });
  }

  // Effective plan: a lapsed past_due grace window reads as free here too.
  const { data: profile, error: profileError } = await readProfileWithEffectivePlan<{ plan: string; stripe_customer_id: string | null }>(
    supabase,
    user.id,
    "plan,stripe_customer_id",
  );
  if (profileError || !profile || !["free", "pro", "team"].includes(profile.plan)) {
    return Response.json({ error: "Could not verify your current plan. Please try again." }, { status: 503 });
  }
  if (profile.plan !== "free") {
    return Response.json({ error: "Your account already has paid access. Contact billing support from Settings to change it." }, { status: 409 });
  }

  const origin = siteOrigin();
  const metadata = { personaudit_plan: plan, supabase_user_id: user.id };
  let history: Awaited<ReturnType<typeof readSubscriptionHistory>>;
  try {
    history = await readSubscriptionHistory(stripe, profile.stripe_customer_id);
  } catch (error) {
    // Fail closed: a blocked checkout is a retry, a missed past_due subscription is a double charge.
    Sentry.captureException(error, { tags: { route: "checkout", stage: "subscription-guard" } });
    return Response.json({ error: "Could not verify your billing status. Please try again shortly." }, { status: 503 });
  }
  if (history.blocking) {
    return Response.json(
      { error: "Your account already has a subscription in Stripe that needs attention. Use Manage billing in Settings to update your payment method or cancel it." },
      { status: 409 },
    );
  }
  const trialDays = history.hadAny ? 0 : trialPeriodDays();
  const admin = createAdminClient();
  if (!admin) return Response.json({ error: "Checkout is not available yet." }, { status: 503 });
  try {
    return await openReservedCheckout(admin, stripe, user.id, plan, {
      mode: "subscription",
      // The Stripe account is shared, so its own business name is not one buyers know.
      branding_settings: { display_name: "PersonAudit" },
      // Fixed lifetime also bounds recovery after an ambiguous create response.
      expires_at: Math.floor(Date.now() / 1000) + 24 * 60 * 60 - 60,
      ...(profile.stripe_customer_id ? { customer: profile.stripe_customer_id } : { customer_email: user.email }),
      line_items: [{ price, quantity: 1 }],
      metadata,
      subscription_data: {
        metadata,
        ...(trialDays > 0
          ? {
              trial_period_days: trialDays,
              // A card is still collected up front, so a trial that reaches its end
              // converts instead of silently lapsing. This only fires if Stripe ends
              // up without a payment method on the subscription.
              trial_settings: { end_behavior: { missing_payment_method: "cancel" as const } },
            }
          : {}),
      },
      success_url: `${origin}/settings?checkout=success`,
      cancel_url: `${origin}${PLANS[plan].cancelPath}?checkout=cancelled`,
    });
  } catch (error) {
    Sentry.captureException(error, { tags: { route: "checkout", stage: "open-session" } });
    return Response.json({ error: "Could not open checkout. Please try again shortly." }, { status: 503 });
  }

}
