# Security review: delta 52782e9..HEAD (2b6dfe2)

Date 2026-11-30. Audit only, no project file edited, no prod access, no secret values read or printed. Lenses applied: sec, ssrf, ai-redteam, multitenancy. SEC-001 (Chromium vs service-role key, issue #181) is accepted; it did not regress (see Confirmed good).

## Verdict
No Critical or High findings. Two Medium (SEC-101 recipient cap bypass, SEC-103 Turnstile fail-open with unverified prod state), four Low. No High, so no self-refutation pass was required; the two Mediums were each re-read against the code (evidence below).

## Findings
- SEC-101 Medium, confidence high. web/src/lib/grade-email.ts: canonicalMailbox strips plus tags only for a fixed domain set, so u+1@corp.com and u+2@corp.com get different recipient keys and escape the 3 per 24h recipient cap. Remaining bound: 5 per 24h per caller and 5 grades per 10 min per IP /64. Fix: domain-level cap plus a global daily ceiling with an alert. Verify: unit test with four plus-variants on an unlisted domain.
- SEC-103 Medium, confidence medium, status unclear. web/src/lib/turnstile.ts:31-33 returns success when TURNSTILE_SECRET_KEY is unset. Memory says prod keys still open; DEPLOYMENT.md:102 is checked. Not verified in prod. Fix: fail closed in production and have check:prod-env flag it.
- SEC-102 Low. Attacker-chosen scanned host appears in the email subject and body (grade-email-template.ts:36-41). Escaped, no injection; phishing text from a trusted sender domain. Fix: generic subject, length and IDN handling.
- SEC-104 Low. redirect-guard.ts hop 2..n double fetch and subresource first-URL check. Closed on the worker by smokescreen (entrypoint.sh:15-39, AUDIT_REQUIRE_EGRESS_PROXY=1). Residual on CLI without a proxy.
- SEC-105 Low. /ingest proxy: fixed upstream hosts, header allowlist, redirect manual, set-cookie stripped. No SSRF. Unauthenticated event injection only.
- SEC-106 Low. getClientIP returns "unknown" shared bucket when no header; unreachable on Vercel (x-real-ip set).

## Confirmed good (evidence, rung 3 unless noted)
- Stripe webhook: raw-body constructEvent (web/src/app/api/stripe/webhook/route.ts:147-158), state resynced from Stripe, 500 on persistence failure so Stripe retries, Sentry tags without the event body.
- Cron and notify routes: CRON_SECRET bearer compared via timingSafeEqual on sha256 digests, fail closed when unset (api/grade/notify, schedules/notify, schedules/run-due, health detail).
- Token routes (grade/[token], badge): capability-token model, 404 on miss, 503 on read error, badge shows only grade and score from worker-written report; SVG text is not user-controlled.
- Migrations 20261012120000 through 20261021200000 (11): every new SECURITY DEFINER function pins search_path = public, revokes from public, anon and authenticated, grants service_role only. get_shared_report* is intentionally anon-callable (unchanged design). grade_email_requests has RLS on, no policy, privileges revoked. New profiles columns are service-role-write only.
- Admin: isAdminUser requires email_confirmed_at.
- Prompt injection: engine fences page text with neutralizeFenceTags (src/agent/engine.ts:879), fences error text (engine.ts:1097) and generator signals (generator.ts:182). Navigation is scope-locked, destructive actions blocked (MP_BLOCK_DESTRUCTIVE_ACTIONS=1).
- Persona output rendering: web/src/lib/grade-persona.ts re-parses worker jsonb (outcome enum, 240-char quotes, screenshot path regex ^grade/<uuid>/stuck.png), rendered as React text, no dangerouslySetInnerHTML in grade-persona-block.tsx. Worker also drops verdict words (worker/src/grade-persona.ts:75).
- Worker isolation (SEC-001 held): entrypoint splits nobody, mpworker, pwuser, drops caps, no_new_privs, requires root start; scan child env is an allowlist (worker/src/job-process.ts scanChildEnv); readScanArtifact refuses paths outside the job dir, symlinks and FIFOs (worker/src/scan-artifact.ts:23-44); grade-notify sends only the token, never an address.
- Multitenancy: grade_email_requests and share tokens are service-role only; no new anon-readable table.

## Not covered
- Prod config and env state (Turnstile, STRIPE_*, GRADE_NOTIFY_URL): no prod access.
- web/src/app/api/audit and schedules route bodies read only as diffs (4 and 36 changed lines), not fully re-derived.
- web/src/lib entitlements, checkout, plans, spend, limits beyond the changed hunks; src/mcp-app/** not read.
- worker/src/polling.ts and index.ts reaper logic read as diff headings only.
- No dynamic testing (no rebinding fixture run, no email send, no tests executed). Dependency CVEs and pnpm.overrides not re-audited.
- Storage bucket policy for journeys (signed URLs, 30 min TTL) not read from migrations.
