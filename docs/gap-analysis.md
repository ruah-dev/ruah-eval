# ruah-eval M0 gap analysis (2026-08-18)

Engine exists (72 tests): sandbox, mocks, `--runs`, scorecards, compare.

| Item | Status |
|---|---|
| mock / cli / script executors | exists |
| `--runs N`, median-ish duration, determinism via sha | exists |
| Sandbox escape rejected | exists |
| Criteria: command, file_exists, output_regex, json_valid | existed |
| Verify-shaped criteria (`cmd`, file_matches, file_absent, unverifiable) | **added** — no `@ruah-dev/verify` import (zero-dep). Same check names, evaluated in-process against the sandbox. |
| `unverifiable` never a pass | **added** |
| `report --format md\|html` | **added** (md already lived as `scorecard`) |
| Cost via opt estimator | exists (`pricing.ts` + `.ruah/opt.json`) — not a copy of opt's Claude adapter |

Decision: do **not** peer-depend on `@ruah-dev/verify`. Eval judges the sandbox after a run; verify judges a repo. Shared *names*, separate runners. Documented here and in the README.
