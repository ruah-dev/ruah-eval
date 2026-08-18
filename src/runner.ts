/**
 * The eval runner — for each executor: create a temp sandbox, seed files,
 * run the executor, evaluate criteria, measure duration/tokens/cost, and
 * aggregate everything into a portable results document.
 */

import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Trace, TraceSpan } from "@ruah-dev/schema";
import { evaluateCriterion } from "./criteria.js";
import { executeExecutor } from "./executors.js";
import type { PriceTable } from "./pricing.js";
import { estimateCostUsd, estimateTokens, loadPrices } from "./pricing.js";
import type { EvalResults, ExecutorResult, RunRecord } from "./results.js";
import { RESULTS_VERSION } from "./results.js";
import {
	createSandbox,
	digestRun,
	seedFiles,
	snapshotFiles,
} from "./sandbox.js";
import { buildScorecard } from "./score.js";
import type { EvalSpec, ExecutorSpec } from "./spec.js";

/** Options for runEval. */
export interface RunEvalOptions {
	/** Project root for config lookup (.ruah/opt.json). Default: cwd. */
	cwd?: string;
	/** Override the spec's `runs`. */
	runs?: number;
	/** Override the spec's `timeoutMs`. */
	timeoutMs?: number;
	/** Base directory for resolving relative `script` executor paths. */
	specDir?: string;
	/** Keep run sandboxes on disk for inspection (records sandboxDir). */
	keepSandboxes?: boolean;
	/** Progress logger (human logs — the CLI sends these to stderr). */
	log?: (message: string) => void;
}

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_CAPTURE = 200_000;

interface RunContext {
	prices: PriceTable | null;
	timeoutMs: number;
	specDir?: string;
	keep: boolean;
}

/**
 * Run the eval: every executor gets `runs` fresh sandboxes, each scored
 * against all criteria. Returns the portable results document.
 */
export async function runEval(
	spec: EvalSpec,
	options: RunEvalOptions = {},
): Promise<EvalResults> {
	const cwd = options.cwd ?? process.cwd();
	const runs = options.runs ?? spec.runs ?? 1;
	const timeoutMs = options.timeoutMs ?? spec.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const log = options.log ?? (() => {});
	const ctx: RunContext = {
		prices: loadPrices(cwd),
		timeoutMs,
		specDir: options.specDir,
		keep: options.keepSandboxes === true,
	};

	const executors: ExecutorResult[] = [];
	for (const executor of spec.executors) {
		const records: RunRecord[] = [];
		for (let i = 1; i <= runs; i++) {
			log(`${executor.name}: run ${i}/${runs}`);
			const record = runOnce(spec, executor, i, ctx);
			records.push(record);
			log(
				`${executor.name}: ${record.passed}/${record.total} criteria passed in ${Math.round(record.durationMs)}ms`,
			);
		}
		executors.push({
			executor: executor.name,
			type: executor.type,
			scorecard: buildScorecard(executor.name, executor.type, records),
			runs: records,
		});
	}

	return {
		resultsVersion: RESULTS_VERSION,
		evalName: spec.name,
		createdAt: new Date().toISOString(),
		runsPerExecutor: runs,
		criteriaCount: spec.criteria.length,
		executors,
	};
}

function cap(text: string): string {
	return text.length > MAX_CAPTURE ? text.slice(0, MAX_CAPTURE) : text;
}

function runOnce(
	spec: EvalSpec,
	executor: ExecutorSpec,
	runIndex: number,
	ctx: RunContext,
): RunRecord {
	const runRoot = createSandbox("ruah-eval-");
	const sandboxDir = join(runRoot, "sandbox");
	mkdirSync(sandboxDir, { recursive: true });

	try {
		if (spec.task.files) {
			seedFiles(sandboxDir, spec.task.files);
		}

		const startedAt = new Date().toISOString();
		const execution = executeExecutor(executor, spec.task.prompt, sandboxDir, {
			timeoutMs: ctx.timeoutMs,
			specDir: ctx.specDir,
		});
		const endedAt = new Date().toISOString();

		const outputFile = join(runRoot, "output.txt");
		writeFileSync(outputFile, execution.stdout);

		const criteria = spec.criteria.map((criterion) =>
			evaluateCriterion(criterion, {
				sandboxDir,
				stdout: execution.stdout,
				outputFile,
			}),
		);
		const passed = criteria.filter((c) => c.passed).length;

		const files = snapshotFiles(sandboxDir);
		const outputSha256 = digestRun(execution.stdout, files);
		const tokensIn = estimateTokens(spec.task.prompt);
		const tokensOut = estimateTokens(execution.stdout);
		const estCost = estimateCostUsd(
			ctx.prices,
			executor.name,
			tokensIn,
			tokensOut,
		);

		const span: TraceSpan = {
			name:
				executor.type === "mock"
					? `mock:${executor.command ?? "echo"}`
					: (executor.command ?? executor.name),
			type: "command",
			startedAt,
			endedAt,
			durationMs: execution.durationMs,
			tokensIn,
			tokensOut,
			status: execution.exitCode === 0 ? "ok" : "error",
		};
		if (execution.error) {
			span.error = execution.error;
		}
		if (estCost !== null) {
			span.costUsd = estCost;
		}
		const trace: Trace = {
			traceId: randomUUID(),
			taskName: spec.name,
			executor: executor.name,
			startedAt,
			endedAt,
			spans: [span],
			totals: {
				tokensIn,
				tokensOut,
				durationMs: execution.durationMs,
				...(estCost !== null ? { costUsd: estCost } : {}),
			},
		};

		const record: RunRecord = {
			run: runIndex,
			exitCode: execution.exitCode,
			durationMs: execution.durationMs,
			stdout: cap(execution.stdout),
			stderr: cap(execution.stderr),
			outputSha256,
			files,
			tokensIn,
			tokensOut,
			estCostUsd: estCost,
			passed,
			total: spec.criteria.length,
			criteria,
			trace,
		};
		if (execution.error) {
			record.executorError = execution.error;
		}
		if (ctx.keep) {
			record.sandboxDir = sandboxDir;
		}
		return record;
	} finally {
		if (!ctx.keep) {
			rmSync(runRoot, { recursive: true, force: true });
		}
	}
}
