import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EvalResults, RunRecord, Scorecard } from "../src/results.js";
import {
	buildScorecard,
	collectScorecards,
	compareScorecards,
} from "../src/score.js";

function makeRun(
	run: number,
	outcomes: Record<string, boolean>,
	options: { sha?: string; durationMs?: number; cost?: number | null } = {},
): RunRecord {
	const criteria = Object.entries(outcomes).map(([id, passed]) => ({
		id,
		passed,
	}));
	return {
		run,
		exitCode: 0,
		durationMs: options.durationMs ?? 10,
		stdout: "",
		stderr: "",
		outputSha256: options.sha ?? "abc",
		files: [],
		tokensIn: 4,
		tokensOut: 4,
		estCostUsd: options.cost ?? null,
		passed: criteria.filter((c) => c.passed).length,
		total: criteria.length,
		criteria,
		trace: { traceId: `t${run}`, spans: [] },
	};
}

function makeCard(
	executor: string,
	passRate: number,
	durationMs = 10,
	estCostUsd: number | null = null,
): Scorecard {
	return {
		executor,
		type: "mock",
		passed: Math.round(passRate * 10),
		total: 10,
		passRate,
		durationMs,
		estCostUsd,
		deterministic: null,
		perCriterion: [],
	};
}

describe("buildScorecard", () => {
	it("aggregates pass counts and pass rate across runs", () => {
		const runs = [
			makeRun(1, { a: true, b: true, c: false }),
			makeRun(2, { a: true, b: false, c: false }),
		];
		const card = buildScorecard("ex", "mock", runs);
		assert.equal(card.passed, 3);
		assert.equal(card.total, 6);
		assert.equal(card.passRate, 0.5);
	});

	it("computes the mean duration and mean cost", () => {
		const runs = [
			makeRun(1, { a: true }, { durationMs: 10, cost: 0.002 }),
			makeRun(2, { a: true }, { durationMs: 30, cost: 0.004 }),
		];
		const card = buildScorecard("ex", "mock", runs);
		assert.equal(card.durationMs, 20);
		assert.equal(card.estCostUsd, 0.003);
	});

	it("computes per-criterion pass rates", () => {
		const runs = [
			makeRun(1, { a: true, b: false }),
			makeRun(2, { a: true, b: true }),
		];
		const card = buildScorecard("ex", "mock", runs);
		const a = card.perCriterion.find((p) => p.id === "a");
		const b = card.perCriterion.find((p) => p.id === "b");
		assert.equal(a?.passRate, 1);
		assert.equal(a?.passed, 2);
		assert.equal(b?.passRate, 0.5);
		assert.equal(b?.runs, 2);
	});

	it("derives determinism from output sha equality", () => {
		const same = buildScorecard("ex", "mock", [
			makeRun(1, { a: true }, { sha: "s1" }),
			makeRun(2, { a: true }, { sha: "s1" }),
		]);
		const different = buildScorecard("ex", "mock", [
			makeRun(1, { a: true }, { sha: "s1" }),
			makeRun(2, { a: true }, { sha: "s2" }),
		]);
		const single = buildScorecard("ex", "mock", [makeRun(1, { a: true })]);
		assert.equal(same.deterministic, true);
		assert.equal(different.deterministic, false);
		assert.equal(single.deterministic, null);
	});
});

describe("compareScorecards", () => {
	it("ranks by pass rate first", () => {
		const comparison = compareScorecards([
			makeCard("slow-but-right", 1, 500),
			makeCard("fast-but-wrong", 0.5, 1),
		]);
		assert.equal(comparison.winner, "slow-but-right");
		assert.equal(comparison.reason, "highest pass rate");
		assert.equal(comparison.ranking[1].executor, "fast-but-wrong");
	});

	it("breaks pass-rate ties by mean duration", () => {
		const comparison = compareScorecards([
			makeCard("slow", 1, 100),
			makeCard("fast", 1, 5),
		]);
		assert.equal(comparison.winner, "fast");
		assert.equal(comparison.reason, "tied pass rate; fastest");
	});

	it("breaks duration ties by cost, unknown cost last", () => {
		const comparison = compareScorecards([
			makeCard("pricey", 1, 10, 0.5),
			makeCard("cheap", 1, 10, 0.001),
			makeCard("mystery", 1, 10, null),
		]);
		assert.equal(comparison.winner, "cheap");
		assert.equal(comparison.ranking[2].executor, "mystery");
	});

	it("handles the empty case", () => {
		const comparison = compareScorecards([]);
		assert.equal(comparison.winner, null);
		assert.equal(comparison.reason, null);
		assert.deepEqual(comparison.ranking, []);
	});
});

describe("collectScorecards", () => {
	function makeResults(evalName: string, executors: string[]): EvalResults {
		return {
			resultsVersion: 1,
			evalName,
			createdAt: "2026-06-12T00:00:00.000Z",
			runsPerExecutor: 1,
			criteriaCount: 1,
			executors: executors.map((name) => ({
				executor: name,
				type: "mock" as const,
				scorecard: makeCard(name, 1),
				runs: [],
			})),
		};
	}

	it("keeps plain labels for a single results document", () => {
		const { evalNames, cards } = collectScorecards([
			makeResults("e1", ["a", "b"]),
		]);
		assert.deepEqual(evalNames, ["e1"]);
		assert.deepEqual(
			cards.map((c) => c.executor),
			["a", "b"],
		);
	});

	it("prefixes labels and de-duplicates across documents", () => {
		const { cards } = collectScorecards([
			makeResults("e1", ["a"]),
			makeResults("e1", ["a"]),
			makeResults("e2", ["a"]),
		]);
		assert.deepEqual(
			cards.map((c) => c.executor),
			["e1:a", "e1:a#2", "e2:a"],
		);
	});
});
