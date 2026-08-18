/**
 * Eval spec — the JSON file describing one eval: a task, the executors to
 * run it on, and the acceptance criteria to score them against.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Task } from "@ruah-dev/schema";
import { UserError } from "./errors.js";
import { isMockTransform, MOCK_TRANSFORMS } from "./mock.js";

/** Supported executor types. */
export const EXECUTOR_TYPES = ["cli", "script", "mock"] as const;

/** Executor type. */
export type ExecutorType = (typeof EXECUTOR_TYPES)[number];

/** Supported criterion check types. */
export const CHECK_TYPES = [
	"command",
	"file_exists",
	"file_absent",
	"file_matches",
	"output_regex",
	"json_valid",
	"unverifiable",
] as const;

/** Criterion check type. */
export type CheckType = (typeof CHECK_TYPES)[number];

/** How one acceptance criterion is verified. */
export interface CriterionCheck {
	/** Check kind. */
	type: CheckType;
	/** `command`: shell command run inside the sandbox; exit 0 = pass. */
	command?: string;
	/** Verify-shaped alias for `command`. */
	cmd?: string;
	/** `file_exists` / `json_valid` / `file_matches`: path relative to the sandbox. */
	path?: string;
	/** `output_regex`: pattern tested against the executor's stdout. */
	pattern?: string;
	/** `output_regex`: optional regex flags (e.g. "i", "m"). */
	flags?: string;
}

/** One acceptance criterion. */
export interface Criterion {
	/** Unique criterion id within the spec. */
	id: string;
	/** Human-readable description. */
	description?: string;
	/** How the criterion is verified. */
	check: CriterionCheck;
}

/** One executor the task is run on. */
export interface ExecutorSpec {
	/** Unique executor name within the spec. */
	name: string;
	/** Executor type: `cli`, `script`, or `mock`. */
	type: ExecutorType;
	/**
	 * `cli`: the binary to spawn. `script`: path to a local script (resolved
	 * relative to the spec file). `mock`: built-in transform name
	 * (echo | upper | reverse | json-apply | random); defaults to "echo".
	 */
	command?: string;
	/**
	 * `cli` only: arguments. Any "{prompt}" placeholder is substituted; when
	 * no placeholder is present the prompt is piped via stdin instead.
	 */
	args?: string[];
}

/** The task every executor receives. */
export interface EvalTask {
	/** Prompt handed to each executor. */
	prompt: string;
	/** Files seeded into the sandbox before each run (path → content). */
	files?: Record<string, string>;
}

/** A complete eval specification. */
export interface EvalSpec {
	/** Eval name. */
	name: string;
	/** The task to run. */
	task: EvalTask;
	/** Executors to compare. */
	executors: ExecutorSpec[];
	/** Acceptance criteria scored after each run. */
	criteria: Criterion[];
	/** Runs per executor (default 1). Use >1 for the determinism check. */
	runs?: number;
	/** Per-run executor timeout in milliseconds (default 120000). */
	timeoutMs?: number;
}

/** One spec validation issue. */
export interface SpecIssue {
	path: string;
	message: string;
}

/** Spec validation result. */
export interface SpecValidation {
	ok: boolean;
	errors: SpecIssue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Validate an arbitrary JSON value as an EvalSpec. Never throws. */
export function validateSpec(value: unknown): SpecValidation {
	const errors: SpecIssue[] = [];
	if (!isRecord(value)) {
		return {
			ok: false,
			errors: [{ path: "", message: "spec must be a JSON object" }],
		};
	}

	if (typeof value.name !== "string" || value.name.trim() === "") {
		errors.push({ path: "name", message: "name must be a non-empty string" });
	}

	validateTask(value.task, errors);
	validateExecutors(value.executors, errors);
	validateCriteria(value.criteria, errors);

	if (
		value.runs !== undefined &&
		(!Number.isInteger(value.runs) || (value.runs as number) < 1)
	) {
		errors.push({ path: "runs", message: "runs must be a positive integer" });
	}
	if (
		value.timeoutMs !== undefined &&
		(typeof value.timeoutMs !== "number" || value.timeoutMs <= 0)
	) {
		errors.push({
			path: "timeoutMs",
			message: "timeoutMs must be a positive number",
		});
	}

	return { ok: errors.length === 0, errors };
}

function validateTask(task: unknown, errors: SpecIssue[]): void {
	if (!isRecord(task)) {
		errors.push({
			path: "task",
			message: "task must be an object with a prompt",
		});
		return;
	}
	if (typeof task.prompt !== "string" || task.prompt === "") {
		errors.push({
			path: "task.prompt",
			message: "task.prompt must be a non-empty string",
		});
	}
	if (task.files !== undefined) {
		if (!isRecord(task.files)) {
			errors.push({
				path: "task.files",
				message: "task.files must map relative paths to string content",
			});
		} else {
			for (const [key, content] of Object.entries(task.files)) {
				if (typeof content !== "string") {
					errors.push({
						path: `task.files["${key}"]`,
						message: "file content must be a string",
					});
				}
			}
		}
	}
}

function validateExecutors(executors: unknown, errors: SpecIssue[]): void {
	if (!Array.isArray(executors) || executors.length === 0) {
		errors.push({
			path: "executors",
			message: "executors must be a non-empty array",
		});
		return;
	}
	const names = new Set<string>();
	for (let i = 0; i < executors.length; i++) {
		const path = `executors[${i}]`;
		const executor: unknown = executors[i];
		if (!isRecord(executor)) {
			errors.push({ path, message: "executor must be an object" });
			continue;
		}
		if (typeof executor.name !== "string" || executor.name.trim() === "") {
			errors.push({
				path: `${path}.name`,
				message: "executor name must be a non-empty string",
			});
		} else if (names.has(executor.name)) {
			errors.push({
				path: `${path}.name`,
				message: `duplicate executor name: ${executor.name}`,
			});
		} else {
			names.add(executor.name);
		}
		const type = executor.type;
		if (
			typeof type !== "string" ||
			!(EXECUTOR_TYPES as readonly string[]).includes(type)
		) {
			errors.push({
				path: `${path}.type`,
				message: `executor type must be one of: ${EXECUTOR_TYPES.join(", ")}`,
			});
			continue;
		}
		if (
			(type === "cli" || type === "script") &&
			(typeof executor.command !== "string" || executor.command === "")
		) {
			errors.push({
				path: `${path}.command`,
				message: `${type} executors require a command`,
			});
		}
		if (
			type === "mock" &&
			executor.command !== undefined &&
			(typeof executor.command !== "string" ||
				!isMockTransform(executor.command))
		) {
			errors.push({
				path: `${path}.command`,
				message: `mock command must be one of: ${MOCK_TRANSFORMS.join(", ")}`,
			});
		}
		if (executor.args !== undefined) {
			if (
				!Array.isArray(executor.args) ||
				executor.args.some((a) => typeof a !== "string")
			) {
				errors.push({
					path: `${path}.args`,
					message: "args must be an array of strings",
				});
			}
		}
	}
}

function validateCriteria(criteria: unknown, errors: SpecIssue[]): void {
	if (!Array.isArray(criteria) || criteria.length === 0) {
		errors.push({
			path: "criteria",
			message: "criteria must be a non-empty array",
		});
		return;
	}
	const ids = new Set<string>();
	for (let i = 0; i < criteria.length; i++) {
		const path = `criteria[${i}]`;
		const criterion: unknown = criteria[i];
		if (!isRecord(criterion)) {
			errors.push({ path, message: "criterion must be an object" });
			continue;
		}
		if (typeof criterion.id !== "string" || criterion.id.trim() === "") {
			errors.push({
				path: `${path}.id`,
				message: "criterion id must be a non-empty string",
			});
		} else if (ids.has(criterion.id)) {
			errors.push({
				path: `${path}.id`,
				message: `duplicate criterion id: ${criterion.id}`,
			});
		} else {
			ids.add(criterion.id);
		}
		if (
			criterion.description !== undefined &&
			typeof criterion.description !== "string"
		) {
			errors.push({
				path: `${path}.description`,
				message: "description must be a string",
			});
		}
		validateCheck(criterion.check, `${path}.check`, errors);
	}
}

function validateCheck(
	check: unknown,
	path: string,
	errors: SpecIssue[],
): void {
	if (!isRecord(check)) {
		errors.push({ path, message: "check must be an object with a type" });
		return;
	}
	const type = check.type;
	if (
		typeof type !== "string" ||
		!(CHECK_TYPES as readonly string[]).includes(type)
	) {
		errors.push({
			path: `${path}.type`,
			message: `check type must be one of: ${CHECK_TYPES.join(", ")}`,
		});
		return;
	}
	if (type === "command") {
		const cmd =
			(typeof check.command === "string" && check.command) ||
			(typeof check.cmd === "string" && check.cmd) ||
			"";
		if (cmd === "") {
			errors.push({
				path: `${path}.command`,
				message: "command checks require a command",
			});
		} else {
			check.command = cmd;
		}
	}
	if (
		(type === "file_exists" ||
			type === "file_absent" ||
			type === "file_matches") &&
		(typeof check.path !== "string" || check.path === "")
	) {
		errors.push({
			path: `${path}.path`,
			message: `${type} checks require a path`,
		});
	}
	if (
		type === "file_matches" &&
		(typeof check.pattern !== "string" || check.pattern === "")
	) {
		errors.push({
			path: `${path}.pattern`,
			message: "file_matches checks require a pattern",
		});
	}
	if (type === "output_regex") {
		if (typeof check.pattern !== "string" || check.pattern === "") {
			errors.push({
				path: `${path}.pattern`,
				message: "output_regex checks require a pattern",
			});
		} else {
			try {
				new RegExp(
					check.pattern,
					typeof check.flags === "string" ? check.flags : undefined,
				);
			} catch (err) {
				const detail = err instanceof Error ? err.message : String(err);
				errors.push({
					path: `${path}.pattern`,
					message: `invalid regex: ${detail}`,
				});
			}
		}
	}
	if (
		type === "json_valid" &&
		check.path !== undefined &&
		(typeof check.path !== "string" || check.path === "")
	) {
		errors.push({
			path: `${path}.path`,
			message: "json_valid path must be a non-empty string when present",
		});
	}
}

/** Load and validate an eval spec from a JSON file. Throws UserError. */
export function loadSpec(file: string, cwd = process.cwd()): EvalSpec {
	const path = resolve(cwd, file);
	let raw: string;
	try {
		raw = readFileSync(path, "utf-8");
	} catch {
		throw new UserError(`cannot read eval spec: ${file}`);
	}
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch (err) {
		const detail = err instanceof Error ? err.message : String(err);
		throw new UserError(`invalid JSON in ${file}: ${detail}`);
	}
	const result = validateSpec(value);
	if (!result.ok) {
		const lines = result.errors
			.map((e) => `  ${e.path || "(root)"}: ${e.message}`)
			.join("\n");
		throw new UserError(`invalid eval spec ${file}:\n${lines}`);
	}
	return value as EvalSpec;
}

/**
 * Map an eval spec to a canonical schema `Task` (one per executor) so eval
 * runs can be fed into other ruah tools.
 */
export function toTask(spec: EvalSpec, executorName?: string): Task {
	return {
		name: executorName ? `${spec.name}:${executorName}` : spec.name,
		prompt: spec.task.prompt,
		executor: executorName ?? null,
		acceptanceCriteria: spec.criteria.map((c) => c.description ?? c.id),
		metadata: { source: "@ruah-dev/eval" },
	};
}
