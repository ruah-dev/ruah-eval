import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { evaluateCriterion } from "../src/criteria.js";
import { resolveInside } from "../src/sandbox.js";
import type { Criterion } from "../src/spec.js";

const isWindows = process.platform === "win32";

describe("evaluateCriterion", () => {
	let sandbox: string;

	beforeEach(() => {
		sandbox = mkdtempSync(join(tmpdir(), "ruah-eval-crit-"));
	});

	afterEach(() => {
		rmSync(sandbox, { recursive: true, force: true });
	});

	function ctx(stdout = "", outputFile?: string) {
		return { sandboxDir: sandbox, stdout, outputFile };
	}

	it("file_exists passes when the file is present", () => {
		writeFileSync(join(sandbox, "hello.txt"), "hi");
		const criterion: Criterion = {
			id: "f1",
			check: { type: "file_exists", path: "hello.txt" },
		};
		assert.equal(evaluateCriterion(criterion, ctx()).passed, true);
	});

	it("file_exists fails with detail when the file is missing", () => {
		const criterion: Criterion = {
			id: "f2",
			check: { type: "file_exists", path: "missing.txt" },
		};
		const outcome = evaluateCriterion(criterion, ctx());
		assert.equal(outcome.passed, false);
		assert.ok(outcome.detail?.includes("missing.txt"));
	});

	it("file_exists fails (does not throw) on sandbox traversal", () => {
		const criterion: Criterion = {
			id: "f3",
			check: { type: "file_exists", path: "../outside.txt" },
		};
		const outcome = evaluateCriterion(criterion, ctx());
		assert.equal(outcome.passed, false);
		assert.ok(outcome.detail?.includes("escapes sandbox"));
	});

	it("output_regex passes and fails on stdout", () => {
		const criterion: Criterion = {
			id: "r1",
			check: { type: "output_regex", pattern: "HELLO\\s+RUAH" },
		};
		assert.equal(evaluateCriterion(criterion, ctx("HELLO RUAH")).passed, true);
		assert.equal(evaluateCriterion(criterion, ctx("goodbye")).passed, false);
	});

	it("output_regex honours flags", () => {
		const criterion: Criterion = {
			id: "r2",
			check: { type: "output_regex", pattern: "hello ruah", flags: "i" },
		};
		assert.equal(evaluateCriterion(criterion, ctx("HELLO RUAH")).passed, true);
	});

	it("output_regex fails gracefully on an invalid pattern", () => {
		const criterion: Criterion = {
			id: "r3",
			check: { type: "output_regex", pattern: "([" },
		};
		const outcome = evaluateCriterion(criterion, ctx("anything"));
		assert.equal(outcome.passed, false);
		assert.ok(outcome.detail?.includes("invalid regex"));
	});

	it("json_valid validates stdout when no path is given", () => {
		const criterion: Criterion = { id: "j1", check: { type: "json_valid" } };
		assert.equal(evaluateCriterion(criterion, ctx('{"ok":true}')).passed, true);
		assert.equal(evaluateCriterion(criterion, ctx("not json")).passed, false);
	});

	it("json_valid validates a sandbox file when path is given", () => {
		mkdirSync(join(sandbox, "out"), { recursive: true });
		writeFileSync(join(sandbox, "out", "good.json"), '{"a":1}');
		writeFileSync(join(sandbox, "out", "bad.json"), "{oops");
		const good: Criterion = {
			id: "j2",
			check: { type: "json_valid", path: "out/good.json" },
		};
		const bad: Criterion = {
			id: "j3",
			check: { type: "json_valid", path: "out/bad.json" },
		};
		const gone: Criterion = {
			id: "j4",
			check: { type: "json_valid", path: "out/missing.json" },
		};
		assert.equal(evaluateCriterion(good, ctx()).passed, true);
		assert.equal(evaluateCriterion(bad, ctx()).passed, false);
		assert.equal(evaluateCriterion(gone, ctx()).passed, false);
	});

	it("command passes on exit 0 and fails otherwise", {
		skip: isWindows,
	}, () => {
		const ok: Criterion = {
			id: "c1",
			check: { type: "command", command: "true" },
		};
		const ko: Criterion = {
			id: "c2",
			check: { type: "command", command: "false" },
		};
		assert.equal(evaluateCriterion(ok, ctx()).passed, true);
		const outcome = evaluateCriterion(ko, ctx());
		assert.equal(outcome.passed, false);
		assert.ok(outcome.detail?.includes("exit 1"));
	});

	it("command runs inside the sandbox cwd", { skip: isWindows }, () => {
		writeFileSync(join(sandbox, "marker.txt"), "x");
		const criterion: Criterion = {
			id: "c3",
			check: { type: "command", command: "test -f marker.txt" },
		};
		assert.equal(evaluateCriterion(criterion, ctx()).passed, true);
	});

	it("unverifiable never passes", () => {
		const outcome = evaluateCriterion(
			{ id: "u1", check: { type: "unverifiable" } },
			ctx(),
		);
		assert.equal(outcome.passed, false);
		assert.match(outcome.detail ?? "", /unverifiable/);
	});

	it("file_absent and file_matches", () => {
		writeFileSync(join(sandbox, "notes.md"), "hello ruah");
		assert.equal(
			evaluateCriterion(
				{ id: "a", check: { type: "file_absent", path: "gone.txt" } },
				ctx(),
			).passed,
			true,
		);
		assert.equal(
			evaluateCriterion(
				{ id: "b", check: { type: "file_absent", path: "notes.md" } },
				ctx(),
			).passed,
			false,
		);
		assert.equal(
			evaluateCriterion(
				{
					id: "c",
					check: { type: "file_matches", path: "notes.md", pattern: "ruah" },
				},
				ctx(),
			).passed,
			true,
		);
	});

	it("accepts verify-shaped cmd alias", { skip: isWindows }, () => {
		const outcome = evaluateCriterion(
			{ id: "d", check: { type: "command", cmd: "true" } },
			ctx(),
		);
		assert.equal(outcome.passed, true);
	});

	it("command sees RUAH_EVAL_OUTPUT_FILE", { skip: isWindows }, () => {
		const outputFile = join(sandbox, "..", `ruah-eval-out-${Date.now()}.txt`);
		writeFileSync(outputFile, "the executor said HELLO");
		try {
			const criterion: Criterion = {
				id: "c4",
				check: {
					type: "command",
					command: 'grep -q HELLO "$RUAH_EVAL_OUTPUT_FILE"',
				},
			};
			assert.equal(
				evaluateCriterion(criterion, ctx("", outputFile)).passed,
				true,
			);
		} finally {
			rmSync(outputFile, { force: true });
		}
	});
});

describe("resolveInside", () => {
	it("resolves paths inside the root", () => {
		const dir = mkdtempSync(join(tmpdir(), "ruah-eval-resolve-"));
		try {
			const abs = resolveInside(dir, "a/b/c.txt");
			assert.ok(abs.startsWith(dir));
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("throws on traversal attempts", () => {
		const dir = mkdtempSync(join(tmpdir(), "ruah-eval-resolve-"));
		try {
			assert.throws(() => resolveInside(dir, "../escape.txt"));
			assert.throws(() => resolveInside(dir, "a/../../escape.txt"));
			assert.throws(() => resolveInside(dir, "/etc/passwd"));
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
