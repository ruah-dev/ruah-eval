/**
 * Built-in mock executor — deterministic transforms that make the whole
 * eval pipeline testable without API keys or network access.
 */

import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { UserError } from "./errors.js";
import { resolveInside } from "./sandbox.js";

/** Names of the built-in mock transforms. */
export const MOCK_TRANSFORMS = [
	"echo",
	"upper",
	"reverse",
	"json-apply",
	"random",
] as const;

/** A built-in mock transform name. */
export type MockTransform = (typeof MOCK_TRANSFORMS)[number];

/** Type guard for mock transform names. */
export function isMockTransform(value: string): value is MockTransform {
	return (MOCK_TRANSFORMS as readonly string[]).includes(value);
}

/** Result of a mock executor invocation. */
export interface MockResult {
	stdout: string;
	stderr: string;
	exitCode: number;
}

/**
 * Run a built-in mock transform on the prompt inside the sandbox.
 *
 * - `echo`       — prints the prompt unchanged (deterministic)
 * - `upper`      — prints the prompt uppercased (deterministic)
 * - `reverse`    — prints the prompt reversed (deterministic)
 * - `json-apply` — parses the prompt as `{ files?, output? }` JSON and
 *                  writes the files into the sandbox (deterministic)
 * - `random`     — appends random hex to the prompt (NON-deterministic,
 *                  useful to see the determinism check fail)
 */
export function runMock(
	transform: string,
	prompt: string,
	sandboxDir: string,
): MockResult {
	switch (transform) {
		case "echo":
			return { stdout: prompt, stderr: "", exitCode: 0 };
		case "upper":
			return { stdout: prompt.toUpperCase(), stderr: "", exitCode: 0 };
		case "reverse":
			return {
				stdout: [...prompt].reverse().join(""),
				stderr: "",
				exitCode: 0,
			};
		case "random":
			return {
				stdout: `${prompt}\n${randomBytes(8).toString("hex")}`,
				stderr: "",
				exitCode: 0,
			};
		case "json-apply":
			return jsonApply(prompt, sandboxDir);
		default:
			return {
				stdout: "",
				stderr: `unknown mock transform: ${transform} (expected one of: ${MOCK_TRANSFORMS.join(", ")})`,
				exitCode: 1,
			};
	}
}

function jsonApply(prompt: string, sandboxDir: string): MockResult {
	let parsed: unknown;
	try {
		parsed = JSON.parse(prompt);
	} catch {
		return {
			stdout: prompt,
			stderr: "json-apply: prompt is not JSON — echoing it instead",
			exitCode: 0,
		};
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		return {
			stdout: prompt,
			stderr: "json-apply: prompt JSON is not an object — echoing it instead",
			exitCode: 0,
		};
	}
	const obj = parsed as { files?: unknown; output?: unknown };
	let written = 0;
	if (obj.files && typeof obj.files === "object" && !Array.isArray(obj.files)) {
		for (const [rel, content] of Object.entries(
			obj.files as Record<string, unknown>,
		)) {
			if (typeof content !== "string") {
				continue;
			}
			let abs: string;
			try {
				abs = resolveInside(sandboxDir, rel);
			} catch (err) {
				const detail = err instanceof UserError ? err.message : String(err);
				return { stdout: "", stderr: `json-apply: ${detail}`, exitCode: 1 };
			}
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
			written++;
		}
	}
	const output =
		typeof obj.output === "string" ? obj.output : `applied ${written} file(s)`;
	return { stdout: output, stderr: "", exitCode: 0 };
}
