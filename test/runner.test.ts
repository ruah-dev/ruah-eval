import assert from "node:assert/strict";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { UserError } from "../src/errors.js";
import { runEval } from "../src/runner.js";
import type { EvalSpec } from "../src/spec.js";

const isWindows = process.platform === "win32";

function baseSpec(overrides: Partial<EvalSpec> = {}): EvalSpec {
	return {
		name: "test-eval",
		task: { prompt: "hello ruah" },
		executors: [{ name: "mock-echo", type: "mock", command: "echo" }],
		criteria: [
			{ id: "echoes", check: { type: "output_regex", pattern: "hello" } },
		],
		...overrides,
	};
}

describe("runEval — mock pipeline", () => {
	let dir: string;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "ruah-eval-runner-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("runs the full mock json-apply pipeline end to end", async () => {
		const prompt = JSON.stringify({
			files: { "out/result.json": '{"ok":true}' },
			output: "done writing files",
		});
		const spec = baseSpec({
			task: { prompt, files: { "seed.txt": "seeded" } },
			executors: [{ name: "mock-apply", type: "mock", command: "json-apply" }],
			criteria: [
				{
					id: "wrote",
					check: { type: "file_exists", path: "out/result.json" },
				},
				{
					id: "valid-json",
					check: { type: "json_valid", path: "out/result.json" },
				},
				{ id: "announced", check: { type: "output_regex", pattern: "done" } },
				{ id: "seeded", check: { type: "file_exists", path: "seed.txt" } },
			],
		});
		const results = await runEval(spec, { cwd: dir });

		assert.equal(results.resultsVersion, 1);
		assert.equal(results.evalName, "test-eval");
		assert.equal(results.executors.length, 1);

		const executor = results.executors[0];
		assert.equal(executor.scorecard.passed, 4);
		assert.equal(executor.scorecard.total, 4);
		assert.equal(executor.scorecard.passRate, 1);

		const run = executor.runs[0];
		assert.equal(run.exitCode, 0);
		assert.ok(run.durationMs >= 0);
		assert.equal(run.outputSha256.length, 64);
		assert.ok(run.tokensIn > 0);
		assert.ok(run.tokensOut > 0);
		assert.equal(run.estCostUsd, null);
		assert.ok(run.files.some((f) => f.path === "out/result.json"));
		assert.ok(run.files.some((f) => f.path === "seed.txt"));

		// schema-typed trace
		assert.equal(run.trace.taskName, "test-eval");
		assert.equal(run.trace.executor, "mock-apply");
		assert.equal(run.trace.spans.length, 1);
		assert.equal(run.trace.spans[0].status, "ok");
		assert.equal(run.trace.totals?.tokensIn, run.tokensIn);
	});

	it("reports per-criterion failures without failing the eval", async () => {
		const spec = baseSpec({
			criteria: [
				{ id: "yes", check: { type: "output_regex", pattern: "hello" } },
				{ id: "no", check: { type: "output_regex", pattern: "ZZZ_NOPE" } },
			],
		});
		const results = await runEval(spec, { cwd: dir });
		const card = results.executors[0].scorecard;
		assert.equal(card.passed, 1);
		assert.equal(card.total, 2);
		assert.equal(card.passRate, 0.5);
		const failed = results.executors[0].runs[0].criteria.find(
			(c) => c.id === "no",
		);
		assert.equal(failed?.passed, false);
		assert.ok(failed?.detail);
	});

	it("marks deterministic executors across runs > 1", async () => {
		const results = await runEval(baseSpec({ runs: 3 }), { cwd: dir });
		assert.equal(results.runsPerExecutor, 3);
		assert.equal(results.executors[0].runs.length, 3);
		assert.equal(results.executors[0].scorecard.deterministic, true);
	});

	it("detects non-deterministic executors via output sha", async () => {
		const spec = baseSpec({
			runs: 3,
			executors: [{ name: "mock-random", type: "mock", command: "random" }],
		});
		const results = await runEval(spec, { cwd: dir });
		assert.equal(results.executors[0].scorecard.deterministic, false);
		const shas = new Set(results.executors[0].runs.map((r) => r.outputSha256));
		assert.ok(shas.size > 1);
	});

	it("reports deterministic as null for a single run", async () => {
		const results = await runEval(baseSpec(), { cwd: dir });
		assert.equal(results.executors[0].scorecard.deterministic, null);
	});

	it("rejects seed files that escape the sandbox", async () => {
		const spec = baseSpec({
			task: { prompt: "x", files: { "../escape.txt": "evil" } },
		});
		await assert.rejects(runEval(spec, { cwd: dir }), UserError);
	});

	it("blocks mock json-apply writes outside the sandbox", async () => {
		const prompt = JSON.stringify({ files: { "../evil.txt": "x" } });
		const spec = baseSpec({
			task: { prompt },
			executors: [{ name: "mock-apply", type: "mock", command: "json-apply" }],
			criteria: [{ id: "any", check: { type: "json_valid" } }],
		});
		const results = await runEval(spec, { cwd: dir, keepSandboxes: true });
		const run = results.executors[0].runs[0];
		try {
			assert.equal(run.exitCode, 1);
			assert.ok(run.stderr.includes("escapes sandbox"));
			assert.ok(run.sandboxDir);
			const escaped = join(run.sandboxDir ?? "", "..", "evil.txt");
			assert.equal(existsSync(escaped), false);
		} finally {
			if (run.sandboxDir) {
				rmSync(join(run.sandboxDir, ".."), { recursive: true, force: true });
			}
		}
	});

	it("runs script executors with the prompt on stdin", {
		skip: isWindows,
	}, async () => {
		const specDir = join(dir, "scripts");
		mkdirSync(specDir, { recursive: true });
		writeFileSync(
			join(specDir, "upper.sh"),
			"#!/bin/sh\ntr '[:lower:]' '[:upper:]'\n",
		);
		const spec = baseSpec({
			executors: [{ name: "sh-upper", type: "script", command: "upper.sh" }],
			criteria: [
				{ id: "upper", check: { type: "output_regex", pattern: "HELLO RUAH" } },
			],
		});
		const results = await runEval(spec, { cwd: dir, specDir });
		assert.equal(results.executors[0].scorecard.passRate, 1);
	});

	it("runs cli executors with env + stdin prompt delivery", async () => {
		const spec = baseSpec({
			executors: [
				{
					name: "node-env",
					type: "cli",
					command: process.execPath,
					args: [
						"-e",
						"console.log((process.env.RUAH_EVAL_PROMPT || '').toUpperCase())",
					],
				},
			],
			criteria: [
				{ id: "upper", check: { type: "output_regex", pattern: "HELLO RUAH" } },
			],
		});
		const results = await runEval(spec, { cwd: dir });
		assert.equal(results.executors[0].scorecard.passRate, 1);
	});

	it("estimates cost from .ruah/opt.json prices when present", async () => {
		mkdirSync(join(dir, ".ruah"), { recursive: true });
		writeFileSync(
			join(dir, ".ruah", "opt.json"),
			JSON.stringify({
				prices: { default: { inputPer1M: 1_000_000, outputPer1M: 1_000_000 } },
			}),
		);
		const results = await runEval(baseSpec(), { cwd: dir });
		const run = results.executors[0].runs[0];
		// rates of $1M per 1M tokens → $1 per token
		assert.equal(run.estCostUsd, run.tokensIn + run.tokensOut);
		assert.ok(results.executors[0].scorecard.estCostUsd !== null);
		assert.equal(run.trace.totals?.costUsd, run.estCostUsd);
	});

	it("leaves estCostUsd null without prices", async () => {
		const results = await runEval(baseSpec(), { cwd: dir });
		assert.equal(results.executors[0].runs[0].estCostUsd, null);
		assert.equal(results.executors[0].scorecard.estCostUsd, null);
	});
});
