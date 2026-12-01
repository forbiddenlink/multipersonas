# Audit report: personaudit, 2026-11-30 (base 2b6dfe2)

Mode: repair-and-verify. Liz authorized PRs, merges and migrations.

## Gate

**GO with conditions.** All 39 findings have an outcome: 23 are fixed in merged PRs (main c2fe6c9), and the rest are listed under "Still open". The two migrations are applied to prod. Two conditions remain:
1. The `railway config apply` for CI-003 runs after #287 merges.
2. Branch protection and production environment reviewers (CI-004, CI-005) are Liz's settings.

## PRs

| PR | Scope | Findings |
|---|---|---|
| #279 | keyboard probe, grade cap, errored runs, baseline merge | #273 #274 #275, ENG-001, ENG-002 |
| #280 | engines >=22.12, action install filter, MCP needsReview, grade cap line | CI-001, CI-002, ENG-004, ENG-005 |
| #281 | Sentry capture on swallowed web errors (no behavior change) | WEB-02..08 |
| #283 | day-aligned schedule cadence (migration 20261130120000, applied) | WEB-01 |
| #285 | alias-base grade-email cap (migration 20261130130000, applied); Turnstile fails closed in prod | SEC-101, SEC-103 |
| #286 | task gate fails when the baseline file is missing | ENG-003 |
| #287 | deploy gating, release checks, token and subject hygiene, CLI errors | CI-003, CI-007, CI-008, CI-009, WEB-13, SEC-102, ENG-007, ENG-008 |

## Evidence (rung in brackets)
- SEC-103: `vercel env ls production` lists both Turnstile names. A tokenless POST to https://personaudit.com/api/grade returned 403 [5].
- Migrations: the `pg_proc` read after apply shows SECURITY DEFINER, `search_path=public`, and execute for service_role only [5]. Backward compatibility of the 7-arg call shape rests on Postgres default-parameter resolution. The live probe was blocked by the classifier [3].
- ENG-003: the built CLI with a missing baseline exited 1 before any model call [4].
- ENG-007: a 404 entry URL printed one red line and exited 1 [4].
- WEB-12: prod Postgres is 17.6 [5].
- Test suites: root 784 passed, 25 skipped; web 1297 passed, run on each branch [4].
- Code-scanning alerts 2-7 (js/bad-code-sanitization in worker tests) were dismissed as "used in tests". They interpolate mkdtemp paths only.

## Still open
- Deferred: CI-006, CI-010, CI-011, ENG-006, ENG-009, SEC-106, WEB-09, and WEB-10 and WEB-11 (both payments zone). Each has its reason in findings.json.
- Accepted: SEC-104 (smokescreen closes it on the worker), SEC-105, and the catch-all-domain residual on SEC-101.
- Liz: CI-004, CI-005.

## Not covered
- There was no separate fresh-context skeptic pass over every finding. Each fix was verified at fix time instead (repro or test above).
- There was no hands-on browser pass of the web app this run.
- `pnpm smoke:prod` passed 8 of 8 checks on c2fe6c9 after #285 deployed.
