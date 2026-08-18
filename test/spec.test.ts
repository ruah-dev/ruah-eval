import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { UserError } from "../src/errors.js";
import { sampleSpec } from "../src/init.js";
import { loadSpec, toTask, validateSpec } from "../src/spec.js";

function hasIssue(
	result: { errors: { path: string; message: string }[] },
	pathPrefix: string,
): boolean {
	return result.errors.some((e) => e.path.startsWith(pathPrefix));
}

describe("validateSpec", () => {
	it("accepts the bundled sample spec", () => {
		const result = validateSpec(sampleSpec());
		assert.equal(result.ok, true);
		assert.deepEqual(result.errors, []);
	});

	it("rejects non-object specs", () => {
		assert.equal(validateSpec("nope").ok, false);
		assert.equal(validateSpec(null).ok, false);
		assert.equal(validateSpec([1, 2]).ok, false);
	});

	it("requires a non-empty name", () => {
		const spec = { ...sampleSpec(), name: "" };
		const result = validateSpec(spec);
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, "name"));
	});

	it("requires a task prompt", () => {
		const spec = { ...sampleSpec(), task: { prompt: "" } };
		const result = validateSpec(spec);
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, "task.prompt"));
	});

	it("rejects non-string seed file content", () => {
		const spec = {
			...sampleSpec(),
			task: { prompt: "x", files: { "a.txt": 42 } },
		};
		const result = validateSpec(spec);
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, 'task.files["a.txt"]'));
	});

	it("requires a non-empty executors array", () => {
		const spec = { ...sampleSpec(), executors: [] };
		const result = validateSpec(spec);
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, "executors"));
	});

	it("rejects unknown executor types and duplicate names", () => {
		const spec = {
			...sampleSpec(),
			executors: [
				{ name: "a", type: "telepathy" },
				{ name: "b", type: "mock" },
				{ name: "b", type: "mock" },
			],
		};
		const result = validateSpec(spec);
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, "executors[0].type"));
		assert.ok(hasIssue(result, "executors[2].name"));
	});

	it("requires a command for cli and script executors", () => {
		const spec = {
			...sampleSpec(),
			executors: [
				{ name: "a", type: "cli" },
				{ name: "b", type: "script" },
			],
		};
		const result = validateSpec(spec);
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, "executors[0].command"));
		assert.ok(hasIssue(result, "executors[1].command"));
	});

	it("rejects unknown mock transforms", () => {
		const spec = {
			...sampleSpec(),
			executors: [{ name: "a", type: "mock", command: "hallucinate" }],
		};
		const result = validateSpec(spec);
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, "executors[0].command"));
	});

	it("validates criterion check requirements per type", () => {
		const spec = {
			...sampleSpec(),
			criteria: [
				{ id: "c1", check: { type: "command" } },
				{ id: "c2", check: { type: "file_exists" } },
				{ id: "c3", check: { type: "output_regex" } },
				{ id: "c4", check: { type: "output_regex", pattern: "([" } },
				{ id: "c5", check: { type: "teleport" } },
			],
		};
		const result = validateSpec(spec);
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, "criteria[0].check.command"));
		assert.ok(hasIssue(result, "criteria[1].check.path"));
		assert.ok(hasIssue(result, "criteria[2].check.pattern"));
		assert.ok(hasIssue(result, "criteria[3].check.pattern"));
		assert.ok(hasIssue(result, "criteria[4].check.type"));
	});

	it("rejects duplicate criterion ids", () => {
		const base = sampleSpec();
		const spec = {
			...base,
			criteria: [base.criteria[0], base.criteria[0]],
		};
		const result = validateSpec(spec);
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, "criteria[1].id"));
	});

	it("rejects non-positive runs", () => {
		const result = validateSpec({ ...sampleSpec(), runs: 0 });
		assert.equal(result.ok, false);
		assert.ok(hasIssue(result, "runs"));
		assert.equal(validateSpec({ ...sampleSpec(), runs: 1.5 }).ok, false);
	});
});

describe("loadSpec", () => {
	let dir: string;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "ruah-eval-spec-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("loads a valid spec from disk", () => {
		const file = join(dir, "eval.json");
		writeFileSync(file, JSON.stringify(sampleSpec()));
		const spec = loadSpec(file, dir);
		assert.equal(spec.name, "sample-shout-eval");
		assert.equal(spec.executors.length, 2);
	});

	it("throws UserError for a missing file", () => {
		assert.throws(() => loadSpec(join(dir, "nope.json"), dir), UserError);
	});

	it("throws UserError for invalid JSON", () => {
		const file = join(dir, "bad.json");
		writeFileSync(file, "{ not json");
		assert.throws(() => loadSpec(file, dir), UserError);
	});

	it("throws UserError listing validation issues", () => {
		const file = join(dir, "invalid.json");
		writeFileSync(file, JSON.stringify({ name: "x" }));
		assert.throws(
			() => loadSpec(file, dir),
			(err: unknown) =>
				err instanceof UserError && err.message.includes("executors"),
		);
	});
});

describe("toTask", () => {
	it("maps the eval spec onto a canonical schema Task", () => {
		const spec = sampleSpec();
		const task = toTask(spec, "mock-upper");
		assert.equal(task.name, "sample-shout-eval:mock-upper");
		assert.equal(task.prompt, spec.task.prompt);
		assert.equal(task.executor, "mock-upper");
		assert.equal(task.acceptanceCriteria?.length, spec.criteria.length);
	});

	it("uses the eval name when no executor is given", () => {
		const task = toTask(sampleSpec());
		assert.equal(task.name, "sample-shout-eval");
		assert.equal(task.executor, null);
	});
});
