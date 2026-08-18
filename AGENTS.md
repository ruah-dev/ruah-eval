# AGENTS.md

## Project: @ruah-dev/eval

Workflow-level eval harness for the ruah ecosystem. Runs the same task across executors (cli | script | mock) in fresh temp sandboxes, scores acceptance criteria (command | file_exists | output_regex | json_valid), estimates tokens/cost, checks determinism, and renders scorecards/comparisons.

## Quality Gates

All changes must pass these checks before commit:

### Lint & format
1. `npm run format` (biome check --write)
2. `npm run lint` (biome check)

### Types & tests
1. `npm run build`
2. `npm run typecheck`
3. `npm test` (compiles TS tests via tsconfig.test.json, runs node:test)

## Coding Standards

- **Zero runtime dependencies.** Node built-ins only. Dev deps are fine.
- TypeScript `strict: true`; code must pass `tsc --noEmit`.
- Tests use the built-in `node:test` runner — no test frameworks.
- Tests must use temp dirs (`fs.mkdtemp`) — never write into the package folder or a real `.ruah/`.
- Conventional commits (feat:, fix:, docs:, etc.).
- No hardcoded secrets — grep for sk_live, AKIA, password= before commit.

## Eval-Specific Rules

- **Canonical types come from `@ruah-dev/schema`** (type-only imports). Never redefine `Workflow`, `Task`, `Claim`, `Artifact`, `Trace`, `Policy` locally.
- **Sandbox isolation is a contract.** Every path written during a run must go through `resolveInside()`. Any new write path needs a traversal test in `test/runner.test.ts`.
- **Standalone first.** Never import another ruah tool package. Composition happens through files (`.ruah/opt.json` prices) and must degrade gracefully when absent.
- **Results are portable.** Bump `RESULTS_VERSION` when the results document shape changes; `scorecard`/`compare` must keep reading the documented shape.
- **Mock executors stay deterministic** (except the explicitly non-deterministic `random` transform) so the pipeline remains testable without API keys.
- The CLI must keep the contract: `--help`/`-h`/`--version` exit 0; every command supports `--json`; exit codes 0/1/2.
