# @ruah-dev/eval

> **Same task — which executor wins, and what did it cost?**

One task. N executors. Deterministic criteria as the judge. A scorecard with
pass rate, cost, and wall time. That is the whole product. It is not a
multi-task benchmark platform.

Works standalone — no other ruah tool required. Criteria are verify-shaped
(same names, judged in-process). There is no `@ruah-dev/verify` dependency.

```bash
npm i -g @ruah-dev/cli @ruah-dev/eval
ruah eval init
ruah eval run .ruah/evals/sample-eval.json --json
ruah eval report results.json --format html --out scorecard.html
# or: ruah-eval run … --json
```

Requires Node.js >= 18. **Zero runtime dependencies.** Peer: `@ruah-dev/schema`.
Install `@ruah-dev/cli` alongside for the `ruah eval` front door; the standalone
`ruah-eval` binary works without it.

## What it is

`ruah-eval` is a micro-benchmark harness. You describe **one task** (prompt + optional sandbox seed files), a list of **executors** to run it on (any CLI agent, a local script, or a built-in deterministic mock), and **acceptance criteria** (shell commands, file existence, output regexes, JSON validity, `unverifiable`). The harness then:

1. Creates a fresh temp **sandbox** per run (executors can never write outside it)
2. Runs each executor on the task, capturing output, exit code, and duration
3. Scores every criterion against the output and the post-run sandbox
4. Estimates tokens (chars/4) and cost (when `.ruah/opt.json` declares prices)
5. Checks **determinism** across repeated runs (output sha equality)
6. Emits a portable JSON results document plus markdown scorecards and comparisons

## Why

The orchestrator (`@ruah-dev/orch`) already abstracts executors — but which executor should run which task? An eval harness answers that with data: pass rate, speed, cost, and determinism per executor, on *your* tasks, with *your* acceptance criteria. It also catches regressions: re-run the same eval after an executor/model upgrade and `compare` the results files.

## Install

```bash
npm i -g @ruah-dev/cli @ruah-dev/eval
ruah eval --help
```

Requires Node.js >= 18. Script executors and `command` criteria use `/bin/sh` (POSIX).

## Quickstart (2 minutes, no API keys)

```bash
# 1. Write a runnable sample eval (two mock executors that score differently)
ruah-eval init
# Wrote sample eval spec: .ruah/evals/sample-eval.json

# 2. Run it
ruah-eval run .ruah/evals/sample-eval.json --out results.json

# 3. Compare executors
ruah-eval compare results.json
```

The run prints a markdown scorecard like:

```markdown
# ruah-eval scorecard — sample-shout-eval

| executor | type | pass rate | passed | avg duration (ms) | est. cost/run | deterministic |
| --- | --- | --- | --- | --- | --- | --- |
| mock-upper | mock | 100% | 6/6 | 0.07 | — | yes |
| mock-echo | mock | 66.7% | 4/6 | 0.04 | — | yes |

## Per-criterion

| criterion | mock-upper | mock-echo |
| --- | --- | --- |
| shouts | 2/2 | 0/2 |
| seed-intact | 2/2 | 2/2 |
| sandbox-cmd | 2/2 | 2/2 |
```

Every command supports `--json` (pure machine-readable JSON on stdout, human logs on stderr):

```bash
ruah-eval compare results.json --json
```

```json
{
  "ok": true,
  "evalNames": ["sample-shout-eval"],
  "winner": "mock-upper",
  "reason": "highest pass rate",
  "ranking": [
    {
      "executor": "mock-upper",
      "type": "mock",
      "passed": 6,
      "total": 6,
      "passRate": 1,
      "durationMs": 0.07,
      "estCostUsd": null,
      "deterministic": true,
      "perCriterion": [
        { "id": "shouts", "passed": 2, "runs": 2, "passRate": 1 }
      ]
    }
  ]
}
```

## The eval spec

```jsonc
{
  "name": "refactor-eval",
  "runs": 3,                              // >1 enables the determinism check
  "task": {
    "prompt": "Uppercase whatever you receive.",
    "files": {                            // seeded into the sandbox before each run
      "src/input.txt": "hello"
    }
  },
  "executors": [
    // Built-in deterministic mocks — test the pipeline without API keys:
    // echo | upper | reverse | json-apply | random
    { "name": "mock-upper", "type": "mock", "command": "upper" },

    // Local script, run via /bin/sh with the prompt on stdin
    { "name": "my-script", "type": "script", "command": "./agents/run.sh" },

    // Any CLI agent. "{prompt}" in args is substituted; without a
    // placeholder the prompt is piped via stdin. The prompt is also in
    // $RUAH_EVAL_PROMPT and the sandbox path in $RUAH_EVAL_SANDBOX.
    { "name": "claude-code", "type": "cli", "command": "claude", "args": ["-p", "{prompt}"] }
  ],
  "criteria": [
    { "id": "tests-pass", "description": "Project tests pass",
      "check": { "type": "command", "command": "npm test" } },
    { "id": "wrote-file",
      "check": { "type": "file_exists", "path": "src/output.txt" } },
    { "id": "shouted",
      "check": { "type": "output_regex", "pattern": "HELLO", "flags": "m" } },
    { "id": "valid-report",
      "check": { "type": "json_valid", "path": "report.json" } }
  ]
}
```

Criterion checks:

| type | passes when |
| --- | --- |
| `command` | shell command exits 0 **inside the sandbox** (`$RUAH_EVAL_OUTPUT_FILE` points at captured stdout) |
| `file_exists` | `path` exists in the sandbox after the run |
| `output_regex` | `pattern` matches executor stdout |
| `json_valid` | sandbox file at `path` (or stdout when omitted) parses as JSON |

## Cost estimates

Tokens are estimated as `chars / 4`. Cost estimates switch on when `.ruah/opt.json` (the `ruah-opt` config, read from your project root) declares prices — this is file-level composition, never a package dependency:

```json
{
  "prices": {
    "default":     { "inputPer1M": 3,  "outputPer1M": 15 },
    "claude-code": { "inputPer1M": 3,  "outputPer1M": 15 },
    "aider":       { "inputPer1M": 0.8, "outputPer1M": 4 }
  }
}
```

Without the file, `estCostUsd` is `null` — everything else works the same.

## CLI reference

```
ruah-eval init [--out <file>] [--force] [--json]
ruah-eval run <eval.json> [--runs <n>] [--out <results.json>] [--keep-sandboxes] [--json]
ruah-eval scorecard <results.json> [--json]
ruah-eval compare <results.json...> [--json]
ruah-eval --help | --version
```

Exit codes: `0` success, `1` user error, `2` internal error.

## Library API

```ts
import { loadSpec, runEval, compareScorecards, renderScorecardMarkdown } from "@ruah-dev/eval";

const spec = loadSpec("./eval.json");
const results = await runEval(spec, { runs: 3 });
console.log(renderScorecardMarkdown(results));
```

Each run carries a canonical `Trace` (from [`@ruah-dev/schema`](https://github.com/ruah-dev/ruah-schema)) with tokens, duration, and cost — ready to feed into other ruah tools. `toTask(spec, executor)` maps an eval onto a canonical `Task`.

## Zero runtime dependencies

`@ruah-dev/eval` ships with **zero runtime dependencies** — Node.js built-ins only. `@ruah-dev/schema` is used via type-only imports (erased at compile time) and declared as a peer dependency for type consumers.

## What v0.1 does NOT do

- **No built-in LLM calls.** It runs executors you point it at (CLIs, scripts, mocks); it never talks to a model API itself.
- **No real token counting.** Tokens are estimated as chars/4; real counts belong to traces emitted by executors/`ruah-obs`.
- **No parallel execution.** Runs are sequential for stable timing comparisons.
- **No git-aware diff scoring or code-quality metrics** — criteria are commands/files/regex/JSON only.
- **No Windows shell support** for `script` executors and `command` criteria (POSIX `/bin/sh` required; `mock` and `cli` types work everywhere).
- **No history/storage backend.** Results are plain JSON files you keep wherever you like.

## Sandbox guarantees

- Every run gets a fresh temp directory under the OS temp root; it is deleted afterwards (keep it with `--keep-sandboxes`).
- Seed file paths and mock file writes that escape the sandbox (`../`, absolute paths) are rejected.
- The harness writes only: sandboxes (temp), `--out` files you name, and `.ruah/evals/` on `init`. Nothing else.

## Links

- Website: [ruah.sh](https://ruah.sh)
- Organization: [github.com/ruah-dev](https://github.com/ruah-dev)
- Canonical schemas: [`@ruah-dev/schema`](https://github.com/ruah-dev/ruah-schema)
- Orchestrator: [`@ruah-dev/orch`](https://github.com/ruah-dev/ruah-orch)

## License

[MIT](LICENSE)
