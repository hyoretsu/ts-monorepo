import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const available = Boolean(Bun.which("sops") && Bun.which("age-keygen") && Bun.which("git"));
const script = new URL("../sops-add.ts", import.meta.url).pathname;

let root = "";
let keyFile: Record<"a" | "b" | "c", string>;
let pub: Record<"a" | "b" | "c", string>;

function run(cmd: string[], keyName: "a" | "b" | "c" | null, input?: string) {
	const result = Bun.spawnSync(cmd, {
		cwd: root,
		env: { ...process.env, ...(keyName ? { SOPS_AGE_KEY_FILE: keyFile[keyName] } : {}) },
		stdin: input === undefined ? undefined : new TextEncoder().encode(input),
	});
	return {
		code: result.exitCode,
		out: result.stdout.toString() + result.stderr.toString(),
	};
}

const add = (key: string, args: string[], as: "a" | "b" | "c" = "a") =>
	run(["bun", script, key, ...args], as);

// Output is discarded by the exit code check: secret values are never read.
const canDecrypt = (file: string, as: "a" | "b" | "c") =>
	run(["sops", "decrypt", "--output-type", "dotenv", file], as).code === 0;

beforeAll(async () => {
	if (!available) return;
	root = await mkdtemp(join(tmpdir(), "template-sops-add-"));
	keyFile = { a: join(root, "a.txt"), b: join(root, "b.txt"), c: join(root, "c.txt") };
	pub = { a: "", b: "", c: "" };
	for (const name of ["a", "b", "c"] as const) {
		Bun.spawnSync(["age-keygen", "-pq=false", "-o", keyFile[name]]);
		pub[name] = Bun.spawnSync(["age-keygen", "-y", keyFile[name]]).stdout.toString().trim();
	}
	run(["git", "init", "-q"], null);
	await writeFile(
		join(root, ".sops.yaml"),
		[
			"creation_rules:",
			"  - path_regex: ^dev\\.enc\\.env$",
			`    age: ${pub.a}`,
			"  - path_regex: ^prod\\.enc\\.env$",
			`    age: ${pub.a}`,
			"",
		].join("\n"),
	);
	for (const name of ["dev.enc.env", "prod.enc.env"]) {
		const enc = Bun.spawnSync(
			[
				"sops",
				"encrypt",
				"--filename-override",
				name,
				"--input-type",
				"dotenv",
				"--output-type",
				"dotenv",
				"/dev/stdin",
			],
			{
				cwd: root,
				env: { ...process.env, SOPS_AGE_KEY_FILE: keyFile.a },
				stdin: new TextEncoder().encode("TOKEN=throwaway\n"),
			},
		);
		await writeFile(join(root, name), enc.stdout);
	}
	run(["git", "add", "-A"], null);
	run(
		[
			"git",
			"-c",
			"user.name=t",
			"-c",
			"user.email=t@t",
			"-c",
			"commit.gpgsign=false",
			"commit",
			"-qm",
			"init",
		],
		null,
	);
});

afterAll(async () => {
	if (root) await rm(root, { force: true, recursive: true });
});

test("grants a key to the selected files only", async () => {
	if (!available) return;
	expect(canDecrypt("dev.enc.env", "b")).toBe(false);
	const before = await Bun.file(join(root, "dev.enc.env")).text();

	const dry = add(pub.b, ["--to", "dev", "--dry-run"]);
	expect(dry.code).toBe(0);
	expect(await Bun.file(join(root, "dev.enc.env")).text()).toBe(before);
	expect(await Bun.file(join(root, ".sops.yaml")).text()).not.toContain(pub.b);

	const granted = add(pub.b, ["--to", "dev", "--yes"]);
	expect(granted.code).toBe(0);
	expect(canDecrypt("dev.enc.env", "b")).toBe(true);
	expect(canDecrypt("prod.enc.env", "b")).toBe(false);
	expect(canDecrypt("dev.enc.env", "a")).toBe(true);

	const repeat = add(pub.b, ["--to", "dev", "--yes"]);
	expect(repeat.out).toContain("already a recipient");
});

test("a non-recipient cannot grant access", () => {
	if (!available) return;
	const denied = add(pub.c, ["--to", "prod", "--yes"], "b");
	expect(denied.code).toBe(1);
	expect(canDecrypt("prod.enc.env", "c")).toBe(false);
});

test("rejects invalid keys and a missing selector", () => {
	if (!available) return;
	expect(add(`age1pq1${"q".repeat(60)}`, ["--to", "dev", "--yes"]).code).toBe(2);
	expect(add("garbage", ["--to", "dev", "--yes"]).code).toBe(2);
	expect(add(pub.c, ["--yes"]).code).toBe(2);
});
