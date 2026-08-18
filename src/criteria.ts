/**
 * Criterion evaluation — each acceptance criterion is checked against the
 * executor's output and the post-run sandbox.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { UserError } from "./errors.js";
import { resolveInside } from "./sandbox.js";
import type { Criterion } from "./spec.js";

/** Outcome of evaluating one criterion in one run. */
export interface CriterionOutcome {
	id: string;
	description?: string;
	passed: boolean;
	/** Failure detail (absent when passed). */
	detail?: string;
}

/** Context a criterion is evaluated in. */
export interface CriterionContext {
	/** Sandbox directory the executor ran in. */
	sandboxDir: string;
	/** Captured executor stdout. */
	stdout: string;
	/** File containing the captured stdout (exposed to command checks). */
	outputFile?: string;
}

const COMMAND_TIMEOUT_MS = 30_000;

/** Evaluate one criterion. Never throws — failures become outcomes. */
export function evaluateCriterion(
	criterion: Criterion,
	ctx: CriterionContext,
): CriterionOutcome {
	const base: CriterionOutcome = {
		id: criterion.id,
		description: criterion.description,
		passed: false,
	};
	const fail = (detail: string): CriterionOutcome => ({ ...base, detail });
	const pass = (): CriterionOutcome => ({
		id: criterion.id,
		description: criterion.description,
		passed: true,
	});
	const check = criterion.check;
	if (check.type === "command" && !check.command && check.cmd) {
		check.command = check.cmd;
	}

	switch (check.type) {
		case "unverifiable":
			return {
				id: criterion.id,
				description: criterion.description,
				passed: false,
				detail: "unverifiable — not machine-checkable (never counted as pass)",
			};

		case "file_absent": {
			if (!check.path) {
				return fail("check.path is required for file_absent");
			}
			let abs: string;
			try {
				abs = resolveInside(ctx.sandboxDir, check.path);
			} catch (err) {
				return fail(err instanceof UserError ? err.message : String(err));
			}
			return existsSync(abs)
				? fail(`file still exists: ${check.path}`)
				: pass();
		}

		case "file_matches": {
			if (!check.path) {
				return fail("check.path is required for file_matches");
			}
			if (!check.pattern) {
				return fail("check.pattern is required for file_matches");
			}
			let abs: string;
			try {
				abs = resolveInside(ctx.sandboxDir, check.path);
			} catch (err) {
				return fail(err instanceof UserError ? err.message : String(err));
			}
			if (!existsSync(abs)) {
				return fail(`file not found: ${check.path}`);
			}
			let regex: RegExp;
			try {
				regex = new RegExp(check.pattern, check.flags);
			} catch (err) {
				const detail = err instanceof Error ? err.message : String(err);
				return fail(`invalid regex: ${detail}`);
			}
			const text = readFileSync(abs, "utf-8");
			return regex.test(text)
				? pass()
				: fail(`pattern /${check.pattern}/ not found in ${check.path}`);
		}

		case "file_exists": {
			if (!check.path) {
				return fail("check.path is required for file_exists");
			}
			let abs: string;
			try {
				abs = resolveInside(ctx.sandboxDir, check.path);
			} catch (err) {
				return fail(err instanceof UserError ? err.message : String(err));
			}
			return existsSync(abs) ? pass() : fail(`file not found: ${check.path}`);
		}

		case "output_regex": {
			if (!check.pattern) {
				return fail("check.pattern is required for output_regex");
			}
			let regex: RegExp;
			try {
				regex = new RegExp(check.pattern, check.flags);
			} catch (err) {
				const detail = err instanceof Error ? err.message : String(err);
				return fail(`invalid regex: ${detail}`);
			}
			return regex.test(ctx.stdout)
				? pass()
				: fail(`pattern /${check.pattern}/ not found in executor output`);
		}

		case "json_valid": {
			let text = ctx.stdout;
			let source = "executor output";
			if (check.path) {
				try {
					const abs = resolveInside(ctx.sandboxDir, check.path);
					text = readFileSync(abs, "utf-8");
					source = check.path;
				} catch (err) {
					const detail =
						err instanceof UserError ? err.message : `cannot read file`;
					return fail(`${check.path}: ${detail}`);
				}
			}
			try {
				JSON.parse(text);
				return pass();
			} catch (err) {
				const detail = err instanceof Error ? err.message : String(err);
				return fail(`${source} is not valid JSON: ${detail}`);
			}
		}

		case "command": {
			if (!check.command) {
				return fail("check.command is required for command");
			}
			const result = spawnSync("/bin/sh", ["-c", check.command], {
				cwd: ctx.sandboxDir,
				encoding: "utf-8",
				timeout: COMMAND_TIMEOUT_MS,
				env: {
					...process.env,
					...(ctx.outputFile ? { RUAH_EVAL_OUTPUT_FILE: ctx.outputFile } : {}),
				},
			});
			if (result.error) {
				return fail(result.error.message);
			}
			if (result.status === 0) {
				return pass();
			}
			const stderr = result.stderr?.trim();
			return fail(
				`exit ${result.status}${stderr ? `: ${stderr.slice(0, 200)}` : ""}`,
			);
		}

		default:
			return fail(`unknown check type: ${(check as { type: string }).type}`);
	}
}
