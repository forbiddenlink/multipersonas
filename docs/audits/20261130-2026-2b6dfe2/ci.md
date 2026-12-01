# CI, GHA security, supply chain, deploy audit (delta 52782e9..HEAD 2b6dfe2)

Mode: audit-only. Ran `audit gha-workflow-security`, `cicd`, `cli-package`, `deploy` checklists. 11 open findings: 0 Critical, 0 High, 3 Medium, 8 Low. See findings-ci.json.

## Clean checks (OBSERVED / COMPUTED)
- No pull_request_target or workflow_run anywhere (grep). Dependabot workflows use pull_request, gated on author + same-repo head; no PR code runs with write token except lockfile resync (`--ignore-scripts`, no token in install step, persist-credentials false, PAT only in push step env, masked).
- Every `uses:` outside `./` is pinned to a 40-char SHA (grep returned none unpinned). All checkouts use persist-credentials: false. Top-level permissions are read or empty; elevated per job only (codeql security-events, automerge/resync contents write, publish id-token write).
- No untrusted ${{ }} in run: blocks; github.event/inputs values go through env (action.yml:111-119, resync :73, action-smoke :39). deploy-prod `confirm` input only used in `if:`.
- Secrets: VERCEL_TOKEN scoped to the three CLI steps; vercel pinned to 63.1.2 (GHA-003 holds). publish-npm uses OIDC trusted publishing, no cache, `npm` environment has required reviewers + branch policy (SC-001 holds). minimumReleaseAge/onlyBuiltDependencies present (SC-002 holds).
- `npm pack --dry-run --ignore-scripts`: personaudit@0.3.0, 83 files, 122.8 kB, only LICENSE, README.md, package.json plus dist/. No tests, maps, .env, fixtures (grep 0). bin dist/cli.js has shebang, mode 755; `node dist/cli.js --version` prints 0.3.0; --help exit 0; all `exports` targets exist in dist. npm registry latest = 0.3.0.
- Dockerfile: both base images digest-pinned; playwright tag v1.64.1 matches lockfile playwright 1.64.1; no USER directive so the container starts as root (required); entrypoint.sh:51-54 refuses to run non-root, drops to mpworker/pwuser/nobody; railway start is /usr/local/bin/entrypoint.sh (.railway/railway.ts:21). CI verifies the split (worker-image.yml:49-54) and the docker context credential canaries (scripts/test-docker-context.sh).
- Repo default workflow token permission: read, cannot approve PRs.

## Code scanning alerts (6 open, js/bad-code-sanitization)
Alerts 2-7: worker/src/job-process.test.ts lines 18, 30, 31 and worker/src/scan-supervisor.test.ts lines 13, 14. Read the code: each interpolates `JSON.stringify(marker)` where marker is a path under `mkdtempSync(tmpdir())` into a string of Node source that the test writes to a temp script and runs. Input is test-controlled, never attacker data, and JSON.stringify output is a valid JS string literal. Verdict: false positives in test code (JUDGMENT, high confidence). Suggest dismissing as "used in tests" in GitHub (not done; read-only audit).

## Findings
| id | sev | location | summary |
|---|---|---|---|
| CI-001 | Medium | action.yml:90 | Action installs whole workspace (web, worker, @sentry/cli postinstall) in adopter jobs |
| CI-002 | Medium | package.json:61 | engines >=20 but commander/chalk/ai need >=22; README says Node 20 |
| CI-003 | Medium | .railway/railway.ts:12 | checkSuites:false; Worker image (SEC-001 test) not a required check |
| CI-004 | Low | deploy-prod.yml:32 | production environment has no reviewers |
| CI-005 | Low | branch protection | no reviews, strict off, admins not enforced, only ci+e2e required |
| CI-006 | Low | publish-npm.yml:42-45 | harden-runner audit-only in release and deploy jobs |
| CI-007 | Low | publish-npm.yml:78-93 | no tag vs package.json version check |
| CI-008 | Low | dependabot-automerge.yml:21,44 | timeout shorter than wait loop; merges on ci alone |
| CI-009 | Low | dependabot.yml:3-8 | /.railway not covered; no renovate config in repo (UNKNOWN) |
| CI-010 | Low | examples/github-actions/accessibility-gate.yml:47 | unpinned global install in example |
| CI-011 | Low | worker/entrypoint.sh:98-100 | mpworker keeps CAP_SETUID; setuid(0) owner rights over /app (JUDGMENT) |

Not verified: Vercel project settings (preview protection, skew protection), Railway dashboard variables, Renovate app config. No renovate config file exists in the repo.
