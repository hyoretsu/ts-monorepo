import { expect, test } from "bun:test";
import {
	commandsOf,
	excerpt,
	failedJobs,
	failedStep,
	fenced,
	report,
	stepLines,
	uniqueCommands,
	variantOf,
} from "../testing/ci-failures";

const job = (name: string, conclusion: string | null) => ({ conclusion, html_url: "", id: 1, name });

test("only the jobs that failed by themselves are reported", () => {
	const jobs = [
		job("CI / Tests / backend (e2e tests)", "failure"),
		job("CI / Tests / sql (e2e tests)", "success"),
		job("Build images / backend (image)", "cancelled"),
		job("CI / Passed", "failure"),
		job("Failures / Report failures", null),
	];
	expect(failedJobs(jobs).map(({ name }) => name)).toEqual(["CI / Tests / backend (e2e tests)"]);
});

test("each check has the command that repeats it, and setup failures have none", () => {
	const turbo = (task: string, name: string) => [["bunx", "turbo", "run", task, `--filter=${name}`]];
	expect(commandsOf("CI / Tests / backend (integration tests)", "Run tests")).toEqual([
		["bun", "scripts/test-runner.ts", "backend", "integration"],
	]);
	expect(commandsOf("CI / Script tests", "Run the script tests")).toEqual([["bun", "run", "test:scripts"]]);
	expect(commandsOf("CI / Type-check / @template/domain (types)", "Check types")).toEqual(
		turbo("check-types", "@template/domain"),
	);
	expect(commandsOf("Build images / worker (image)", "Build and publish")).toEqual(
		turbo("build", "backend"),
	);
	expect(commandsOf("Build images / frontend (image)", "Build and publish")).toEqual(
		turbo("build", "frontend"),
	);
	expect(commandsOf("CI / Tests / frontend (browser scenarios)", "Run the browser scenarios")).toEqual([
		["bun", "-F", "frontend", "test:e2e"],
	]);
	expect(commandsOf("CI / Native tests / site-update (Rust tests)", "Run tests")[0]?.[0]).toBe("cargo");
	expect(commandsOf("CI / Tests / backend (e2e tests)", "Set up Bun and install dependencies")).toEqual([]);
});

test("a failure of one brand variant is repeated for that variant", () => {
	const job = "Build images / frontend (image)-brand-2";
	const [step, commands] = ["Build and publish", commandsOf(job, "Build and publish")];
	expect(commands).toEqual([["bunx", "turbo", "run", "build", "--filter=frontend"]]);
	expect(variantOf(job)).toBe("brand-2");
	expect(variantOf("CI / Tests / backend (e2e tests)")).toBe("");
	expect(report([{ commands, excerpt: "e", job, step, url: "u", variant: variantOf(job) }])).toContain(
		"Repeat with `VARIANT=brand-2 bunx turbo run build --filter=frontend`",
	);
});

test("every check that runs in CI can be repeated from the name of its job and step", async () => {
	const workflow = async (name: string) =>
		(
			Bun.YAML.parse(
				await Bun.file(`${import.meta.dir}/../../.github/workflows/${name}.yml`).text(),
			) as { jobs: Record<string, { name: string; steps?: { name?: string }[] }> }
		).jobs;
	const [checksWorkflow, imagesWorkflow] = await Promise.all(["checks", "images"].map(workflow));
	// nightly.yml calls images.yml from its "Build images" job, which prefixes the names.
	const images = { ...imagesWorkflow.images!, name: `Build images / ${imagesWorkflow.images!.name}` };
	const jobs = [...Object.values(checksWorkflow), images];
	const values: Record<string, string> = {
		"matrix.package": "backend",
		"matrix.service": "worker",
		"matrix.target.category": "e2e",
		"matrix.target.package": "backend",
		"matrix.variant.suffix": "-brand",
	};
	const checks = jobs.filter(({ name, steps }) => steps && name !== "Passed");
	expect(checks.length).toBeGreaterThanOrEqual(8);
	for (const { name, steps } of checks) {
		const job = name.replace(/\$\{\{ ([\w.]+) \}\}/g, (_, key: string) => values[key]!);
		expect([job, steps!.some(step => commandsOf(job, step.name ?? "").length)]).toEqual([job, true]);
		if (name.includes("suffix")) expect(variantOf(job)).toBe("brand");
	}
});

test("the log is cut to the failed step", () => {
	const step = failedStep({
		...job("x", "failure"),
		steps: [
			{ completed_at: "2026-01-01T00:00:05Z", conclusion: "success", name: "a", started_at: null },
			{
				completed_at: "2026-01-01T00:00:10Z",
				conclusion: "failure",
				name: "b",
				started_at: "2026-01-01T00:00:06Z",
			},
		],
	});
	const log = [
		"\uFEFF2026-01-01T00:00:01.0000000Z setup",
		"2026-01-01T00:00:07.0000000Z \u001b[31m(fail)\u001b[0m adds",
		"continued",
		"2026-01-01T00:00:10.5000000Z ##[error]exit 1",
		"2026-01-01T00:00:12.0000000Z cleanup",
	].join("\n");
	expect(stepLines(log, step)).toEqual(["(fail) adds", "continued", "##[error]exit 1"]);
});

test("the excerpt keeps failures far from the end and has a limit", () => {
	const lines = Array.from({ length: 1000 }, (_, index) => `line ${index}`);
	lines[100] = "(fail) early";
	const text = excerpt(lines);
	expect(text).toContain("line 90\n");
	expect(text).toContain("(fail) early");
	expect(text).toContain("line 999");
	expect(text).not.toContain("line 500");
	expect(excerpt(Array.from({ length: 5000 }, () => "error")).split("\n").length).toBeLessThanOrEqual(302);
});

test("the report survives backticks in logs and commands are not repeated", () => {
	expect(fenced("a\n```\nb").startsWith("````text\n")).toBe(true);
	const failure = {
		commands: [["bun", "run", "x"]],
		excerpt: "e",
		job: "j",
		step: "s",
		url: "https://example.com",
		variant: "",
	};
	expect(uniqueCommands([failure, { ...failure, job: "k" }])).toEqual([["bun", "run", "x"]]);
	expect(report([{ ...failure, commands: [] }])).toContain("Failed before the check itself ran");
});
