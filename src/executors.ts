/**
 * Executor runners — run a task prompt on a mock, script, or cli executor
 * inside a sandbox directory.
 */

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { UserError } from "./errors.js";
import { runMock } from "./mock.js";
import type { ExecutorSpec } from "./spec.js";

/** Output of one executor invocation. */
export interface ExecutionResult {
	stdout: string;
	stderr: string;
	exitCode: number | null;
	durationMs: number;
	/** Spawn-level failure (binary missing, timeout), if any. */
	error?: string;
}

/** Options for executeExecutor. */
export interface ExecuteOptions {
	/** Kill the executor after this many milliseconds. */
	timeoutMs: number;
	/** Base directory for resolving relative `script` paths. */
	specDir?: string;
}

const MAX_BUFFER = 10 * 1024 * 1024;

/**
 * Run one executor on the prompt with the sandbox as working directory.
 *
 * - `mock`   — runs a built-in deterministic transform in-process
 * - `script` — runs a local script via /bin/sh, prompt on stdin
 * - `cli`    — spawns `command` with `args`; "{prompt}" placeholders are
 *              substituted, otherwise the prompt is piped via stdin
 *
 * The prompt is also exposed as $RUAH_EVAL_PROMPT and the sandbox path as
 * $RUAH_EVAL_SANDBOX.
 */
export function executeExecutor(
	executor: ExecutorSpec,
	prompt: string,
	sandboxDir: string,
	options: ExecuteOptions,
): ExecutionResult {
	const started = performance.now();

	if (executor.type === "mock") {
		const mock = runMock(executor.command ?? "echo", prompt, sandboxDir);
		return {
			stdout: mock.stdout,
			stderr: mock.stderr,
			exitCode: mock.exitCode,
			durationMs: performance.now() - started,
		};
	}

	if (!executor.command) {
		throw new UserError(
			`executor "${executor.name}" (${executor.type}) requires a command`,
		);
	}

	let command: string;
	let argv: string[];
	let stdin: string | undefined;

	if (executor.type === "script") {
		const scriptPath = resolve(
			options.specDir ?? process.cwd(),
			executor.command,
		);
		command = "/bin/sh";
		argv = [scriptPath, ...(executor.args ?? [])];
		stdin = prompt;
	} else {
		command = executor.command;
		let substituted = false;
		argv = (executor.args ?? []).map((arg) => {
			if (arg.includes("{prompt}")) {
				substituted = true;
				return arg.replaceAll("{prompt}", prompt);
			}
			return arg;
		});
		if (!substituted) {
			stdin = prompt;
		}
	}

	const result = spawnSync(command, argv, {
		cwd: sandboxDir,
		encoding: "utf-8",
		input: stdin,
		timeout: options.timeoutMs,
		maxBuffer: MAX_BUFFER,
		env: {
			...process.env,
			RUAH_EVAL_PROMPT: prompt,
			RUAH_EVAL_SANDBOX: sandboxDir,
		},
	});
	const durationMs = performance.now() - started;

	const execution: ExecutionResult = {
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? "",
		exitCode: result.status,
		durationMs,
	};
	if (result.error) {
		execution.error = result.error.message;
	}
	return execution;
}
