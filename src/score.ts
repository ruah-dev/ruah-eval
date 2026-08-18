/**
 * Scoring — aggregate run records into scorecards, rank executors, and
 * merge results documents for comparison.
 */

import type {
	EvalResults,
	PerCriterionScore,
	RunRecord,
	Scorecard,
} from "./results.js";

function round(value: number, decimals: number): number {
	const factor = 10 ** decimals;
	return Math.round(value * factor) / factor;
}

/** Aggregate one executor's run records into a scorecard. */
export function buildScorecard(
	executorName: string,
	executorType: string,
	runs: RunRecord[],
): Scorecard {
	const passed = runs.reduce((sum, r) => sum + r.passed, 0);
	const total = runs.reduce((sum, r) => sum + r.total, 0);
	const passRate = total === 0 ? 0 : passed / total;
	const durationMs =
		runs.length === 0
			? 0
			: runs.reduce((sum, r) => sum + r.durationMs, 0) / runs.length;
	const costs = runs
		.map((r) => r.estCostUsd)
		.filter((c): c is number => typeof c === "number");
	const estCostUsd =
		costs.length === 0
			? null
			: costs.reduce((sum, c) => sum + c, 0) / costs.length;
	const deterministic =
		runs.length < 2
			? null
			: runs.every((r) => r.outputSha256 === runs[0].outputSha256);

	const byId = new Map<string, PerCriterionScore>();
	for (const run of runs) {
		for (const outcome of run.criteria) {
			const current = byId.get(outcome.id) ?? {
				id: outcome.id,
				description: outcome.description,
				passed: 0,
				runs: 0,
				passRate: 0,
			};
			current.runs += 1;
			if (outcome.passed) {
				current.passed += 1;
			}
			byId.set(outcome.id, current);
		}
	}
	const perCriterion = [...byId.values()].map((entry) => ({
		...entry,
		passRate: entry.runs === 0 ? 0 : round(entry.passed / entry.runs, 4),
	}));

	return {
		executor: executorName,
		type: executorType,
		passed,
		total,
		passRate: round(passRate, 4),
		durationMs: round(durationMs, 2),
		estCostUsd: estCostUsd === null ? null : round(estCostUsd, 8),
		deterministic,
		perCriterion,
	};
}

/** Ranked comparison of scorecards. */
export interface Comparison {
	/** Scorecards sorted best-first. */
	ranking: Scorecard[];
	/** Best executor name (null when no scorecards). */
	winner: string | null;
	/** Why the winner won. */
	reason: string | null;
}

/**
 * Rank scorecards: pass rate (desc), then mean duration (asc), then mean
 * cost (asc, unknown cost ranks last), then name.
 */
export function compareScorecards(cards: Scorecard[]): Comparison {
	const ranking = [...cards].sort((a, b) => {
		if (b.passRate !== a.passRate) {
			return b.passRate - a.passRate;
		}
		if (a.durationMs !== b.durationMs) {
			return a.durationMs - b.durationMs;
		}
		const aCost = a.estCostUsd ?? Number.POSITIVE_INFINITY;
		const bCost = b.estCostUsd ?? Number.POSITIVE_INFINITY;
		if (aCost !== bCost) {
			return aCost - bCost;
		}
		return a.executor.localeCompare(b.executor);
	});

	if (ranking.length === 0) {
		return { ranking, winner: null, reason: null };
	}
	const top = ranking[0];
	let reason = "highest pass rate";
	if (ranking.length > 1 && ranking[1].passRate === top.passRate) {
		reason =
			ranking[1].durationMs === top.durationMs
				? "tied pass rate and duration; lowest cost / name order"
				: "tied pass rate; fastest";
	}
	return { ranking, winner: top.executor, reason };
}

/**
 * Collect scorecards from one or more results documents. When comparing
 * multiple documents, executor labels are prefixed with the eval name and
 * de-duplicated so before/after runs of the same eval stay distinct.
 */
export function collectScorecards(results: EvalResults[]): {
	evalNames: string[];
	cards: Scorecard[];
} {
	const evalNames = [...new Set(results.map((r) => r.evalName))];
	const cards: Scorecard[] = [];
	const seen = new Set<string>();
	for (const result of results) {
		for (const executor of result.executors) {
			const base =
				results.length > 1
					? `${result.evalName}:${executor.scorecard.executor}`
					: executor.scorecard.executor;
			let label = base;
			let n = 2;
			while (seen.has(label)) {
				label = `${base}#${n}`;
				n += 1;
			}
			seen.add(label);
			cards.push({ ...executor.scorecard, executor: label });
		}
	}
	return { evalNames, cards };
}
