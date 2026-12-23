# eval-walks: compare models on a fixed set of persona walks

Why: moving `claude-sonnet-5` to `claude-sonnet-5-5` is not a drop-in. The engine
sends `toolChoice: "required"` with `maxOutputTokens: 1024` and never reads
`finishReason`. `@ai-sdk/anthropic` marks `claude-sonnet-5-5` as
`rejectsForcedToolUse`, so it sends `auto` instead and only returns a warning.
A model free to answer in text can burn a step with no tool call, and a walk
that runs out of steps ends with no error. This harness measures that.

Per walk: model calls vs maxSteps, whether the saved-task text check observed
the goal, tool calls per step, steps with zero tool calls, tool calls rejected as
malformed, finishReason counts
(including `length`), forced-toolChoice warnings, tokens.

Fixture: the synthetic pages in `../task-success-validity/saved-task-fixture.ts`
(local, no external sites). Cases: 6 walks, fixed in `harness.ts`.

```
pnpm exec tsx scripts/eval-walks.ts --models claude-sonnet-5,claude-sonnet-5-5
# options: --max-calls 150 --step-cap 10 --out <dir>
```

Needs `ANTHROPIC_API_KEY` (loaded the same way the CLI does, via dotenv). Without
it the script prints `ANTHROPIC_API_KEY: unset` and exits 2. Output: a table on
stdout and `eval-walks.json` in `--out`. The harness never changes the
production model or toolChoice; it sets `PERSONAUDIT_MODEL` for the run only.

Set `PERSONAUDIT_SENTRY_DSN` to also send each walk to Sentry as an agent trace.
The walk span carries `gen_ai.request.model`, so the two models compare side by
side in Sentry's AI Agents view, with per-call tokens and failed tool calls.

`correct` only means the walk reached the right verdict. `clean` counts the
correct walks that also had no rejected calls, so a pass that hides a retry loop
shows up as a gap between the two columns.

Read the table with care: 6 walks per model is a smoke test, not a benchmark.
