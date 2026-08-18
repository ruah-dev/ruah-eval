import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { EvalResults } from "../src/results.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const CLI = join(__dirname, "..", "src", "cli.js");

interface CliResult {
	status: number | null;
	stdout: string;
	stderr: string;
}

function run(args: string[], cwd: string): CliResult {
	const res = spawnSync(process.execPath, [CLI, ...args], {
		cwd,
		encoding: "utf-8",
		env: { ...process.env, NO_COLOR: "1" },
	});
	return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

describe("ruah-eval CLI", () => {
	let dir: string;

	beforeEach(() => {
		// Temp dir — never the package folder, never a real .ruah
		dir = mkdtempSync(join(tmpdir(), "ruah-eval-cli-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("--help prints usage and exits 0", () => {
		const res = run(["--help"], dir);
		assert.equal(res.status, 0);
		assert.ok(
			res.stdout.includes(
				"Same task — which executor wins, and what did it cost?",
			),
		);
		assert.ok(res.stdout.includes("init"));
		assert.ok(res.stdout.includes("run <eval.json>"));
		assert.ok(res.stdout.includes("scorecard"));
		assert.ok(res.stdout.includes("compare"));
	});

	it("README leads with the one-line question", () => {
		const readme = readFileSync(
			join(__dirname, "..", "..", "README.md"),
			"utf-8",
		);
		assert.match(
			readme,
			/\*\*Same task — which executor wins, and what did it cost\?\*\*/,
		);
		assert.match(readme, /ruah eval init/);
		assert.match(readme, /[Dd]eterministic criteria/);
	});

	it("-h prints usage and exits 0", () => {
		const res = run(["-h"], dir);
		assert.equal(res.status, 0);
		assert.ok(res.stdout.includes("Usage:"));
	});

	it("--version prints the package version and exits 0", () => {
		const res = run(["--version"], dir);
		assert.equal(res.status, 0);
		assert.match(res.stdout, /ruah-eval \d+\.\d+\.\d+/);
	});

	it("no arguments prints help and exits 0", () => {
		const res = run([], dir);
		assert.equal(res.status, 0);
		assert.ok(res.stdout.includes("Usage:"));
	});

	it("unknown command exits 1", () => {
		const res = run(["frobnicate"], dir);
		assert.equal(res.status, 1);
		assert.ok(res.stderr.includes("unknown command"));
	});

	it("unknown command with --json emits machine-readable error", () => {
		const res = run(["frobnicate", "--json"], dir);
		assert.equal(res.status, 1);
		const parsed = JSON.parse(res.stdout) as { ok: boolean; error: string };
		assert.equal(parsed.ok, false);
		assert.ok(parsed.error.includes("frobnicate"));
	});

	it("init writes the sample spec under .ruah/evals/", () => {
		const res = run(["init"], dir);
		assert.equal(res.status, 0);
		assert.ok(existsSync(join(dir, ".ruah", "evals", "sample-eval.json")));
	});

	it("init --json returns the path and spec", () => {
		const res = run(["init", "--json"], dir);
		assert.equal(res.status, 0);
		const parsed = JSON.parse(res.stdout) as {
			ok: boolean;
			path: string;
			spec: { name: string };
		};
		assert.equal(parsed.ok, true);
		assert.equal(parsed.spec.name, "sample-shout-eval");
		assert.ok(existsSync(join(dir, parsed.path)));
	});

	it("init refuses to overwrite without --force", () => {
		assert.equal(run(["init"], dir).status, 0);
		assert.equal(run(["init"], dir).status, 1);
		assert.equal(run(["init", "--force"], dir).status, 0);
	});

	it("init --out writes to a custom path", () => {
		const res = run(["init", "--out", "my-eval.json"], dir);
		assert.equal(res.status, 0);
		assert.ok(existsSync(join(dir, "my-eval.json")));
	});

	it("run executes the sample eval and emits valid results JSON", () => {
		run(["init"], dir);
		const res = run(["run", ".ruah/evals/sample-eval.json", "--json"], dir);
		assert.equal(res.status, 0);
		const results = JSON.parse(res.stdout) as EvalResults;
		assert.equal(results.resultsVersion, 1);
		assert.equal(results.evalName, "sample-shout-eval");
		assert.equal(results.runsPerExecutor, 2);
		assert.equal(results.executors.length, 2);

		const upper = results.executors.find((e) => e.executor === "mock-upper");
		const echo = results.executors.find((e) => e.executor === "mock-echo");
		assert.ok(upper && echo);
		assert.equal(upper.scorecard.passRate, 1);
		assert.ok(echo.scorecard.passRate < 1);
		assert.equal(upper.scorecard.deterministic, true);
		assert.equal(echo.scorecard.deterministic, true);
	});

	it("run --out writes a results file and scorecard renders it", () => {
		run(["init"], dir);
		const runRes = run(
			[
				"run",
				".ruah/evals/sample-eval.json",
				"--json",
				"--out",
				"results.json",
			],
			dir,
		);
		assert.equal(runRes.status, 0);
		assert.ok(existsSync(join(dir, "results.json")));

		const md = run(["scorecard", "results.json"], dir);
		assert.equal(md.status, 0);
		assert.ok(md.stdout.includes("# ruah-eval scorecard — sample-shout-eval"));
		assert.ok(md.stdout.includes("| executor |"));
		assert.ok(md.stdout.includes("mock-upper"));
		assert.ok(md.stdout.includes("## Per-criterion"));

		const html = run(
			["report", "results.json", "--format", "html", "--out", "card.html"],
			dir,
		);
		assert.equal(html.status, 0, html.stderr);
		const body = readFileSync(join(dir, "card.html"), "utf8");
		assert.match(body, /<title>/);
		assert.equal(/https?:\/\//.test(body), false);
		assert.match(body, /mock-upper/);
	});

	it("scorecard --json emits structured scorecards", () => {
		run(["init"], dir);
		run(["run", ".ruah/evals/sample-eval.json", "--out", "results.json"], dir);
		const res = run(["scorecard", "results.json", "--json"], dir);
		assert.equal(res.status, 0);
		const parsed = JSON.parse(res.stdout) as {
			ok: boolean;
			evalName: string;
			scorecards: { executor: string; passRate: number }[];
		};
		assert.equal(parsed.ok, true);
		assert.equal(parsed.evalName, "sample-shout-eval");
		assert.equal(parsed.scorecards.length, 2);
	});

	it("compare ranks executors and picks a winner", () => {
		run(["init"], dir);
		run(["run", ".ruah/evals/sample-eval.json", "--out", "results.json"], dir);
		const res = run(["compare", "results.json", "--json"], dir);
		assert.equal(res.status, 0);
		const parsed = JSON.parse(res.stdout) as {
			ok: boolean;
			winner: string;
			ranking: { executor: string }[];
		};
		assert.equal(parsed.ok, true);
		assert.equal(parsed.winner, "mock-upper");
		assert.equal(parsed.ranking[0].executor, "mock-upper");
	});

	it("compare renders human markdown with a winner line", () => {
		run(["init"], dir);
		run(["run", ".ruah/evals/sample-eval.json", "--out", "results.json"], dir);
		const res = run(["compare", "results.json"], dir);
		assert.equal(res.status, 0);
		assert.ok(res.stdout.includes("Winner: **mock-upper**"));
	});

	it("run with a missing spec exits 1", () => {
		const res = run(["run", "nope.json"], dir);
		assert.equal(res.status, 1);
		assert.ok(res.stderr.includes("cannot read eval spec"));
	});

	it("run with an invalid spec exits 1 with details", () => {
		writeFileSync(join(dir, "bad.json"), JSON.stringify({ name: "x" }));
		const res = run(["run", "bad.json", "--json"], dir);
		assert.equal(res.status, 1);
		const parsed = JSON.parse(res.stdout) as { ok: boolean; error: string };
		assert.equal(parsed.ok, false);
		assert.ok(parsed.error.includes("invalid eval spec"));
	});

	it("run rejects a non-integer --runs", () => {
		run(["init"], dir);
		const res = run(
			["run", ".ruah/evals/sample-eval.json", "--runs", "zero"],
			dir,
		);
		assert.equal(res.status, 1);
	});

	it("scorecard on a non-results file exits 1", () => {
		writeFileSync(join(dir, "junk.json"), '{"hello":"world"}');
		const res = run(["scorecard", "junk.json"], dir);
		assert.equal(res.status, 1);
		assert.ok(res.stderr.includes("not a ruah-eval results file"));
	});

	it("compare without files exits 1", () => {
		const res = run(["compare"], dir);
		assert.equal(res.status, 1);
	});
});
