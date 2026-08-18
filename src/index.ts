/**
 * @ruah-dev/eval — workflow-level evals: run the same task across
 * executors/models, score on acceptance criteria, compare.
 *
 * Canonical types (Trace, Task, ...) come from `@ruah-dev/schema` via
 * type-only imports — the published package has zero runtime dependencies.
 */

export {
	type CriterionContext,
	type CriterionOutcome,
	evaluateCriterion,
} from "./criteria.js";
export { UserError } from "./errors.js";
export {
	type ExecuteOptions,
	type ExecutionResult,
	executeExecutor,
} from "./executors.js";
export { sampleSpec } from "./init.js";
export {
	isMockTransform,
	MOCK_TRANSFORMS,
	type MockResult,
	type MockTransform,
	runMock,
} from "./mock.js";
export {
	estimateCostUsd,
	estimateTokens,
	loadPrices,
	type PriceEntry,
	type PriceTable,
} from "./pricing.js";
export {
	renderComparisonMarkdown,
	renderScorecardHtml,
	renderScorecardMarkdown,
} from "./report.js";
export {
	type EvalResults,
	type ExecutorResult,
	loadResults,
	type PerCriterionScore,
	RESULTS_VERSION,
	type RunRecord,
	type Scorecard,
} from "./results.js";
export { type RunEvalOptions, runEval } from "./runner.js";
export {
	createSandbox,
	digestRun,
	type FileDigest,
	resolveInside,
	seedFiles,
	snapshotFiles,
} from "./sandbox.js";
export {
	buildScorecard,
	type Comparison,
	collectScorecards,
	compareScorecards,
} from "./score.js";
export {
	CHECK_TYPES,
	type CheckType,
	type Criterion,
	type CriterionCheck,
	type EvalSpec,
	type EvalTask,
	EXECUTOR_TYPES,
	type ExecutorSpec,
	type ExecutorType,
	loadSpec,
	type SpecIssue,
	type SpecValidation,
	toTask,
	validateSpec,
} from "./spec.js";
export { VERSION } from "./version.js";
