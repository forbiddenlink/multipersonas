# Web audit (correctness, payments, timekeeping, recovery, observability)

Scope: git diff 52782e9..HEAD (2b6dfe2), web/src non-test plus the three named migrations. Audit only; no project files edited.

## Checks (run in /Volumes/LizsDisk/multipersonas/web)
- pnpm lint: no output after eslint start (clean) - COMPUTED
- pnpm exec tsc --noEmit: no output (clean) - COMPUTED
- pnpm test: 175 files, 1293 tests passed - COMPUTED

## Verified clean (OBSERVED)
- TS planAfterGrace (plans.ts:82-103) matches SQL effective_plan in 20261021190000 for anchors, fallback, legacy branch, tier cap and the <= / < boundary. PROJECT_LIMITS (1/5/null) matches enforce_project_cap.
- Trial cap in spend.ts/limits.ts matches the SQL trial_ends_at > now() cap.
- Grade email claim/lease/refund SQL agrees with the TS flow; Resend idempotency key stable across retries (lowercased token).
- No client component imports a server-only module (only grade-email.ts, which is pure). No new em dashes in user-facing copy (only in code comments). Behind-login copy consistently says CLI/local; no persona-beats-crawler claim found.
- Webhook is idempotent by design (re-reads Stripe state); proxy matcher excludes /api/stripe/webhook.

## Findings

### WEB-01 [Medium, confidence Medium] timekeeping
Location: web/supabase/migrations/20261020190000_profiles_access_grace_ends_at.sql:178-180

Problem: enqueue_due_project_scan_schedules sets next_run_at = now() + 7 days (or 1 month) where now() is the moment the 05:00 UTC cron processed it. Next week the cron fires at about 05:00:00 while next_run_at is 05:00:0x plus processing time, so the schedule is not yet due (s.next_run_at <= now()).

Impact: Weekly scans slip to the following day's cron every cycle (8-day cadence, and it compounds for monthly). Users who pick 'weekly' get fewer runs than sold, and result emails shift too.

Fix: Advance from the scheduled time, not the run time: next_run_at = greatest(next_run_at, now() - interval '1 day') + interval '7 days', or subtract a slack (for example now() + interval '7 days' - interval '1 hour').

Verification: SQL test: schedule due at T, run RPC at T+3s, assert next_run_at <= T+7d so a run at T+7d is due. Observe: two consecutive weekly runs are 7 days apart.

### WEB-02 [Medium, confidence Medium] payments
Location: web/src/lib/checkout.ts:46-55; web/src/lib/checkout.ts:30-39

Problem: checkout_attempts holds one row per user (user_id is the primary key) and nothing deletes it. If a create call fails ambiguously and leaves session_id null (checkout.ts:57-63 throws), a retry after 23 hours hits the age guard at 52-55 and returns 503 'needs billing support' on every later attempt. No cleanup job or migration deletes such rows (grep of src and supabase finds only checkout.ts, webhook and the table migration).

Impact: A buyer whose first checkout attempt hit a transient Stripe or network error, and who comes back the next day, can never open checkout again without manual DB surgery. Lost revenue, triggerable by ordinary use.

Fix: When the row is older than the idempotency window and has no session_id, verify no Stripe session exists for the attempt id (sessions.list by metadata is not supported; use the stored expires_at) and delete the row, then continue. Or add a scheduled prune of rows with session_id null older than 25h.

Verification: Unit test: reservation aged 24h with session_id null, assert a fresh reservation is created instead of 503.

### WEB-03 [Medium, confidence High] observability
Location: web/src/lib/checkout.ts:176-178; web/src/lib/checkout.ts:23-91

Problem: startPlanCheckout wraps openReservedCheckout in catch {} that returns 503 without Sentry.captureException or any log. All thrown causes (DB insert error, ownership mismatch, Stripe errors, persistence failure) are invisible.

Impact: The payment entry point can fail for every buyer with no alert. Ownership-mismatch and persistence failures indicate data problems that would go unnoticed.

Fix: catch (error) { Sentry.captureException(error, { tags: { route: 'checkout', plan } }); ... } Do not attach params (buyer email).

Verification: Test with a mocked throwing Stripe client and assert Sentry.captureException called once.

### WEB-04 [Medium, confidence High] observability
Location: web/src/app/api/stripe/webhook/route.ts:151

Problem: When STRIPE_WEBHOOK_SECRET or STRIPE_SECRET_KEY is missing, or the signature header is absent, the handler returns 400 'Webhook unavailable' with no Sentry event or log. Lines 155-158 also swallow signature failures silently.

Impact: A misconfigured deploy (secret not set or rotated) makes every Stripe event fail with 400; Stripe eventually disables the endpoint and paid users are never granted or revoked, with no alert from this app.

Fix: Split the check: missing server config returns 500 and Sentry.captureMessage (level fatal) once per cold start; keep 400 for a genuinely bad signature, with a rate-limited breadcrumb.

Verification: Test: unset STRIPE_WEBHOOK_SECRET, post an event, assert 500 and a Sentry call.

### WEB-05 [Low, confidence Medium] entitlements
Location: web/src/lib/entitlements.ts:57-60,73,112

Problem: readStoredPlan discards the error from readProfileWithEffectivePlan and returns 'free'. Fail-closed is intended, but no Sentry or log records the failure.

Impact: A DB blip makes paying users get 402 'Task-success personas are a Pro feature' (audit/route.ts:78-88) and drops report branding with no signal. Support sees 'I paid and it says upgrade'.

Fix: Capture non-no-row errors with Sentry.captureException (tag: entitlement-read) before returning free; consider a short 503 for the audit route instead of a 402 upsell when the read failed.

Verification: Test: mock a profiles read error; assert Sentry call and, for /api/audit, a 503 rather than 402.

### WEB-06 [Low, confidence High] observability
Location: web/src/lib/spend.ts:27,65,92,102

Problem: The money guard reports failures only through console.error: trial lookup failure, reserve RPC failure (every audit is refused), and release failures. None reach Sentry.

Impact: If reserve_model_calls_scoped breaks (migration drift, permissions), all hosted audits return 'Daily audit capacity reached' (audit/route.ts:192-197) while monitoring shows nothing. Failed releases leak caps until UTC midnight silently.

Fix: Add Sentry.captureException/captureMessage with tags {route:'spend', stage} at each of these sites. Keep the fail-closed behaviour.

Verification: Unit test with an erroring rpc stub asserts Sentry called and reserveSpend still returns false.

### WEB-07 [Low, confidence High] error-recovery
Location: web/src/app/api/audit/route.ts:204-214

Problem: createProject failures other than ProjectLimitError are swallowed: createdProjectId = null, then a generic 500 is returned, with no Sentry capture (unlike the enqueue failure at 239).

Impact: Project creation outages or RLS regressions in the dashboard run form are invisible; user sees 'Could not create the project'. The spend reservation is released correctly.

Fix: Sentry.captureException(error, { tags: { route: 'audit', stage: 'create-project' } }) in the catch before the generic response.

Verification: Test: createProject rejects with a generic Error; assert Sentry call and spend release.

### WEB-08 [Low, confidence High] error-recovery
Location: web/src/lib/grade-persona-load.ts:27,39; web/src/app/api/grade/[token]/route.ts:10-12; web/src/app/api/grade/[token]/badge/route.ts:20-22; web/src/app/api/waitlist/route.ts:86; web/src/app/api/grade/email/route.ts:94

Problem: Several handlers log with console.error or swallow entirely and never call Sentry: getGradePersona ignores a read error (27) and has a bare catch (39); grade poll and badge read failures use console.error; waitlist insert failure uses console.error; /api/grade/email swallows sendGradeEmail rejections with .catch(() => {}) (claim() rethrows RPC errors at grade-email-notify.ts:79 outside the try).

Impact: Persona block silently disappears from grades, poll 503s, waitlist insert failures and inline grade-email errors go unseen. The email case is partly covered later by the sweep, but the cause is never reported.

Fix: Replace with Sentry.captureException tagged by route/stage. In sendGradeEmail move claim() into the try, or capture in the route catch.

Verification: Mock each dependency to throw and assert a Sentry call per site.

### WEB-09 [Low, confidence Medium] email
Location: web/src/lib/scan-notify.ts:88-95 and :146-165; web/vercel.json:5-9

Problem: A completed job whose run summary cannot be built (getRunSummary returns null, for example the run falls outside listAudits limit 50 or the comparison is null) is released and skipped on every daily run, forever. listCandidates orders by last_run_at ascending and caps at 200, so permanently unsendable candidates sit at the front. Separately notify runs 07:30 UTC, 2.5 h after run-due, so scans still running are skipped to the next day.

Impact: Some owners never get result emails; at scale poison candidates starve newer ones. Emails for slow scans arrive about 24 h late.

Fix: Mark a candidate as notified (or failed with reason) after N skip cycles, or order by a column that advances on skip. Consider running notify hourly.

Verification: Test: candidate with null summary stays in the first 200 over repeated runs; assert it is eventually dropped.

### WEB-10 [Low, confidence Low] payments
Location: web/src/lib/checkout.ts:144-145

Problem: The already-paid guard uses the effective plan. After a past_due grace window lapses the profile reads 'free', so a buyer can start a new subscription while the old past_due subscription still exists in Stripe (Stripe may keep retrying it).

Impact: Possible double subscription and double charge if the old one later recovers. webhook sync then picks the strongest plan, but billing stays doubled until support cancels one.

Fix: Before opening checkout, list the customer's subscriptions and, if any are past_due, route the user to the billing portal instead.

Verification: Test: free effective plan with a past_due Stripe subscription returns 409 with a portal hint.

### WEB-11 [Low, confidence Low] data-integrity
Location: web/src/app/api/stripe/webhook/route.ts:98-144

Problem: syncPaidPlan does read-modify-write of access_grace_anchors without a lock. Two events for one customer processed concurrently (checkout.session.completed and customer.subscription.updated) read the same stored anchors and the last write wins.

Impact: Because rawEnd is derived deterministically from Stripe period start, the outcome usually converges. A race across a billing period advance could extend a grace window by up to one period. Low likelihood.

Fix: Take a per-user advisory lock via an RPC, or make the update conditional on the previously read anchors (compare-and-set) and retry.

Verification: Concurrency test with two interleaved syncPaidPlan calls.

### WEB-12 [Low, confidence Low] sql-ts-drift
Location: web/supabase/migrations/20261021190000_effective_plan_validate_anchor_ends_at.sql:25,36,40-42

Problem: effective_plan uses pg_input_is_valid, which exists only in Postgres 16+. On an older Postgres the function fails to create or evaluate, and effective_plan is called by the project cap trigger, schedules and share links. TS (plans.ts:69) uses Date.parse, so the validity test is not identical for odd date strings.

Impact: Only a risk if a project runs below PG16 (UNKNOWN; Supabase projects are on 15 or 17). Would break project creation and shared reports.

Fix: Confirm the production Postgres major version; otherwise replace with a regex-guarded cast in a begin/exception wrapper.

Verification: select version(); then select effective_plan(p) from profiles limit 1.

### WEB-13 [Low, confidence Medium] privacy
Location: web/src/app/api/grade/route.ts:114-119

Problem: The grade.job_queued audit event stores the grade token in metadata. The token is the sole capability for the result page and the email-capture API.

Impact: Anyone with read access to audit_events (admins, log export) can open any anonymous grade and attach an email request to it. Limited blast radius.

Fix: Store only the job id, which is already in resourceId.

Verification: Check audit event rows after a grade for the absence of the token.
