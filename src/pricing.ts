/**
 * Token + cost estimation. Tokens are estimated as chars/4. Cost estimates
 * activate when `.ruah/opt.json` (the ruah-opt config) declares prices —
 * the dependency is on the file, never on the ruah-opt package.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** USD prices per million tokens for one executor/model. */
export interface PriceEntry {
	inputPer1M?: number;
	outputPer1M?: number;
}

/** Executor/model name → prices. The "default" entry is the fallback. */
export type PriceTable = Record<string, PriceEntry>;

/**
 * Read `.ruah/opt.json` from the consumer's project root and return its
 * `prices` table, or null when the file or table is absent. Never throws.
 */
export function loadPrices(cwd: string): PriceTable | null {
	try {
		const raw = readFileSync(join(cwd, ".ruah", "opt.json"), "utf-8");
		const parsed = JSON.parse(raw) as { prices?: unknown };
		if (
			parsed &&
			typeof parsed === "object" &&
			parsed.prices &&
			typeof parsed.prices === "object" &&
			!Array.isArray(parsed.prices)
		) {
			return parsed.prices as PriceTable;
		}
		return null;
	} catch {
		return null;
	}
}

/** Rough token estimate: ceil(chars / 4). */
export function estimateTokens(text: string): number {
	if (text.length === 0) {
		return 0;
	}
	return Math.ceil(text.length / 4);
}

/**
 * Estimate USD cost for a run. Looks up the executor name in the price
 * table, falling back to "default". Returns null when no prices apply.
 */
export function estimateCostUsd(
	prices: PriceTable | null,
	executorName: string,
	tokensIn: number,
	tokensOut: number,
): number | null {
	if (!prices) {
		return null;
	}
	const entry = prices[executorName] ?? prices.default;
	if (!entry || typeof entry !== "object") {
		return null;
	}
	const inRate = typeof entry.inputPer1M === "number" ? entry.inputPer1M : 0;
	const outRate = typeof entry.outputPer1M === "number" ? entry.outputPer1M : 0;
	if (inRate === 0 && outRate === 0) {
		return null;
	}
	return (tokensIn / 1_000_000) * inRate + (tokensOut / 1_000_000) * outRate;
}
