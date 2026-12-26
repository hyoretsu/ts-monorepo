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

const running = { BETTER_AUTH_SECRETS: productionSecret, NODE_ENV: "test" };

/** Resolves with the port once the API listens, leaving a request open with only half of its body sent. */
async function openRequest(api: ReturnType<typeof start>) {
	let output = "";
	const decoder = new TextDecoder();
	for await (const chunk of api.stdout) {
		output += decoder.decode(chunk);
		if (/running at .*:\d+/.test(output)) break;
	}
	const port = Number(/running at .*:(\d+)/.exec(output)?.[1]);
	let response = "";
	const answered = Promise.withResolvers<string>();
	const socket = await Bun.connect({
		hostname: "127.0.0.1",
		port,
		socket: {
			data: (_, data) => {
				response += data.toString();
				answered.resolve(response);
			},
		},
	});
	const body = JSON.stringify({ name: "Shutdown" });
	socket.write(
		`POST /example/ HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body.slice(0, 5)}`,
	);
	await Bun.sleep(300);
	return { answered: answered.promise, finish: () => socket.write(body.slice(5)), port };
}

test("the API answers the requests in flight before exiting and serves no new ones", async () => {
	const api = start(["src/main.ts"], running);
	const request = await openRequest(api);
	api.kill("SIGTERM");
	await Bun.sleep(300);
	expect(api.exitCode).toBeNull();
	await expect(
		fetch(`http://127.0.0.1:${request.port}/health`, { signal: AbortSignal.timeout(500) }),
	).rejects.toThrow();
	request.finish();
	expect(await request.answered).toStartWith("HTTP/1.1 401");
	expect(await api.exited).toBe(0);
});

test("a request that never finishes cannot hold the API past the shutdown deadline", async () => {
	const api = start(["src/main.ts"], { ...running, SHUTDOWN_TIMEOUT_MS: "500" });
	await openRequest(api);
	const startedAt = performance.now();
	api.kill("SIGTERM");
	expect(await api.exited).toBe(0);
	expect(performance.now() - startedAt).toBeWithin(400, 5000);
	expect(await new Response(api.stderr).text()).toContain("Shutdown deadline reached");
});

test("the worker drains and exits on SIGTERM", async () => {
	const worker = start(["src/worker.ts"], running);
	await Bun.sleep(3000);
	expect(worker.exitCode).toBeNull();
	const startedAt = performance.now();
	worker.kill("SIGTERM");
	expect(await worker.exited).toBe(0);
	expect(performance.now() - startedAt).toBeLessThan(5000);
	expect(await new Response(worker.stderr).text()).toBe("");
});
