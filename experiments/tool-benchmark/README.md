# Experiment: personaudit vs Pa11y on planted defects

**Status: one run, 2026-11-27. Ground truth is ours, so treat precision and recall as
a regression baseline for the scanner, not as a claim about real sites.**

## Question

How do personaudit `scan`, Pa11y with the HTML_CodeSniffer runner and Pa11y with the
axe runner compare on pages where every defect is known in advance? Which misses are
worth fixing in personaudit?

## Method

- `fixtures/`: five static pages (`index`, `form`, `structure`, `interactive`,
  `media`). They carry defects modelled on the W3C BAD demo, plus seeded ones.
- `ground-truth.json`: 33 planted defects plus control elements that must not be
  flagged. Each defect has a kind:
  - `auto` (23): an automated rule should catch it.
  - `manual` (8): usually needs a human, for example a video without captions.
  - `contested` (1) and `obsolete` (1): rules where tools disagree or the WCAG
    criterion is gone.
- `score.mjs` matches each reported issue to a defect on the same page, by rule id
  first and selector second. An unmatched issue is a false positive. A hit on a
  control is reported separately.
- personaudit items in the needs-review list count as flagged. Pa11y's axe runner
  reports the same axe "incomplete" results as errors, so this keeps the comparison
  even. Needs-review items never reach personaudit's defect count, grade or gate.

Run it:

```bash
node score.mjs out
```

## Results

| Tool | Issues | Precision | Recall auto | Recall manual | Recall all |
|---|---|---|---|---|---|
| personaudit, before fixes | 32 | 100% | 23/23 | 0/8 | 23/33 (70%) |
| personaudit, after fixes | 39 | 100% | 23/23 | 3/8 | 26/33 (79%) |
| pa11y-htmlcs | 19 | 100% | 13/23 | 0/8 | 15/33 (45%) |
| pa11y-axe | 20 | 100% | 18/23 | 1/8 | 19/33 (58%) |

Control hits were 0 for every tool. Only pa11y-htmlcs flagged the contested and the
obsolete defect.

## Fixes and their measured deltas

Each fix was scored on its own output dir (`out/personaudit-fix1`, `-fix2`, then
`out/personaudit` with all three).

| Fix | Defect gained | Recall all |
|---|---|---|
| Baseline | | 23/33 |
| 1. Keep axe `incomplete` results as a needs-review list instead of dropping them | `d-video` (video with no captions) | 24/33 |
| 2. Enable `identical-links-same-purpose`, which has no WCAG A/AA tag and was filtered out | `d-samename` | 25/33 |
| 3. Flag `[onclick]` elements with no role, no tabindex and no native control (no axe rule exists) | `d-divbtn` | 26/33 |

Precision stayed at 100% after each fix. Code: `src/agent/axe-scan.ts`, tests in
`src/agent/axe-scan.test.ts`.

## Funnel finding (PostHog, last 30 days, owner excluded)

| Step | People |
|---|---|
| Any pageview | 41 |
| Landing page | 24 |
| `/grade` page | 1 |
| Grade submitted | 0 |
| Signup | 0 |
| Checkout | 0 |

The leak is landing to `/grade`. At this volume no fix can show a measurable funnel
change, so all three fixes above are proved by benchmark delta only.

## Limits

- We wrote the fixtures and the ground truth. A tool built by the same people can
  overfit to them. Results say nothing about recall on real sites.
- The three manual defects personaudit now catches land in needs-review. They are a
  prompt for a human check, not counted defects.
- Fix 3 only sees inline `onclick` attributes. A listener added with
  `addEventListener` is invisible, so silence proves nothing.
- One run, five pages, one ground-truth author.
