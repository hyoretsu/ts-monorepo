import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const sha = "0".repeat(40);
const digest = (character: string) => `sha256:${character.repeat(64)}`;
let folder: string;

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "image-tags-"));
	mkdirSync(join(folder, "bin"));
	mkdirSync(join(folder, "digests"));
	// A registry where every image has the same `nightly`; `docker buildx imagetools create` is only recorded.
	writeFileSync(
		join(folder, "bin/docker"),
		`#!/bin/sh
case "$*" in
	*" create "*) echo "$*" >> "${folder}/created" ;;
	*:nightly*) echo '${digest("a")}' ;;
esac
`,
		{ mode: 0o755 },
	);
});
afterEach(() => rmSync(folder, { force: true, recursive: true }));

const run = (command: string[], env: Record<string, string>) =>
	Bun.spawnSync(command, {
		cwd: root,
		env: {
			GITHUB_OUTPUT: join(folder, "output"),
			GITHUB_SHA: sha,
			GITHUB_STEP_SUMMARY: join(folder, "summary"),
			PATH: `${folder}/bin:${process.env.PATH}`,
			PYTHONDONTWRITEBYTECODE: "1",
			...env,
		},
	});

function plan(env: Record<string, string>) {
	const { exitCode, stderr } = run(["python3", ".github/scripts/plan-cd.py"], env);
	if (exitCode) throw new Error(stderr.toString());
	return Object.fromEntries(
		readFileSync(join(folder, "output"), "utf8")
			.trim()
			.split("\n")
			.map(line => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
	);
}
const tag = (matrix: string) =>
	run(["bash", ".github/scripts/tag-images.sh", join(folder, "digests")], {
		MATRIX: matrix,
		REPOSITORY: "ghcr.io/Owner/app",
	});

test("built images of every variant become nightly; unaffected ones only get the commit's tag", () => {
	const { builds, matrix } = plan({
		TARGET: "affected",
		TASKS: '{"build":["frontend"]}',
		VARIANTS: "one\ntwo",
	});
	expect(JSON.parse(matrix)).toHaveLength(6);
	expect(JSON.parse(builds).map((item: { variant: { slug: string } }) => item.variant.slug)).toEqual([
		"one",
		"two",
	]);
	writeFileSync(join(folder, "digests/frontend-one"), `${digest("b")}\n`);
	writeFileSync(join(folder, "digests/frontend-two"), `${digest("c")}\n`);
	expect(tag(matrix).exitCode).toBe(0);
	const created = readFileSync(join(folder, "created"), "utf8").trim().split("\n");
	const image = (name: string) => `ghcr.io/owner/app_${name}`;
	expect(created).toHaveLength(6);
	expect(created).toContain(
		`buildx imagetools create --tag ${image("backend-one")}:sha-${sha} ${image("backend-one")}@${digest("a")}`,
	);
	for (const [name, source] of [
		["frontend-one", "b"],
		["frontend-two", "c"],
	] as const)
		expect(created).toContain(
			`buildx imagetools create --tag ${image(name)}:sha-${sha} --tag ${image(name)}:nightly ${image(name)}@${digest(source)}`,
		);
});

test("no tag moves when one image is missing", () => {
	const { matrix } = plan({ TARGET: "all", TASKS: "{}" });
	writeFileSync(join(folder, "digests/backend"), digest("b"));
	expect(tag(matrix).exitCode).not.toBe(0);
	expect(existsSync(join(folder, "created"))).toBe(false);
});

test("the stable release looks up the CI verdict by the name the nightly run gives it", async () => {
	const workflow = (name: string) => Bun.file(join(root, ".github/workflows", name)).text();
	const [nightly, checks, stable] = await Promise.all(
		["nightly.yml", "checks.yml", "stable.yml"].map(workflow),
	);
	const { ci } = (Bun.YAML.parse(nightly!) as { jobs: Record<string, { name: string; uses: string }> })
		.jobs;
	const { passed } = (Bun.YAML.parse(checks!) as { jobs: Record<string, { name: string }> }).jobs;
	expect(ci?.uses).toBe("./.github/workflows/checks.yml");
	expect(stable).toContain(`.name == "${ci?.name} / ${passed?.name}"`);
});
