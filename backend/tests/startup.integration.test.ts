import "./setup";
import { expect, test } from "bun:test";
import { resolve } from "node:path";

const cwd = resolve(import.meta.dir, "..");
const productionSecret = "1:disposable-production-secret-with-more-than-32-characters";

function start(args: string[], env: Record<string, string | undefined>) {
	return Bun.spawn(["bun", ...args], {
		cwd,
		env: { ...process.env, NODE_ENV: "production", PORT: "0", ...env },
		stderr: "pipe",
		stdout: "pipe",
	});
}

for (const [name, secret] of [
	["missing", undefined],
	["blank", ""],
	["the public default", "1:local-template-development-secret-change-before-production"],
	[
		"rotated but still accepting the public default",
		`2:${productionSecret.slice(2)},1:local-template-development-secret-change-before-production`,
	],
] as const)
	test(`the API refuses to start in production when the auth secret is ${name}`, async () => {
		const api = start(["src/main.ts"], { BETTER_AUTH_SECRETS: secret });
		const [stderr, stdout, code] = await Promise.all([
			new Response(api.stderr).text(),
			new Response(api.stdout).text(),
			api.exited,
		]);
		expect(code).not.toBe(0);
		expect(stderr).toContain("BETTER_AUTH_SECRETS is unset or contains the public default");
		expect(stderr).not.toContain(productionSecret.slice(2));
		expect(stdout).not.toContain("running at");
	});

test("the application still loads in production without secrets, as the OpenAPI export and builds do", async () => {
	const load = start(["-e", 'await import("./src/server"); process.exit(0);'], {
		BETTER_AUTH_SECRETS: undefined,
	});
	expect(await load.exited).toBe(0);
});
