# Engine / CLI audit, HEAD 2b6dfe2 (diff 52782e9..HEAD, src/ without tests)

Audit only. No project files edited. Skipped per brief: issues #273, #274, #275.

## Checks (COMPUTED, repo root)
- pnpm test: 55 files passed, 3 skipped; 770 tests passed, 29 skipped, 0 failed. (Output also showed "smokescreen exited; restarting" entrypoint noise from the sandbox; not test failures.)
- pnpm exec tsc --noEmit: exit 0
- pnpm typecheck:test: exit 0
- pnpm lint: exit 0

## Hard constraints (OBSERVED)
- No disability claims: generator prompt still forbids them (src/personas/generator.ts); framing tests pass. No violation found.
- Traversal personas do not judge accessibility: no change found in the diff that breaks it; tests pass.
- defect-key.ts not changed in the diff; mergeAxeFindings still keys through defectKey (axe-scan.ts:165). New needs-review items use the same key.
- --allow-private is CLI-only: src/mcp.ts takes it only from ServerOptions set at `personaudit mcp --allow-private`; no tool input schema contains it.

## Reviewed and found sound (JUDGMENT)
- Resource cleanup: engine.ts finally closes the browser and records cleanup failures; crawl.ts finally closes the browser.
- Step budget: loop 1..maxSteps inclusive, no off-by-one.
- Keyboard reach: lap detection, stuck and budget outcomes are distinct; budget exhaustion is reported inconclusive.
- Grade math: cap applied after band; cap only considers WCAG A/AA rules with nodes > 0.
- scan gate exit codes: 0 pass, 2 fail (gate.ts:78); crawl or flag errors exit 1.

## Findings
See findings-engine.json. Summary:
- ENG-001 Medium: mid-run execution failures count as 'blocked', not 'errored' (src/agent/run-errored.ts:9). False task regression, exit 2.
- ENG-002 Medium: --update-task-baseline overwrites and drops errored or unrun personas (src/cli.ts:721-728).
- ENG-003 Medium: --fail-on-task-regression passes (exit 0) when the baseline file is missing (src/cli.ts:732-737).
- ENG-004 Low: MCP scan_site omits needsReview, JSON says [] (src/mcp.ts:157).
- ENG-005 Low: grade CLI does not explain a capped letter (src/cli.ts:354).
- ENG-006 Low: clickable-not-focusable ignores focusable ancestors (src/agent/axe-scan.ts:96).
- ENG-007 Low: expected crawl errors surface as unhandled rejection stacks (src/cli.ts:1036).
- ENG-008 Low: legacy persona ids cannot be deleted (src/personas/custom.ts:65).
- ENG-009 Low, hypothesis: landed-URL block gets a retry; hop-1 buffering via route.fetch (crawl.ts:118, redirect-guard.ts:41).
