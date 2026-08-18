# Contributing to @ruah-dev/eval

Thanks for your interest in contributing! `@ruah-dev/eval` is the eval harness of the ruah ecosystem — it decides which executor wins on which task, so correctness and sandbox safety are held to a high bar.

## Getting Started

```bash
# Clone the repo (and the schema sibling — the dev dependency is file:../ruah-schema)
git clone https://github.com/ruah-dev/ruah-schema.git
git clone https://github.com/ruah-dev/ruah-eval.git
cd ruah-schema && npm install && npm run build && cd ../ruah-eval

# Install dev dependencies
npm install

# Build
npm run build

# Run tests
npm test

# Typecheck
npm run typecheck

# Lint
npm run lint
```

## Project Structure

```
src/
  index.ts       Public API surface
  spec.ts        Eval spec types, validation, loadSpec, toTask
  sandbox.ts     Temp sandboxes, traversal guard, file snapshots, run digests
  mock.ts        Built-in deterministic mock transforms
  executors.ts   cli / script / mock executor runners
  criteria.ts    command / file_exists / output_regex / json_valid checks
  pricing.ts     Token estimation + .ruah/opt.json cost estimates
  runner.ts      runEval — sandboxes, runs, traces, aggregation
  results.ts     Portable results document shapes + loader
  score.ts       Scorecards, ranking, multi-document comparison
  report.ts      Markdown scorecard / comparison rendering
  init.ts        Sample eval spec
  cli.ts         CLI implementation (init / run / scorecard / compare)
  version.ts     Package version lookup
bin/
  ruah-eval.js   Thin ESM wrapper importing dist/cli.js
test/
  *.test.ts      Tests (node:test built-in runner, compiled via tsconfig.test.json)
```

## Development Guidelines

### Sandbox Safety (most important)

Every path written during a run must go through `resolveInside()` in `src/sandbox.ts`. If you add a new write path, add a traversal test proving `../` and absolute paths are rejected.

### Zero Runtime Dependencies

This is a hard constraint. The package ships with zero `dependencies` in package.json. If you need functionality that typically comes from a package, implement it with Node.js built-ins.

### Canonical Types

`Trace`, `Task`, and friends come from `@ruah-dev/schema` via **type-only imports** — never redefine them, and never add a runtime import of the schema package.

### Standalone First

Never import another ruah tool package. Composition happens through files (e.g. `.ruah/opt.json` prices) and must degrade gracefully when those files are absent.

### Results Compatibility

The results JSON is a public contract. Bump `RESULTS_VERSION` when the shape changes and keep `scorecard`/`compare` reading the documented shape.

### TypeScript Strict Mode

The codebase uses `strict: true`. All code must pass `tsc --noEmit` with no errors.

### Testing

Tests use the Node.js built-in test runner (`node:test`). No test frameworks.

```bash
# Run all tests
npm test

# Run a single test file
npx tsc -p tsconfig.test.json && node --test dist-test/test/runner.test.js
```

Tests must use temp directories (`fs.mkdtemp`) and never write into the package folder or a real `.ruah/`.

### Linting & Formatting

We use [Biome](https://biomejs.dev/):

```bash
npm run lint     # check
npm run format   # auto-fix
```

### Commit Convention

```
type(scope): description
```

Types: `feat`, `fix`, `docs`, `refactor`, `style`, `test`, `chore`

Examples:
- `feat(criteria): add file_hash check type`
- `fix(runner): cap captured stderr at 200k chars`

### Branch Strategy

Trunk-based development on `main`:

1. Fork the repo
2. Create a feature branch from `main`
3. Make your changes
4. Ensure all checks pass: `npm run build && npm run typecheck && npm run lint && npm test`
5. Open a PR against `main`

## Bug Reports

Open an issue with:
- package version (`ruah-eval --version`)
- Node.js version (`node --version`)
- OS
- The eval spec (redact prompts if needed)
- Expected vs actual behavior

## Running the CLI Locally

```bash
npm run build
node bin/ruah-eval.js --help
node bin/ruah-eval.js init
node bin/ruah-eval.js run .ruah/evals/sample-eval.json --json
```

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
