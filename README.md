# Personaudit

[![npm version](https://img.shields.io/npm/v/personaudit)](https://www.npmjs.com/package/personaudit)
[![CI](https://github.com/forbiddenlink/multipersonas/actions/workflows/ci.yml/badge.svg)](https://github.com/forbiddenlink/multipersonas/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Personaudit sends a cast of different AI personas, such as Margaret, a 74-year-old retired librarian, through your site toward a goal, and reports which of them got there and where each one got stuck.

On [personaudit.com](https://personaudit.com) you can run a free axe-core grade without signing up. When available, one built-in AI visitor explores the site and reports its experience alongside the grade. Casts of several personas need a paid plan or the CLI.

```bash
npx personaudit run https://your-site.com --personas elderly-user,non-native-english,impatient-executive
```

`run` calls Anthropic, so it needs `ANTHROPIC_API_KEY`. See [Run UX personas](#run-ux-personas-optional-needs-anthropic_api_key) for the full set of options.

## How it works

1. **Pick a cast.** The library has 17 built-in profiles (`src/personas/library.ts`), including Margaret, Yuki, Jamal and Priya. They differ in age, tech comfort, patience, device, goal and English comfort. You can also generate personas from your URL or write your own.
2. **Paste a URL.** The CLI takes it on the command line, and the hosted app at [personaudit.com](https://personaudit.com) takes it in the browser.
3. **Watch them try.** Each persona drives a real browser toward its goal, one step at a time, and finishes with an explicit `achieved` or `blocked`.
4. **Read the report.** You get who reached the goal and, for each one that did not, the step where it got stuck and its own account of what confused it. That account is an AI's opinion, labeled as such.

In a small July test (20 goals, each run once, on a self-hosted Metabase and the SauceDemo store), the persona verdicts matched the known outcome on 18 of 20 goals. Method and results are in `experiments/task-success-validity/`.

Persona runs on the hosted app need a Solo or Team plan (`planAllowsPersonas` in `web/src/lib/entitlements.ts`). The CLI runs locally with your own API key. Without signing up, anyone can paste a URL on the [homepage](https://personaudit.com) and get a free grade that can include one persona walk: a single built-in persona (`impatient-executive`) with a 10-step budget (`worker/src/grade-persona.ts`). Free grades are limited per IP address (5 per 10 minutes, `RATE_LIMITS.grade` in `web/src/lib/limits.ts`), and the walks share a daily cap on the worker (50 by default, `GRADE_PERSONA_DAILY_CAP`). When the cap is reached the grade still runs without the walk. Set `GRADE_PERSONA_ENABLED=0` on the worker to turn the free walk off.

## Accessibility grade, as a supporting check

Alongside the walkthrough, Personaudit crawls every reachable state of your site and runs axe-core at each one. With the local CLI it can also sign in and scan behind a login; hosted scanning is public pages only.

```bash
npx personaudit scan https://your-site.com
```

![Terminal recording: personaudit grade and scan against a public page](docs/demo/scan.gif)

- **Crawls every state, including behind a login.** You sign in once in a local browser; the saved session stays on your machine.
- **Gates CI on new defects only.** Commit a baseline, then fail a build only when a change adds a defect at or above the severity you choose.
- **Keyless, nothing uploaded.** `scan` is deterministic axe-core: no API key, no model calls, no data leaves your machine.
- **Free hosted grade for public pages.** [personaudit.com/grade](https://personaudit.com/grade) gives a letter grade for any public URL. Hosted behind-login scanning does not exist; behind-login scanning is the local CLI.

`mpersonas` still works as an alias for `personaudit`.

Requires Node 22.12 or newer (`engines` in `package.json`) and Chromium. The first `scan`, `grade` or `auth` in a terminal offers to install it; in CI, run `npx playwright install chromium` first. Live site: https://personaudit.com.

## Usage

### Scan a site

```bash
npx personaudit scan https://your-site.com
```

`scan` writes a Markdown report of axe-core violations, grouped by rule, each listing its elements and every state it appeared in. Use `--max-pages <n>` to widen the crawl and `-o <dir>` to choose the report directory (default `./personaudit-report`). Scanning `localhost` or a private network needs `--allow-private`.

### Scan behind a login

```bash
# Sign in yourself (password, SSO, 2FA, magic link). Only the session is saved.
npx personaudit auth https://app.example.com/login --save session.json
npx personaudit scan https://app.example.com --session session.json --max-pages 60
```

The session file holds live cookies. Treat it like a password and keep it out of git (`.personaudit-session.json` is in this repo's `.gitignore`).

### Baseline and CI gate

```bash
# One time: snapshot today's defects as the accepted baseline, and commit it
npx personaudit scan https://app.example.com --session session.json \
  --baseline personaudit-baseline.json --update-baseline

# In CI: exit 2 only on NEW defects at or above a severity (existing backlog ignored)
npx personaudit scan https://app.example.com --session session.json \
  --baseline personaudit-baseline.json --fail-on serious
```

The baseline keys defects by a render-stable id, so framework-generated element ids (`#mantine-...`) do not read as regressions.

Exit codes: `0` clean, `1` error (bad input, blocked URL, missing browser), `2` gate failed.

### Use it from a coding agent (MCP)

`personaudit mcp` runs a local MCP server over stdio, so an agent can check its own UI change against your baseline before you review it. Add it to Claude Code:

```bash
claude mcp add personaudit -- npx -y personaudit mcp
```

Two tools, both deterministic (no model calls, no API key):

- `scan_site`: crawl and run axe-core. With `baseline`, defects are marked new or known and fixed ones are listed. With `failOn`, it reports whether the CI gate would pass.
- `update_baseline`: rescan and overwrite the baseline. Marked destructive, because it accepts the current backlog.

The same guards as `scan` apply. Localhost and private-network targets are refused unless you start the server with `personaudit mcp --allow-private`; the agent cannot turn that on, because it reads page text that could carry injected instructions. A session file is passed by path and its contents never enter the conversation. Baseline and suppression files must be `.json` inside the directory the server was started in, and symlinks are refused.

### Grade a public page

```bash
npx personaudit grade https://example.com
```

`grade` crawls a public site and returns a letter grade from WCAG A/AA axe-core findings only. Add `--json` for the raw report.

### Check AI readiness

```bash
npx personaudit ai-readiness https://example.com
```

`ai-readiness` checks whether a site is set up for AI crawlers and agents. It makes plain HTTP requests only: no browser, no model calls, no API key. Each item is reported as pass, warn or fail, with a one-line reason and a fix hint.

- `llms.txt`: `/llms.txt` returns text with a top-level `# Title` heading and at least one link (the llmstxt.org format). `/llms-full.txt` is noted if present but not scored.
- AI crawler access: reads `robots.txt` and reports which of GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-User, Claude-SearchBot, PerplexityBot, Google-Extended, CCBot and Applebot-Extended are blocked from the homepage. A bot's own User-agent group wins over the `*` group. Blocking is a warn, never a fail, because it may be deliberate.
- Homepage metadata: valid JSON-LD with an `@type`, a `<title>`, a meta description and a canonical link.
- Server-rendered content: counts visible words in the raw HTML. Under 50 words is a warn, and under 5 is a fail (an empty JavaScript shell). The word count is a heuristic, not proof that a crawler cannot read the page.
- Sitemap: a sitemap from the `Sitemap:` lines in `robots.txt`, or `/sitemap.xml`.

Add `--json` for the raw report. The command exits 0 by default; use `--fail-on fail` or `--fail-on warn` to gate CI. Localhost and private-network targets are refused unless you pass `--allow-private`, and every redirect is checked the same way.

### Run UX personas (optional, needs `ANTHROPIC_API_KEY`)

```bash
npx personaudit run https://app.example.com --session session.json --count 4

# Author personas your team owns: generate a draft, edit it, commit it
npx personaudit generate https://app.example.com --session session.json --count 4 --save
npx personaudit list
```

`personaudit create` (optionally `--from-json <path>`) and `personaudit delete` manage custom personas; run `npx personaudit --help` for every command and flag.

`run` reports task success (how many personas achieved their goal), usability observations, and the same axe defects `scan` produces. Personas live in `./mpersonas/` in your repo (the directory name predates the rename), so they are diffable and reviewable. Set the model with `PERSONAUDIT_MODEL` (`MULTIPERSONAS_MODEL` still works as a fallback).

To trace persona walks in Sentry, install `@sentry/node` (11.27 or later) next to Personaudit and set `PERSONAUDIT_SENTRY_DSN` in your shell (the CLI does not read it from `.env`). Each persona becomes one agent conversation: an `invoke_agent` span for the walk, the AI SDK's model-call spans with token usage, and an `execute_tool` span for every browser action, marked as an error when the action failed or the engine rejected the call. Prompts, page content and tool arguments are never sent. Tracing is off when the variable is unset, and `SENTRY_DSN` alone does not turn it on.

Can an AI agent finish your main task? Shopping and booking assistants now browse for people, and readiness checkers only score prerequisites. The `ai-agent-visitor` profile tries the task itself and reports done, or the exact step and control that stopped it. It is told to stop before paying, deleting or sending anything real; on a live site, also pass `--block-destructive-actions` so those clicks are refused outright:

```bash
npx personaudit run https://shop.example.com --personas ai-agent-visitor --block-destructive-actions
```

This is task success for an automated visitor, not an accessibility result.

#### Gate on task success

`run` can fail a build when a persona goal that achieved in a saved baseline no longer achieves. This reports whether a goal was reached. It is not an accessibility result.

```bash
# One time: snapshot each persona's outcome (achieved or blocked) and commit it
npx personaudit run https://app.example.com --session session.json \
  --task-baseline personaudit-task-baseline.json --update-task-baseline

# In CI: exit 2 if a goal that achieved in the baseline is now blocked
npx personaudit run https://app.example.com --session session.json \
  --task-baseline personaudit-task-baseline.json --fail-on-task-regression
```

Exit codes: `0` no goal regressed, `2` a goal regressed, `1` error or incomplete, including a missing baseline file. An errored run (no API key, model or browser failure before the first step) is neither a pass nor a regression. If a persona that achieved in the baseline errored, the gate exits `1`. Errored runs are never written to the baseline.

If Chromium is missing, run `npx playwright install chromium`.

## GitHub Action

```yaml
- uses: forbiddenlink/multipersonas@v1
  with:
    url: https://staging.your-site.com
    fail-on: serious
    baseline: personaudit-baseline.json
```

Inputs, outputs (`new-defects`, `report-path`), and the behind-login setup are in [docs/github-action.md](docs/github-action.md). A copy-paste workflow is in [`examples/github-actions/`](examples/github-actions/accessibility-gate.yml).

## What this is and is not

- **Accessibility violations** come from axe-core: deterministic and citable. Automated checks find a subset of WCAG failures. Passing `scan` does not mean a site is accessible or compliant.
- **Personas are not an accessibility tool.** A head-to-head on a real app (`experiments/personas-vs-crawler/`) found the crawler reached 4x more states for zero model cost. The persona layer's distinct value is task success. On a labelled probe set (`experiments/task-success-validity/`) the verdict never claimed success on a genuinely impossible task (0% false-success, 90% agreement; n=2 targets, so more targets and repeated runs come next).
- **Deep states behind auth hold violations a front-page scan misses**: 78% of them on the test app (`experiments/net-new-violations/`). `scan` is built around that.
- **We do not simulate disabled users.** There is no "blind user" persona and there will not be one. LLM accessibility judgments measure about 71% precision, and synthetic disabled characters do not represent anyone ([Ashlee Boyer](https://ashleemboyer.com/blog/how-to-dehumanize-accessibility-with-ai/)). The `keyboard-traversal` profile drives the site keyboard-only to reach states a page-level scan never sees, and axe renders the verdict there.
- **This does not replace testing with disabled people.** If you need that, use [Fable](https://makeitfable.com/), who pay disabled testers.

Status: prototype. The web app uses a queue and persistent worker; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the public-launch checklist.

## Architecture

```
scan:  URL ──> url-guard ──> Chromium (+session) ──> BFS crawl same-origin
                                                        └─> axe-core at each state ──> merged report

run:   URL ──> url-guard ──> Chromium (+session) ──> persona agent (LLM) x N ──> report
                                                        loop: snapshot -> choose tool ->
                                                        act -> axe-core at each state
```

Both merge axe findings by a stable defect key (`src/agent/defect-key.ts`) that
collapses framework-generated element ids, so one broken component is one defect across
every state it appears in, not one per page.

Each profile gets a system prompt built from its `kind`, goals, viewport, and input
modality (`src/personas/types.ts`). `kind: "ux"` produces a person with goals whose
output is opinion; `kind: "traversal"` produces a harness that is explicitly told it
is not a person and must not judge accessibility. The agent loop
(`src/agent/engine.ts`) hands the model an accessibility-tree snapshot each step and
lets it call `click`, `type`, `scroll`, `navigate`, `report_finding`, or `finish`
(with an explicit `achieved`/`blocked` outcome; the report never infers success from the
fact that the agent stopped).

`src/personas/framing.test.ts` enforces the above: no profile may claim a disability,
and none may be asked for a WCAG verdict. Those tests are a product constraint.

## Security

This product's core action is hostile by construction: it points a browser at a URL a
stranger supplied, and lets an LLM that has read that stranger's page decide where to
navigate next. Both inputs are attacker-influenced.

`src/security/url-guard.ts` is the chokepoint. Every navigation (the initial URL, the
agent's `navigate` tool, the axe scan, and persona generation) resolves the hostname
and validates the **resolved addresses**, rejecting loopback, RFC1918, link-local
(including cloud metadata at `169.254.169.254`), CGNAT, and the IPv6 equivalents plus
IPv4-mapped/NAT64/6to4 wrappers. The engine additionally vets every document request,
so a 3xx redirect can't bounce a clean host to a private one.

Known limit: DNS rebinding is not fully closed in-process: we resolve, then Chromium
resolves again on connect. Closing it needs an egress firewall on the browser host; the
hosted worker ships one (a `smokescreen` sidecar, `worker/entrypoint.sh`), live on the
Railway worker service per [docs/ssrf-egress-hardening.md](docs/ssrf-egress-hardening.md).
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

The hosted web app's engineering blockers are closed: durable rate limiting, a spend
cap, and worker network isolation are built. Before a public anonymous launch, finish
the env/host checklist in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Cost

`scan` costs zero model calls. A `run` with three personas is on the order of 65 model
calls (per-persona step budgets). The agent sends a bounded window of recent history rather than the full
transcript (`HISTORY_WINDOW` in `src/agent/engine.ts`), which keeps input tokens flat
across a run instead of growing with every step. Hosted runs reserve against the daily
model-call cap before enqueueing.

## Develop locally

```bash
pnpm install
cp .env.example .env                    # ANTHROPIC_API_KEY only for `run`/`generate`
pnpm exec playwright install chromium
pnpm dev scan https://example.com    # run the CLI from source
pnpm test                               # CLI/engine tests (vitest)
pnpm exec tsc --noEmit
cd web && pnpm test && pnpm lint
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full pre-PR check and [SECURITY.md](SECURITY.md) to report a vulnerability.

## License

MIT
