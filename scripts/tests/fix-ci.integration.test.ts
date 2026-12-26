import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Failure } from "../testing/ci-failures";

const root = resolve(import.meta.dir, "../..");
const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: root }).stdout.toString().trim();
let folder: string;

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "fix-ci-"));
	mkdirSync(join(folder, "bin"));
	mkdirSync(join(folder, "report"));
});
afterEach(() => rmSync(folder, { force: true, recursive: true }));

const failure = (commands: string[][]): Failure => ({
	commands,
	excerpt: "",
	job: "CI / Tests / backend (e2e tests)",
	step: "Run tests",
	url: "https://example.com",
	variant: "",
});
const check = failure([["bun", "scripts/test-runner.ts", "backend", "e2e"]]);

/** What `find` decides for a run, against a stand-in for `gh`. */
function find(failures: Failure[], { attempt = 1, branch = "main", environments = "", sha = head } = {}) {
	writeFileSync(join(folder, "report/failures.json"), JSON.stringify({ attempt, failures }));
	writeFileSync(
		join(folder, "bin/gh"),
		`#!/bin/sh
case "$*" in
	"run view "*) echo "${sha} ${branch} push" ;;
	*artifacts*) echo 1 ;;
	*environments*) echo "${environments}" ;;
	"pr list "*) echo "[]" ;;
esac
`,
		{ mode: 0o755 },
	);
	const output = join(folder, "output");
	writeFileSync(output, "");
	const { exitCode } = Bun.spawnSync(["bun", "scripts/fix-ci.ts", "find", join(folder, "report")], {
		cwd: root,
		env: {
			...process.env,
			GITHUB_OUTPUT: output,
			PATH: `${folder}/bin:${process.env.PATH}`,
			RUN_ID: "7",
		},
	});
	return exitCode
		? "refused"
		: Object.fromEntries(
				readFileSync(output, "utf8")
					.trim()
					.split("\n")
					.map(line => line.split("=")),
			);
}

test("no agent runs until the bootstrap has created its environment", () => {
	expect(find([check])).toEqual({ action: "" });
	expect(find([check], { environments: "infra-plan" })).toEqual({ action: "" });
	expect(find([check], { environments: "ai-workflows" })).toEqual({
		action: "fix",
		branch: "fix-ci/7",
		head: "",
	});
});

test("jobs that failed before their check run again once, and only for the current main", () => {
	expect(find([failure([])])).toEqual({ action: "rerun" });
	expect(find([failure([])], { attempt: 2 })).toEqual({ action: "" });
	expect(find([failure([])], { sha: "0".repeat(40) })).toEqual({ action: "" });
});

test("nothing is attempted for scripts, which a fix may not change, nor for other branches", () => {
	const environments = "ai-workflows";
	expect(find([failure([["bun", "run", "test:scripts"]])], { environments })).toEqual({ action: "" });
	expect(find([check], { branch: "feature", environments })).toBe("refused");
});
