#!/usr/bin/env node

/**
 * ruah-eval CLI.
 *
 * Exit codes: 0 success, 1 user error, 2 internal error. With --json,
 * stdout carries pure machine-readable JSON and human logs go to stderr.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { UserError } from "./errors.js";
import { sampleSpec } from "./init.js";
import {
	renderComparisonMarkdown,
	renderScorecardHtml,
	renderScorecardMarkdown,
} from "./report.js";
import { type EvalResults, loadResults } from "./results.js";
import { runEval } from "./runner.js";
import { collectScorecards, compareScorecards } from "./score.js";
import { loadSpec } from "./spec.js";
import { VERSION } from "./version.js";

export interface ParsedArgs {
	_: string[];
	flags: Record<string, string | boolean>;
}

function buildHelp(): string {
	return `
ruah-eval — Same task — which executor wins, and what did it cost?

One task, N executors, deterministic criteria. Not a benchmark platform.

Usage:
  ruah-eval init [--out <file>] [--force] [--json]
      Write a runnable sample eval spec (mock executors, no API keys needed).
      Default location: .ruah/evals/sample-eval.json

  ruah-eval run <eval.json> [--runs <n>] [--out <results.json>] [--keep-sandboxes] [--json]
      Run every executor in fresh temp sandboxes, score all criteria,
      measure duration + estimated tokens/cost, check determinism (runs > 1).

  ruah-eval scorecard <results.json> [--json]
      Render a markdown scorecard (per-executor + per-criterion tables).
  ruah-eval report <results.json> [--format md|html] [--out file] [--json]
      Same tables as scorecard; html is a self-contained file.

  ruah-eval compare <results.json...> [--json]
      Rank executors across one or more results files and pick a winner.

Executor types:
  mock    Built-in deterministic transforms (echo|upper|reverse|json-apply|random)
  script  Local script run via /bin/sh, prompt on stdin
  cli     Any binary; "{prompt}" in args is substituted, else prompt via stdin

Criterion checks:
  command       Shell command run inside the sandbox; exit 0 = pass
  file_exists   Path exists in the sandbox after the run
  output_regex  Regex tested against executor stdout
  json_valid    Sandbox file (or stdout) parses as JSON

Options:
  --json         Machine-readable JSON on stdout (human logs go to stderr)
  --help, -h     Show this help
  --version, -v  Show version

Exit codes:
  0  success
  1  user error (bad spec, missing file, sandbox escape)
  2  internal error

Cost estimates activate when .ruah/opt.json declares prices, e.g.:
  { "prices": { "default": { "inputPer1M": 3, "outputPer1M": 15 } } }
`;
}

export function parseArgs(argv: string[]): ParsedArgs {
	const args: ParsedArgs = { _: [], flags: {} };
	let i = 0;
	while (i < argv.length) {
		const arg = argv[i];
		if (arg.startsWith("--")) {
			const key = arg.slice(2);
			const next = argv[i + 1];
			if (!next || next.startsWith("-")) {
				args.flags[key] = true;
			} else {
				args.flags[key] = next;
				i++;
			}
		} else if (arg.startsWith("-") && arg.length === 2) {
			args.flags[arg.slice(1)] = true;
		} else {
			args._.push(arg);
		}
		i++;
	}
	return args;
}

function emitJson(data: unknown): void {
	console.log(JSON.stringify(data, null, 2));
}

function userError(message: string, json: boolean): void {
	if (json) {
		emitJson({ ok: false, error: message });
	}
	console.error(`Error: ${message}`);
	process.exitCode = 1;
}

const DEFAULT_SPEC_PATH = ".ruah/evals/sample-eval.json";

function cmdInit(args: ParsedArgs, json: boolean): void {
	const outFlag = args.flags.out;
	const out = typeof outFlag === "string" ? outFlag : DEFAULT_SPEC_PATH;
	const path = resolve(process.cwd(), out);
	if (existsSync(path) && args.flags.force !== true) {
		userError(`${out} already exists — pass --force to overwrite`, json);
		return;
	}
	const spec = sampleSpec();
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(spec, null, 2)}\n`);
	const shown = relative(process.cwd(), path) || out;
	if (json) {
		emitJson({ ok: true, path: shown, spec });
		console.error(`wrote ${shown}`);
		return;
	}
	console.log(`Wrote sample eval spec: ${shown}`);
	console.log("");
	console.log("Next:");
	console.log(`  ruah-eval run ${shown}`);
	console.log(`  ruah-eval run ${shown} --json --out results.json`);
}

async function cmdRun(args: ParsedArgs, json: boolean): Promise<void> {
	const file = args._[1];
	if (!file) {
		userError("missing <eval.json> — usage: ruah-eval run <eval.json>", json);
		return;
	}

	let runs: number | undefined;
	const runsFlag = args.flags.runs;
	if (runsFlag !== undefined) {
		const n = typeof runsFlag === "string" ? Number(runsFlag) : Number.NaN;
		if (!Number.isInteger(n) || n < 1) {
			userError("--runs must be a positive integer", json);
			return;
		}
		runs = n;
	}

	const spec = loadSpec(file);
	const results = await runEval(spec, {
		runs,
		specDir: dirname(resolve(process.cwd(), file)),
		keepSandboxes: args.flags["keep-sandboxes"] === true,
		log: (message) => console.error(message),
	});

	const outFlag = args.flags.out;
	if (typeof outFlag === "string") {
		const outPath = resolve(process.cwd(), outFlag);
		writeFileSync(outPath, `${JSON.stringify(results, null, 2)}\n`);
		console.error(`results written to ${outFlag}`);
	}

	if (json) {
		emitJson(results);
		return;
	}
	console.log(renderScorecardMarkdown(results));
}

function cmdReport(args: ParsedArgs, json: boolean): void {
	const file = args._[1];
	if (!file) {
		userError(
			"missing <results.json> — usage: ruah-eval report <results.json>",
			json,
		);
		return;
	}
	const results = loadResults(file);
	const format =
		typeof args.flags.format === "string" ? args.flags.format : "md";
	if (format !== "md" && format !== "html") {
		userError('--format must be "md" or "html"', json);
		return;
	}
	const body =
		format === "html"
			? renderScorecardHtml(results)
			: renderScorecardMarkdown(results);
	const outFlag = args.flags.out;
	if (typeof outFlag === "string") {
		writeFileSync(resolve(process.cwd(), outFlag), body);
		if (json) {
			emitJson({ ok: true, written: outFlag, format, bytes: body.length });
			return;
		}
		console.log(`Wrote ${outFlag}`);
		return;
	}
	if (json) {
		emitJson({ ok: true, format, body });
		return;
	}
	console.log(body.trimEnd());
}

function cmdScorecard(args: ParsedArgs, json: boolean): void {
	const file = args._[1];
	if (!file) {
		userError(
			"missing <results.json> — usage: ruah-eval scorecard <results.json>",
			json,
		);
		return;
	}
	const results = loadResults(file);
	if (json) {
		emitJson({
			ok: true,
			evalName: results.evalName,
			createdAt: results.createdAt,
			runsPerExecutor: results.runsPerExecutor,
			scorecards: results.executors.map((e) => e.scorecard),
		});
		return;
	}
	console.log(renderScorecardMarkdown(results));
}

function cmdCompare(args: ParsedArgs, json: boolean): void {
	const files = args._.slice(1);
	if (files.length === 0) {
		userError(
			"missing results files — usage: ruah-eval compare <results.json...>",
			json,
		);
		return;
	}
	const results: EvalResults[] = files.map((file) => loadResults(file));
	const { evalNames, cards } = collectScorecards(results);
	const comparison = compareScorecards(cards);
	if (json) {
		emitJson({
			ok: true,
			evalNames,
			winner: comparison.winner,
			reason: comparison.reason,
			ranking: comparison.ranking,
		});
		return;
	}
	console.log(renderComparisonMarkdown(comparison, evalNames.join(", ")));
}

async function main(): Promise<void> {
	const args = parseArgs(process.argv.slice(2));
	const json = args.flags.json === true;

	if (args.flags.help || args.flags.h) {
		console.log(buildHelp().trim());
		return;
	}

	if (args.flags.version || args.flags.v) {
		console.log(`ruah-eval ${VERSION}`);
		return;
	}

	const command = args._[0];
	if (!command) {
		console.log(buildHelp().trim());
		return;
	}

	try {
		switch (command) {
			case "init":
				cmdInit(args, json);
				break;
			case "run":
				await cmdRun(args, json);
				break;
			case "report":
				cmdReport(args, json);
				break;
			case "scorecard":
				cmdScorecard(args, json);
				break;
			case "compare":
				cmdCompare(args, json);
				break;
			default:
				userError(
					`unknown command "${command}" — run ruah-eval --help for usage`,
					json,
				);
		}
	} catch (err) {
		if (err instanceof UserError) {
			userError(err.message, json);
			return;
		}
		throw err;
	}
}

main().catch((err: unknown) => {
	const detail = err instanceof Error ? err.message : String(err);
	console.error(`Internal error: ${detail}`);
	process.exit(2);
});
