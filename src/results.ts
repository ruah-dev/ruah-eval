/**
 * Result shapes — the portable JSON produced by `ruah-eval run` and
 * consumed by `scorecard` and `compare`.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Trace } from "@ruah-dev/schema";
import type { CriterionOutcome } from "./criteria.js";
import { UserError } from "./errors.js";
import type { FileDigest } from "./sandbox.js";
import type { ExecutorType } from "./spec.js";

/** Version of the results document shape. */
export const RESULTS_VERSION = 1;

/** One executor run. */
export interface RunRecord {
	/** 1-based run index. */
	run: number;
	/** Executor exit code (null when the spawn itself failed). */
	exitCode: number | null;
	/** Wall-clock executor duration in milliseconds. */
	durationMs: number;
	/** Captured stdout (capped). */
	stdout: string;
	/** Captured stderr (capped). */
	stderr: string;
	/** sha256 over stdout + post-run sandbox file manifest. */
	outputSha256: string;
	/** Post-run sandbox file manifest. */
	files: FileDigest[];
	/** Estimated prompt tokens (chars/4). */
	tokensIn: number;
	/** Estimated output tokens (chars/4). */
	tokensOut: number;
	/** Estimated USD cost (null without .ruah/opt.json prices). */
	estCostUsd: number | null;
	/** Criteria passed in this run. */
	passed: number;
	/** Criteria evaluated in this run. */
	total: number;
	/** Per-criterion outcomes. */
	criteria: CriterionOutcome[];
	/** Spawn-level executor failure, if any. */
	executorError?: string;
	/** Sandbox path — present only with keepSandboxes. */
	sandboxDir?: string;
	/** Canonical schema trace for this run. */
	trace: Trace;
}

/** Aggregated pass rate for one criterion across runs. */
export interface PerCriterionScore {
	id: string;
	description?: string;
	passed: number;
	runs: number;
	passRate: number;
}

/** Aggregated score for one executor. */
export interface Scorecard {
	executor: string;
	type: string;
	/** Criterion passes summed across runs. */
	passed: number;
	/** Criterion evaluations summed across runs (criteria × runs). */
	total: number;
	/** passed / total. */
	passRate: number;
	/** Mean duration per run in milliseconds. */
	durationMs: number;
	/** Mean estimated USD cost per run (null when unknown). */
	estCostUsd: number | null;
	/** Output-sha equality across runs (null when runs < 2). */
	deterministic: boolean | null;
	/** Per-criterion pass rates. */
	perCriterion: PerCriterionScore[];
}

/** All runs + scorecard for one executor. */
export interface ExecutorResult {
	executor: string;
	type: ExecutorType;
	scorecard: Scorecard;
	runs: RunRecord[];
}

/** Portable results document. */
export interface EvalResults {
	resultsVersion: number;
	evalName: string;
	createdAt: string;
	runsPerExecutor: number;
	criteriaCount: number;
	executors: ExecutorResult[];
}

/** Load a results JSON file produced by `ruah-eval run`. Throws UserError. */
export function loadResults(file: string, cwd = process.cwd()): EvalResults {
	const path = resolve(cwd, file);
	let raw: string;
	try {
		raw = readFileSync(path, "utf-8");
	} catch {
		throw new UserError(`cannot read results file: ${file}`);
	}
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch (err) {
		const detail = err instanceof Error ? err.message : String(err);
		throw new UserError(`invalid JSON in ${file}: ${detail}`);
	}
	if (
		typeof value !== "object" ||
		value === null ||
		Array.isArray(value) ||
		typeof (value as { resultsVersion?: unknown }).resultsVersion !==
			"number" ||
		typeof (value as { evalName?: unknown }).evalName !== "string" ||
		!Array.isArray((value as { executors?: unknown }).executors)
	) {
		throw new UserError(
			`${file} is not a ruah-eval results file (expected resultsVersion, evalName, executors)`,
		);
	}
	return value as EvalResults;
}
