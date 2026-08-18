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

function esc(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

/** Self-contained HTML scorecard. No CDN. */
export function renderScorecardHtml(results: EvalResults): string {
	const cards = results.executors.map((e) => e.scorecard);
	const { ranking } = compareScorecards(cards);
	const maxRate = Math.max(0.001, ...ranking.map((c) => c.passRate));
	const bars = ranking
		.map((c) => {
			const w = Math.max(2, Math.round((c.passRate / maxRate) * 100));
			return `<div class="bar"><span style="width:${w}%"></span><em>${esc(c.executor)} ${Math.round(c.passRate * 100)}%</em></div>`;
		})
		.join("");
	const rows = ranking
		.map(
			(c) =>
				`<tr><td>${esc(c.executor)}</td><td>${esc(c.type)}</td><td class="num">${Math.round(c.passRate * 1000) / 10}%</td><td class="num">${c.passed}/${c.total}</td><td class="num">${c.durationMs}</td><td class="num">${c.estCostUsd === null ? "—" : `$${c.estCostUsd.toFixed(4)}`}</td></tr>`,
		)
		.join("");
	return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>ruah-eval · ${esc(results.evalName)}</title>
<style>
:root{color-scheme:light dark;--bg:#f5f2eb;--ink:#1b1915;--muted:#6c675c;--card:#fff;--line:#e3ddd1;--acc:#2a6f4a}
@media (prefers-color-scheme:dark){:root{--bg:#141311;--ink:#f1ece3;--muted:#a39c90;--card:#1f1c18;--line:#3a342c;--acc:#6cbc8a}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 ui-sans-serif,system-ui,sans-serif}
main{max-width:860px;margin:0 auto;padding:2rem 1rem 4rem}
.bar{position:relative;height:1.35rem;background:var(--line);border-radius:4px;margin:0 0 .4rem;overflow:hidden}
.bar span{display:block;height:100%;background:var(--acc)}
.bar em{position:absolute;left:.5rem;top:0;font-style:normal;font-size:.8rem;line-height:1.35rem}
table{width:100%;border-collapse:collapse;font-size:.9rem}
td,th{text-align:left;padding:.4rem;border-bottom:1px solid var(--line)}
.num{text-align:right;font-variant-numeric:tabular-nums}
</style></head><body><main>
<h1>ruah-eval · ${esc(results.evalName)}</h1>
<p>${esc(results.createdAt)} · ${results.runsPerExecutor} run(s) · ${results.criteriaCount} criteria</p>
${bars}
<table><thead><tr><th>executor</th><th>type</th><th class="num">pass</th><th class="num">n</th><th class="num">ms</th><th class="num">cost</th></tr></thead><tbody>${rows}</tbody></table>
</main></body></html>
`;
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
