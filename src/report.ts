/**
 * Markdown rendering — scorecard tables and comparison reports.
 */

import type { EvalResults, Scorecard } from "./results.js";
import type { Comparison } from "./score.js";
import { compareScorecards } from "./score.js";

function pct(rate: number): string {
	return `${Math.round(rate * 1000) / 10}%`;
}

function fmtCost(cost: number | null): string {
	return cost === null ? "—" : `$${cost.toFixed(6)}`;
}

function fmtDeterministic(value: boolean | null): string {
	if (value === null) {
		return "n/a (1 run)";
	}
	return value ? "yes" : "no";
}

function scoreHeader(): string[] {
	return [
		"| executor | type | pass rate | passed | avg duration (ms) | est. cost/run | deterministic |",
		"| --- | --- | --- | --- | --- | --- | --- |",
	];
}

function scoreRow(card: Scorecard): string {
	return `| ${card.executor} | ${card.type} | ${pct(card.passRate)} | ${card.passed}/${card.total} | ${card.durationMs} | ${fmtCost(card.estCostUsd)} | ${fmtDeterministic(card.deterministic)} |`;
}

/** Render the full markdown scorecard for one results document. */
export function renderScorecardMarkdown(results: EvalResults): string {
	const cards = results.executors.map((e) => e.scorecard);
	const { ranking } = compareScorecards(cards);

	const lines: string[] = [
		`# ruah-eval scorecard — ${results.evalName}`,
		"",
		`- generated: ${results.createdAt}`,
		`- runs per executor: ${results.runsPerExecutor}`,
		`- criteria: ${results.criteriaCount}`,
		"",
		...scoreHeader(),
	];
	for (const card of ranking) {
		lines.push(scoreRow(card));
	}

	const criterionIds: string[] = [];
	for (const card of ranking) {
		for (const entry of card.perCriterion) {
			if (!criterionIds.includes(entry.id)) {
				criterionIds.push(entry.id);
			}
		}
	}
	if (criterionIds.length > 0) {
		lines.push("", "## Per-criterion", "");
		lines.push(`| criterion | ${ranking.map((c) => c.executor).join(" | ")} |`);
		lines.push(`| --- | ${ranking.map(() => "---").join(" | ")} |`);
		for (const id of criterionIds) {
			const cells = ranking.map((card) => {
				const entry = card.perCriterion.find((p) => p.id === id);
				return entry ? `${entry.passed}/${entry.runs}` : "—";
			});
			lines.push(`| ${id} | ${cells.join(" | ")} |`);
		}
	}

	return `${lines.join("\n")}\n`;
}

/** Render a markdown comparison report from a ranked comparison. */
export function renderComparisonMarkdown(
	comparison: Comparison,
	title: string,
): string {
	const lines: string[] = [`# ruah-eval comparison — ${title}`, ""];
	if (comparison.winner) {
		lines.push(`Winner: **${comparison.winner}** (${comparison.reason})`, "");
	} else {
		lines.push("No executors to compare.", "");
	}
	lines.push(...scoreHeader());
	for (const card of comparison.ranking) {
		lines.push(scoreRow(card));
	}
	return `${lines.join("\n")}\n`;
}
