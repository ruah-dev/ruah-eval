# ruah-eval — Deep Build Plan

> **Question it answers.** Same task — which executor wins, and what did it cost?
>
> Eval stays micro (`GROK_BUILD_PLAN.md` §0.7 rule 6). Deterministic criteria
> are the differentiator. Reject anything that drifts toward a multi-task
> benchmark platform. Any work item that does not serve that question is
> rejected.
>
> Read first: `../GROK_BUILD_PLAN.md` §T5 + §0.7, `../ENGINEERING_STANDARDS.md`.
> Package: `@ruah-dev/eval` · CLI: `ruah eval …` · Build slot: **T5 (last — composes verify + opt)**

## 1. Where the code is today (verified 2026-08-18)

72/72 tests pass, CLI runs. Rich module set: `spec.ts` (10.6K), `runner.ts`,
`sandbox.ts`, `executors.ts`, `mock.ts` (deterministic mock executor — keep as the
testing template for the whole workspace), `score.ts`, `results.ts`, `report.ts`,
`criteria.ts`, `pricing.ts`, `init.ts`, `cli.ts`. Sandbox-per-run and scorecards
exist per its README.

**M0 audit deliverable:** `docs/gap-analysis.md` — especially: how `criteria.ts`
relates to ruah-verify's criteria model, and what `pricing.ts` duplicates from
ruah-opt.

**Status 2026-08-19.** M1–M3 are in source: verify-shaped criteria in-process
(no verify peer dep), `--runs` + mock executors, `report --format md|html`.
Remaining for §4: demo GIF (`files/demos/eval/` has HTML + md), npm publish
(token blocked). Do not add LLM-as-judge or a hosted leaderboard.

## 2. Product shape

Micro-benchmark harness with receipts: **one task** (prompt + seed files),
**N executors** (any CLI command, script, or the built-in mock), **deterministic
acceptance criteria** as judge, fresh temp sandbox per run. Output: scorecard —
pass rate, cost, wall time — as JSON / markdown / HTML.

```
ruah eval run spec.json [--json] [--runs 5] [--keep-sandboxes]
ruah eval compare a.json b.json
ruah eval report scorecard.json --format md|html
```

### Spec contract (confirm against existing `spec.ts`, extend, don't fork)

```json
{ "schemaVersion": "1", "task": { "prompt": "...", "seedFiles": {"src/a.ts": "..."} },
  "executors": [ { "id": "claude-sonnet", "command": ["claude", "-p", "{prompt}"],
                   "env": {}, "timeoutMs": 600000 },
                 { "id": "mock-pass", "builtin": "mock", "behavior": "pass" } ],
  "criteria": [ ...ruah-verify criteria, verbatim... ],
  "runs": 3 }
```

Placeholder substitution (`{prompt}`, `{sandbox}`) is documented and tested —
including a prompt containing quotes/newlines (argv arrays, never shell strings).

### Scorecard contract

```json
{ "schemaVersion": "1", "spec": "hash+name", "pricesAsOf": "…",
  "executors": [ { "id": "…", "runs": 3, "passRate": 0.67,
     "criteria": { "tests": 1.0, "lint": 0.33 },
     "medianDurationMs": 41000, "durationSpread": [38000, 55000],
     "cost": { "value": 0.42, "source": "reported|estimated|null" } } ] }
```

Stable ordering: executors by pass rate desc, then median duration asc, then id.

## 3. Work plan

### M1 — verify as the judge
- Criteria blocks in the spec ARE ruah-verify criteria. Integration mechanism, in
  order of preference given the zero-dep rule: (a) library import if `@ruah-dev/verify`
  can be a peerDependency like schema — needs a written justification in README;
  (b) otherwise shell out to `ruah-verify run --criteria - --json` against the
  sandbox and consume the report contract. Decide in M0, document the decision.
  Either way: eval's own `criteria.ts` duplication shrinks to a thin mapping —
  delete what verify now owns.
- `unverifiable` propagates into scorecards as its own count, never a pass.

### M2 — cost, variance, hardening
- Cost column: for executors that emit a transcript/usage artifact (configurable
  `usageFile` glob per executor), parse via opt's copied estimator/price modules
  (`sync-with`); otherwise `cost: null` honestly.
- `--runs N`: median + spread; per-criterion pass rates across runs (flaky
  executors become visible — that's a feature, surface it).
- Sandbox guarantees (tests, not promises): seed files materialized fresh per run;
  executor cwd = sandbox; an executor writing outside its sandbox fails that run
  with a clear error (already claimed — verify with a hostile executor fixture);
  sandboxes deleted on success, kept on failure or `--keep-sandboxes`, path
  printed.
- Timeout per executor-run → status `timeout`, run counts as fail, harness
  continues with remaining runs/executors.

### M3 — reporting + release
- `report --format md`: benchmark-thread-ready table (executor / pass rate / cost /
  median time), golden-file tested.
- `report --format html`: self-contained, inline SVG bars, same standards as opt's
  report (escape everything, no network, dark/light). Screenshot-composed.
- `compare a.json b.json`: per-executor and per-criterion deltas, flags criteria
  where executors diverge (the interesting content).
- README rewrite around the "same task, N executors, receipts" story + a worked
  example spec that runs with mocks only (no API keys needed to try it).
  CHANGELOG, bump, tag.

## 4. Testing plan (beyond existing 72)

- Mock-only e2e: spec with mock-pass + mock-fail → pass rates 1.0/0.0, stable JSON
  across two runs (injected clock; durations zeroed for comparison).
- Sandbox escape: executor fixture that writes `../outside.txt` → run fails,
  parent dir clean (assert file absent).
- Placeholder injection: prompt with `"; rm -rf` substituted safely via argv array
  (assert it arrives as one argument to the executor).
- Variance: mock configured to alternate pass/fail across runs → passRate 0.5,
  per-criterion rates correct.
- Timeout: never-exiting executor bounded; other executors still complete.
- Reports: golden md + html; hostile executor output escaped in HTML.
- No network in the harness itself, ever (executors may do what they want inside
  their sandbox — that's their business).

## 5. Acceptance criteria

- Mock-only spec runs green out of the box: `ruah eval run examples/mock.json`.
- Verify-judged criteria produce identical statuses to running ruah-verify
  directly against the final sandbox (parity test).
- `compare` on two scorecards flags a diverging criterion.
- Works via `ruah eval …` and standalone. Verify green. Deps: possibly
  schema+verify as peers — justified in README, nothing else.

## 6. Demo asset (required — `files/demos/eval/`)

The monthly benchmark table: same task across N real executors — pass rate, cost,
median time — as the HTML screenshot + the md table pasted in a thread. README
documents the monthly loop and how to add an executor in 3 lines of spec.

## 7. Don'ts

- No LLM-as-judge in v1 — deterministic criteria are the differentiator.
- No hosted leaderboard, no result uploading, no telemetry.
- Don't bake in specific vendors: an executor is a command line, full stop.
