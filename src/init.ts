/**
 * Sample eval spec — runnable out of the box with mock executors, no API
 * keys required. The two executors intentionally score differently so the
 * comparison is meaningful on first run.
 */

import type { EvalSpec } from "./spec.js";

/** Build the sample eval spec written by `ruah-eval init`. */
export function sampleSpec(): EvalSpec {
	return {
		name: "sample-shout-eval",
		runs: 2,
		task: {
			prompt: "please say hello ruah",
			files: {
				"notes/seed.md":
					"# seed file\nThis file is seeded into the sandbox before each run.\n",
			},
		},
		executors: [
			{ name: "mock-echo", type: "mock", command: "echo" },
			{ name: "mock-upper", type: "mock", command: "upper" },
		],
		criteria: [
			{
				id: "shouts",
				description: "Output contains HELLO RUAH in capitals",
				check: { type: "output_regex", pattern: "HELLO RUAH" },
			},
			{
				id: "seed-intact",
				description: "Seeded file still exists in the sandbox",
				check: { type: "file_exists", path: "notes/seed.md" },
			},
			{
				id: "sandbox-cmd",
				description: "Shell criteria run inside the sandbox",
				check: { type: "command", command: "test -f notes/seed.md" },
			},
		],
	};
}
