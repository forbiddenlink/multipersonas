# Personaudit full-app review

19 December 2026 · Audit and verification · Local branch `docs/env-example-missing-vars` at `dc3a086` · Main reference `fbb8c720`

## Decision

Keep the grade-first homepage and the evidence-report design. Strengthen the path from a public grade to a specific fix, a retest, and a saved project. The first release should make scan scope, AI visitor availability, and plan boundaries clear. The next release should make the signed-in workflow and provider recovery demonstrable.

I inventoried the CLI and engine, web app, worker, database migrations, deployments, examples, experiments, and supplemental video package. The web inventory contains 35 page entries and 20 route-handler entries. The coverage table identifies where evidence came from. This review adds one audit document to the repo. It leaves implementation decisions for the repair pass.

## What the live app did

I opened every marketing URL listed in the sitemap and the public auth screens, and inspected the homepage, grader, pricing, sample report, and real report visually in desktop Chrome. The site returned `{"status":"ok"}` from public health. The signed-out dashboard sent me to sign-in with the dashboard preserved as its return destination. Password visibility toggled. Changing the sample replay task changed its outcome, and the agency FAQ expanded.

I submitted one anonymous grade of **personaudit.com itself**, with the email field blank. The ordinary verification completed after I focused and typed in the URL field. The grade went from queued to running to complete. The result was **A / 100**, with zero automated findings on 10 evaluated public pages, **119 elements flagged for manual review**, and **12 discovered URLs unevaluated**. The AI visitor then finished separately and showed a screenshot of where it stopped on `/pricing` after nine steps. The grade stayed A. The badge's Markdown copy button confirmed success. The result credential is omitted from this record.

## Prioritized findings

| Priority | Finding | Change and acceptance check |
| --- | --- | --- |
| High | **Report scope looks more complete than it is.** The top of the real A report said “Pages reached 10 of 10” while a section below said 12 discovered URLs were unevaluated. The denominator is the configured cap. The engine combines unscanned and over-budget URLs for this summary. | Put “10 public pages evaluated · 12 discovered URLs unevaluated” beside the score. Label “10-page limit” separately. Preserve distinct reasons where available and keep older reports readable when coverage is unknown. Verify that a report with a full page budget and skipped URLs cannot look like full-site coverage at a glance. |
| High | **Home, pricing, and availability disagree on the free AI visitor.** Home says every free grade sends one. The Free plan and table say hosted persona runs are excluded. A live free grade did get a built-in visitor. The worker can skip that walk at its daily cap or when disabled. The focused grade page explains automated scoring while omitting the optional visitor altogether. | Use the same capability wording on home, grade, pricing and result pages. Say that a free grade can include one built-in AI visitor when available. Reserve goal selection and multi-persona runs for the paid workspace where supported. Cover the available, capped, disabled and failed outcomes in tests. |
| High | **The primary hosted journey has no continuous full-flow test.** The production smoke script checks health and several pages. The public browser suite checks presentation, axe, reflow and demo interactions. The gated suite uses seeded data for important workflows. None of those suites submits an anonymous grade through the deployed queue and worker, waits for output, and tests the transition to a project. | Add a staging browser canary with an owned fixture, supported Turnstile test configuration, a real worker and temporary account. Verify submit → queue → report → save/project → retest, plus the state where the optional AI visitor is unavailable. Assert accessible statuses, cleanup and a short diagnosis for any failing edge. |
| Medium | **The report identifies manual work without helping the reader start it.** The live grade surfaced 119 flags and links to a guide. The grader preserves the incomplete-node count for each page, while the score layer aggregates it. Individual manual checks do not appear as a working queue. | Put “Review flagged elements” beside the count. Start with a grouped checklist by check and page, with an example element, what to verify, and a link to the affected page. Keep axe-incomplete flags and human test results separate from violations and scoring. |
| Medium | **The free visitor story omits its task.** The live result showed a fictional biography, “got stuck after 9 steps,” and a screenshot of pricing. It did not say what the visitor tried to achieve. The worker uses a built-in scenario with generic goals. A single stop is a hypothesis about the flow. | Render the actual task or goals and the evidence before the persona name. Keep the stop location and screenshot, prefer an exact action or observation when available, and show “inconclusive” when evidence is insufficient. Use status-appropriate headings such as “AI visitor in progress.” |
| Medium | **The AI visitor can stop refreshing before its pending state expires.** The browser ends polling after three minutes. The server allows a recorded run to remain pending for five minutes. A worker interruption or delayed save can leave the open tab saying the visitor is still running. The reviewed live grade completed normally. | Use one expiry policy for the API and browser, provide a refresh action and a terminal unavailable message, and test a worker interruption after the grade is already final. Separately prove the worker can reconcile the grade's queue row and result row after an interrupted write. |
| Medium | **The agency page makes the local-to-hosted handoff sound continuous.** A CLI session scan is followed immediately by agency-branded hosted export in the narrative, and its example workspace shows a finding behind login. The reviewed web routes have no CLI evidence import workflow. The offer elsewhere correctly says hosted behind-login is future work. | Show the local CLI Markdown report and the hosted public-scan report as two explicit outputs. Replace the example workspace's signed-in finding or label its origin prominently. Prototype a structured CLI-to-report handoff only if buyers need it. |
| Medium | **The accessibility statement’s test claim is broader than the configured route suite.** The text says every public page is checked on every change and hard-codes an October result. The current main run checks 22 paths in both themes, including three synthetic error paths. The fixed list excludes the guides and compare indexes and both comparison articles. | Generate named public test coverage from a route manifest shared with the sitemap, then add deliberate exclusions and synthetic states. Publish the actual date and route count from a successful run, or link to the workflow and describe scope plainly. Add signed-in axe and manual keyboard checks around high-value states. |
| Medium | **The homepage content changed while metadata still leads with personas.** The deployed H1 promises a free accessibility grade. The browser tab title and root metadata still lead with where visitors get stuck. The feature is also described with different terms across the repo. | Align page title, description, social preview, docs, README and pricing around the same actions. Add an example for the new `ai-readiness` command to the CLI docs and a release entry. Keep its explainable checks distinct from the primary grade. |
| Low | **The next homepage section is more complex than the offer needs.** The wide replay, alternate login demonstration, persona lineup and experiment ledger all compete for attention. On the report, the scan date is already labeled “Graded” while work is running, and the short date omits the timezone shown further down. | Keep a shortened real result preview directly below the form, link the full sample report early, and move the detailed replay and experiments to a demo or method section. Label timestamps by event and indicate UTC consistently. Use the date of completion when presenting a grade as finished. |

### Code anchors

- Coverage and manual flags — `web/src/lib/grade-cover.ts:10`, `web/src/components/grade-coverage.tsx:13`, `src/grader/scan.ts:188` and `:224`, `src/grader/score.ts:264`.
- Availability and evidence — `web/src/app/page.tsx:135`, `web/src/app/pricing/page.tsx:61` and `:106`, `worker/src/grade-persona.ts:8`, `web/src/components/grade-persona-block.tsx:37`.
- Recovery and queue — `web/src/components/grade-persona-poll.tsx:9`, `web/src/lib/grade-persona.ts:22`, `worker/src/job-write.ts:11`, `worker/src/index.ts:500`.
- Agency, public claims, metadata — `web/src/app/for-agencies/page.tsx:26`, `:53` and `:306`, `web/src/app/accessibility/page.tsx:12` and `:42`, `scripts/axe-dogfood.mjs:13`, `web/src/app/layout.tsx:41`.

## Design and product

The real report is the visual reference for the rest of the product. Archivo display type, Atkinson body type, ruled sections, evidence labels and a limited palette give it a recognizable identity. Keep those choices and the legible light report inside the dark UI. The dated exhibit tabs, repeated proof sections and phrases like “The questions a serious buyer actually asks” and “We don’t sell a fix. We sell the truth” make the marketing more scripted and less precise. Replace them with “Plan questions” and specific statements about the evidence an agency receives. Prefer real report states, scan counts and annotated screenshots over additional illustrative dashboards or hero artwork.

Give the public flow one clear order: **enter URL → check progress → see scope and key findings → decide what to fix → retest or save**. Make optional email a disclosure at entry, since the waiting page already offers it. Put the universal manual review link beside the number in the report. For a report with findings, prioritize by severity and group repeated issues, with affected pages available on expansion. For a clean automated result, prioritize scope and manual work. For the signed-in app, use that same report vocabulary and bring “Run now,” “Last scan,” “Needs review,” and “What changed” to each project. Verify via a narrow-screen prototype before changing global components.

### What to build first

1. **Evidence and plan clarity.** Land the report-scope copy, truthful visitor availability, clear report actions, metadata alignment, and audience-specific agency wording in one reviewable release.
2. **Make the main job repeatable.** Add the staging grade canary, exercise async failures and Stripe test-mode lifecycle, and add real report print coverage. Pair the canary with p50/p95 queue wait and time to grade, and track optional visitor latency and failure separately. The worker currently awaits the optional walk before returning to claim another job, even though the grade is already final. Measure the impact before introducing a separate lane or queue.
3. **Retest and handoff.** Surface the existing compare, issue-copy, export, sharing and scheduling tools from the current report and project screens. Add assisted manual review as the first product addition. Validate that a user can follow a real finding to a fix and demonstrate clearance with comparable scan scope.
4. **Evaluate demand.** Test the client-report workflow with a few agencies and measure completed grade → sample/report engagement → saved project → retest. Keep hosted behind-login behind the existing demand gate. Extend persona use with repeated, independently verified tasks and publish failure modes before expanding the number of personas.

### Research translated into design

| Reference | What to borrow |
| --- | --- |
| [Accessibility Insights FastPass](https://accessibilityinsights.io/docs/web/getstarted/fastpass/) | Pair automated findings with a small, guided keyboard and human-review workflow. |
| [Deque Axe Monitor Issues View](https://docs.deque.com/monitor/8.6/en/issues-page/) | Make severity and affected-page count visible before expanding a finding. Keep remediation and instances close together. |
| [Pa11y CI](https://github.com/pa11y/pa11y-ci) | Make configuration, scope and exit behavior easy to understand. Show Personaudit’s baseline and stable defect comparison with a concrete before/after CI example. |
| [W3C WCAG-EM overview](https://www.w3.org/WAI/test-evaluate/conformance/wcag-em/) | Promote scope, tested samples and unresolved human checks into the evidence cover. The hosted grade is an automated sample and does not perform this evaluation methodology. |

## Whole-app coverage

| Surface | Evidence | Follow-up verification |
| --- | --- | --- |
| Marketing, pricing, docs, guides, compare, method, terms/privacy/security, accessibility statement, changelog, anonymous 404 | Live route walkthrough. Selected desktop light/dark screenshots and replay/FAQ interaction. Main a11y and responsive smoke passed. | Full mobile visual pass, Safari/Firefox, VoiceOver and NVDA, touch, wider zoom/reflow matrix, print and link integrity across the whole site. |
| Free grade form, queue and worker, results, AI visitor, copy and badge controls | One real production run from entry through final grade and optional screenshot. Badge Markdown copy confirmed. Code/test review for bot gate, rate limits, budget and state. | Staging fault states, live email delivery, retry/expiry, saved-grade claim, printable output and high-latency behavior. |
| Email sign-in, signup, forgot/update password, GitHub, sign-out | Live public screens and dashboard redirect, password visibility, GitHub button present; seeded password sign-in used by CI. GitHub is the only implemented OAuth path visible in the app. | GitHub callback/cancel/retry, confirmation and password-reset delivery, cross-device return path, sign-out session invalidation. |
| Dashboard, projects, saved tasks, personas, settings | Main gated CI exercises signed-in dashboard/history, project creation and plan limits, edit/delete, saved tasks, and retest. Source test inventory covers settings and plan gates. | Hands-on signed-in desktop and mobile, empty/slow/error states, team limits, persona selection and run, settings actions and onboarding. |
| Audit detail, findings, reports and share links | Main gated tests exercise saved findings and reports, and create/view/revoke the share link. Real anonymous grade and public sample reviewed in production. | Actual print/PDF and CSV review, expiry and permissions, persisted manual notes, non-visual interaction. |
| Stripe Solo/Agency checkout, portal, webhook and entitlements | Public pricing and offer reviewed, web tests and source for gate/checkout/webhook. | Signed-in Stripe test-mode checkout, trial start/cancel/downgrade, portal return, delayed webhook and entitlement reconciliation. |
| Schedules, grade emails, worker database and infrastructure | Source and test review of job state and email, green main image and DB boundary jobs. The public hosted scan proves one deployed worker traversed the normal grade path. | Dedicated staging worker restart during grades and persona jobs, route-to-cron cadence, email delivery/retries/deduplication, retention/restore drill, production operational configuration. |
| CLI, engine, saved sessions, npm, MCP and GitHub Action | Local build, types, CLI help/version and npm package dry run. Main CI includes the real Chromium tests. Readme, workflows, MCP surface and examples mapped. | Clean-room install of the published package and both bins, owned fixture from login/session through baseline/fail/reset, separate consumer-repo Action test, MCP client round trip. |
| AI readiness, research experiments, video | AI-readiness command help and source/test inventory. Research and collateral inventoried. | Run one owned-site command outside the constrained DNS environment and verify the downloadable output. Video rendering was outside this product-release check. |

### Test evidence

- Local: CLI and web lint passed. CLI source, CLI tests, web and worker type checks passed. CLI build and package dry run passed. Web unit suite passed **1,328 tests in 180 files**. CLI dry-run packaging listed 99 entries and no files outside the expected dist/README/license/manifest footprint.
- Local restrictions: the root suite recorded **841 passed, 21 failed, 38 skipped**. Failures hit DNS-dependent tests and denied process/socket operations; browser-only tests could not start Chromium or bind the fixture server locally. Web build could not resolve Google Fonts, so the local bundle check had no fresh output. Gated E2E could not reach local Docker/Supabase. The shell’s production smoke failed fetching URLs. The separate Chrome walkthrough reached production normally.
- Main `fbb8c720`: [CI](https://github.com/forbiddenlink/multipersonas/actions/runs/50548385815) passed lint, types, CLI/Chromium and web tests, web build and dependency audit. Bundle was **750.2 KB gzipped against a 760 KB budget**. [Accessibility and public smoke](https://github.com/forbiddenlink/multipersonas/actions/runs/50548385812) reported **22 paths × 2 themes, zero axe violations** and **45 browser smoke tests passed**. [Gated E2E](https://github.com/forbiddenlink/multipersonas/actions/runs/50548385868) passed **25 tests** and the database boundaries step. [Worker image](https://github.com/forbiddenlink/multipersonas/actions/runs/50548385904) passed image build, Chromium launch and process isolation. Main differs from this checkout only by 15 lines in `.env.example`.
- Production check scope: one normal public grade, public health and public navigation. I did not create a customer account, send an email, change cloud configuration, initiate checkout, run a load test or deploy.

## Audit Pack routing

Source: `/Volumes/LizsDisk/_reference/audit-prompt-pack.html`, **v6.4**, 162 entries across 12 phases. I inventoried the full catalog and read the relevant prompt bodies and shared contract. The prompt IDs below identify applied lenses and targeted next runs; they do not imply an independent full run of every prompt.

| Stage | Prompt IDs | Personaudit-specific output |
| --- | --- | --- |
| Applied in this review | `ctx`, `order`, `evidence-contract`, `workflow`, `repo-map`, audit portion of `whole-app`, plus selected work from `ux`, `design`, `forms`, `writing`, `content`, `conversion`, `testing`, `cicd`, `cli-package`, `competitive`, `research`, `action` | Evidence log, route inventory, release priorities, visual review and test record. |
| Next, repair customer workflows | `whole-app`, `onboarding`, `errorrecovery`, `microcopy`, `paywall-ux`, `pricing`, `auth-complete`, `stripe`, `billing-reconciliation`, `webhooks`, `email`, `resend`, `timekeeping`, `data-integrity`, `state-machines`, `pw` | Named staging user + owned fixture, public and authenticated workflows, grade canary, and Stripe test-mode and email lifecycle. Use the implemented GitHub provider for the OAuth pass. |
| Next, deepen design and accessibility | `design-research`, `distinctiveness`, `design-second-pass`, `crossbrowser`, `darkmode`, `motion`, `a11y`, `a11y-widgets`, `print-output`, `visualreg`, `perf` | Current screenshots first, then a small HTML prototype for the slimmer home and clearer report. Check breakpoints, both themes, keyboard order, real screen readers, signed-in states and a completed printed report. |
| Next, validate platform and cost | `monorepo`, `container`, `supabase`, `migrations`, `observability` via `obs`, `vercel-config`, `secretmgmt`, `backup`, `loadtest`, `deploy-skew`, `ai-evals`, `ai-output-trust`, `costaudit`, `analytics-integrity` | Expect tested state transitions, rollback and restore, staging queue load and failure recovery, real cost/latency, scoped defensive configuration review and AI outcome evidence. Use `gate` and `delta` on the repaired revision. |
| Conditional or out of scope | `remotion` for video work, `i18n` if localization is on the roadmap, unrelated language/framework prompts and acquisition prompts when their prerequisites are met | Keep these outside immediate product QA. Current UI offers email and GitHub sign-in, so Google is a product decision rather than a pre-existing flow to repair. |

### Add these project-specific audit prompts

1. **Scanner evidence integrity.** Use an owned fixture with clean, failing, signed-in, skipped and unscannable states. Compare CLI JSON and Markdown, hosted grade, shared report, print and CI baseline. Verify partial runs cannot erase prior defects or imply complete evaluation. Assert old report versions still render.
2. **Grade-to-project product canary.** Run a new visitor through submit, queue, result, account creation, claim, project and retest. Record timestamps through persisted finish and prove degraded behavior when an optional AI or email provider is unavailable.
3. **Feature-promise and entitlement ledger.** For every public feature claim, record whose plan owns it, which surface delivers it, the flag or cap, the real data source and any fallback. Compare homepage, pricing, agencies, checkout, settings, reports, README and metadata. Treat future functionality as a dated roadmap item.
4. **Persona reproducibility and provenance.** Repeat tasks with known truth across model upgrades, responsive layouts and unavailable goal states. Store task, independently observed checkpoint, screenshot age and stop reason. Distinguish completed, blocked by evidence, and inconclusive outputs without changing axe findings.
5. **CLI-to-client handoff.** Install the package in a clean consumer repo, save a local session for an owned fixture, run the scan and gate with a known regression, then have an agency user turn the output into a client deliverable. Record where the evidence is lost across formats and product surfaces.
6. **Operational recovery at the report boundary.** On staging, interrupt the worker between the report and queue status updates, simulate notification retries and exercise stale AI visitor recovery. Confirm that the same grade can be reconciled, the finished report stays accessible, and notifications and billing are idempotent.

The highest-value next acceptance test is one continuous journey on a staging account: a public grade with a known finding, a saved project, a repair, a retest showing it cleared, and a report someone else can open. Pair it with the live production grade evidence and the current main CI run before making broader release claims.

## Implementation follow-up

Implemented the report scope and manual-review changes, including separate skipped-page reasons for new scans and a fallback for older count-only reports. Completed reports use the recorded completion timestamp when available. The optional AI visitor now shows the goals supplied to the worker, distinguishes interrupted walks from observed stops, and expires consistently. The homepage leads to the real sample report, with the interactive evidence on the method page. Grade, pricing, agency, accessibility, CLI docs, and homepage share-card copy reflect the current product behavior. The accessibility runner uses the deployed sitemap plus explicit auth and error states.

Added a dispatchable staging canary for real submit, worker-written findings, claim, project retest, signed-out sharing, and print media. It tests a known finding against an unchanged fixture. Proving a repair cleared that finding still requires the controlled before/after fixture exercise, described in TESTING.md.

Verification on the implementation branch: 1,328 web tests passed. The runnable root suite passed 834 tests with 31 skips, excluding the three suites previously blocked by this workspace's DNS, process and socket restrictions. Root and web lint, source/test/web/worker type checks, CLI build, workflow validation, and whitespace checks passed. The web production-mode build passed using existing cached copies of the requested fonts because Google Fonts DNS is blocked. Its bundle measured 754.3 KB gzipped against the 760 KB budget. Generated HTML and sitemap checks passed. The managed workspace denied the local server socket and Chrome declined the disk preview, so the revised routes are not yet verified in a rendered browser. The staging workflow is defined and its test is discoverable, but an isolated staging deployment and account were not available to execute it here.

The next release gate still includes signed-in browser and screen-reader verification, provider tests, a worker interruption/reconciliation drill, and deploy verification on the implementation revision. No production deployment or provider configuration was changed in this follow-up.

## Authenticated production follow-up

With the owner's GitHub session, verified the dashboard, project list and detail, persona library, saved audit, report, settings, and owner waitlist in Chrome. Scrubbed a saved recording and saw the matching step screenshot. Ran a hosted audit of Personaudit itself with one keyboard traversal profile. The worker produced 27 successful checks with zero execution failures and saved the result and project. The AI reported a stuck grade button. A separate manual keyboard check reached an enabled submit button after Turnstile completed, so the permanent-block claim did not reproduce.

On the QA project, saved a pricing task, then ran it with one first-time visitor. The report recorded all three independent observations: expected text visible, exact final URL matched, and expected text absent before the walk. The worker recorded two successful accessibility checks and no execution failures. Created a share link for the QA report, opened it in a signed-out browser, revoked it, and confirmed the signed-out browser could no longer open it. Saved the test project's schedule with the schedule and notifications disabled. The project and its QA runs were kept for inspection.

Submitted one grade with an email request. Resend reported delivery and Gmail showed the message. A separate password-reset request reached the inbox with SPF, DKIM, and DMARC passing and a same-site recovery callback. The recovery link was left unused and the account password was not changed. Railway reported the production worker online. The complete grade and saved-task runs independently exercised the deployed web app, database, worker, browser, model, and storage paths.

Fixed the follow-up UI issues locally. The waiting page now remembers the email request outcome for the current tab without storing the address. A paused schedule no longer displays a next-run timestamp. Enabled schedule dates identify their timezone, and an empty report explains why CSV export is disabled. The web suite passed 1,332 tests, including the new email and schedule checks.

Live Stripe checkout and subscription changes, a scheduled-run email, signup confirmation, and controlled error-event delivery still need an isolated test environment. Stripe only exposed a live account, and the schedule was kept paused after verification. No charges, password changes, recurring QA emails, or production deployment were made.

PostHog reauthentication succeeded. The connected organization lists Rocket Vitals and Turnjo projects and does not list Personaudit, so Personaudit event ingestion could not be checked there. Final lint, type checks, and the production-mode web build with cached fonts passed. The final bundle measured 755.1 KB gzipped against the 760 KB budget.

## Provider and signup regression pass

The scheduled email sender now requires both the schedule and its email preference
to still be enabled when claiming a notification. Regression tests cover each
preference changing after the candidate query. Added a desktop and mobile Playwright
test that receives a real local Supabase signup email in Mailpit, follows its
confirmation link, and verifies the authenticated Projects redirect. The existing
gated CI workflow will pick up both cases. The local sandbox denied Docker access,
so browser test discovery passed here and the live local signup journey remains
unexecuted.

The focused web API and notification run passed 295 tests. The suite includes
Stripe webhook and portal behavior, auth callbacks, scheduled emails, and email
fallbacks. Provider-side checkout is still pending a Stripe sandbox. Scheduled
email delivery and Sentry intake still need isolated provider verification. No live
account, production provider configuration, or deployment was changed in this pass.

## Release verification follow-up

Updated the Sentry build configuration to its supported import. The web build
passed with cached fonts and measured 755.1 KB gzipped against a 760 KB budget.
The build used no source-map upload token. This verifies the build integration.
Event ingestion still needs a controlled test event.

The persona task-evidence tests now stub DNS directly while exercising the real
URL guard. The earlier partial mock missed the landed-URL check, which depended
on an external lookup. All 16 cases passed after the fixture change. The web
suite passed 1,334 tests. The runnable CLI and worker suites passed 850 tests
with 31 skips, excluding the redirect and worker subprocess suites. Chromium,
loopback fixtures, and worker process inspection hit local permission errors.
GitHub CI has the dependencies to run those suites and the signup journey once
the changes are available on a review branch.

## Draft pull request verification

[Draft PR #317](https://github.com/forbiddenlink/multipersonas/pull/317)
ran all applicable GitHub workflows successfully. CI passed 865 CLI and worker
tests, 28 real-browser CLI tests, and 1,334 web tests. The bundle was 754.7 KB
gzipped against a 760 KB budget. Gated Playwright passed 27 tests, including
desktop and mobile confirmation through local Supabase and Mailpit. Its one
intentional skip was the duplicate mobile share-link test. Public smoke passed
46 tests. Axe reported zero violations across 28 public routes in both themes.
The Vercel project skipped the preview through its existing build rule. The PR
remains unmerged and the isolated provider checks remain open.

## Staging access follow-up

The Stripe connector lists only the live account. The Stripe Dashboard account
switcher also exposes ImKindaGeeky Test mode, and the Dashboard confirmed that
the selected environment cannot process real transactions. The active test
catalog returned no matches for Personaudit. A staging deployment still needs
test prices and webhook configuration before the app billing journey can run.
Supabase listed no branches for the project, and Vercel listed no custom
environments. No cloud resources or Stripe products were created in this pass.

## Production rollout

PR #317 was squash-merged to `main` at `1a3c7a80189da1b110f877be41acac512f04cee0`.
Vercel marked that revision ready and assigned `personaudit.com`. Railway
reported the same revision successfully deployed for the worker. All six
post-merge GitHub workflows passed. The public health endpoint returned HTTP
200 with `status: ok`. The homepage, grade form, pricing, docs, and sign-in
pages responded, and a signed-out dashboard request reached the sign-in page.
The isolated provider and staging tests remain open.
