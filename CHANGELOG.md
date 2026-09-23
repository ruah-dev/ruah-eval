# Changelog

All notable changes to `@ruah-dev/eval` are documented here.

## Unreleased

## 0.1.1 — 2026-08-19

- Drop `@ruah-dev/cli` runtime dependency and postinstall hook. The engine
  has zero runtime deps; install `@ruah-dev/cli` separately for `ruah eval`.
- README, PLAN, and `--help` lead with “Same task — which executor wins, and
  what did it cost?” Eval stays micro. CLI test locks the question.

- Verify-shaped criteria: `cmd` alias, `file_absent`, `file_matches`, `unverifiable`
  (never a pass). No `@ruah-dev/verify` dependency — same names, sandbox judge.
- `ruah-eval report --format md|html` (html is offline, no CDN).

## 0.1.0 — 2026-06-12

Initial release.

- Eval spec (`{ name, task, executors, criteria, runs?, timeoutMs? }`) with full validation and helpful error paths
- Three executor types: `cli` (any binary; `{prompt}` arg substitution or stdin), `script` (local script via /bin/sh, prompt on stdin), and `mock` (built-in deterministic transforms: echo, upper, reverse, json-apply, random — testable without API keys)
- Fresh temp sandbox per run with seed files; traversal-proof path resolution (no run can write outside its sandbox)
- Four criterion checks: `command` (runs inside the sandbox, sees `$RUAH_EVAL_OUTPUT_FILE`), `file_exists`, `output_regex`, `json_valid`
- Per-run measurements: duration, estimated tokens (chars/4), estimated USD cost when `.ruah/opt.json` declares prices (graceful null otherwise)
- Determinism check across `runs > 1` via sha256 over stdout + post-run sandbox file manifest
- Scorecards: `{ passed/total, passRate, durationMs, estCostUsd, deterministic, perCriterion[] }`; ranked comparisons (pass rate → duration → cost) with winner + reason
- Portable JSON results (`resultsVersion: 1`) and markdown scorecard/comparison rendering
- Canonical `Trace` per run and `toTask()` mapping via type-only imports from `@ruah-dev/schema`
- CLI `ruah-eval` with `init`, `run`, `scorecard`, `compare` — all supporting `--json`; exit codes 0/1/2
- Zero runtime dependencies
