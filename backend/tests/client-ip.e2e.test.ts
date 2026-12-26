import "./setup";
import { afterAll, expect, test } from "bun:test";
import { server } from "../src/server";
import { cache } from "../src/shared/infra/cache";
import { createClientIp } from "../src/shared/infra/elysia/clientIp";
import { queryRaw } from "../src/shared/infra/sql";

server.listen({ hostname: "127.0.0.1", port: 0 });
const origin = `http://127.0.0.1:${server.server!.port}`;
afterAll(async () => {
	await server.stop(true);
	await cache.close();
});

const resolve = (
	peer: string,
	headers: Record<string, string>,
	trustedProxies = "",
	header = "x-forwarded-for",
) =>
	createClientIp({ header, trustedProxies })(new Request("http://localhost", { headers }), {
		requestIP: () => ({ address: peer }),
	});

test("forwarding headers are believed only from trusted proxies, from the right", () => {
	const forwarded = { "x-forwarded-for": "1.1.1.1, 203.0.113.7, 10.42.0.9" };
	expect(resolve("198.51.100.4", forwarded)).toBe("198.51.100.4");
	expect(resolve("198.51.100.4", forwarded, "10.42.0.0/16")).toBe("198.51.100.4");
	expect(resolve("::ffff:10.42.0.1", forwarded, "10.42.0.0/16")).toBe("203.0.113.7");
	expect(resolve("10.42.0.1", { "x-forwarded-for": "junk" }, "10.42.0.0/16")).toBe("10.42.0.1");
	expect(resolve("10.42.0.1", {}, "10.42.0.0/16")).toBe("10.42.0.1");
	expect(resolve("fd00::1", { "x-forwarded-for": "2001:db8::7" }, "10.42.0.0/16, fd00::/8")).toBe(
		"2001:db8::7",
	);
	expect(
		resolve(
			"10.42.0.1",
			{ ...forwarded, "cf-connecting-ip": "192.0.2.5" },
			"10.42.0.1",
			"cf-connecting-ip",
		),
	).toBe("192.0.2.5");
	for (const invalid of ["10.0.0.0/33", "proxy.local", "10.0.0.0/8/8", "10.0.0.0/"])
		expect(() => resolve("10.0.0.1", {}, invalid)).toThrow("Invalid TRUSTED_PROXIES entry");
});

test("a client cannot forge the address in its session or escape the auth rate limit", async () => {
	const forged = (attempt: number) => ({
		"content-type": "application/json",
		origin: "http://localhost:5173",
		"x-forwarded-for": `203.0.113.${attempt}`,
		"x-real-ip": `203.0.113.${attempt}`,
		"x-verified-client-ip": `203.0.113.${attempt}`,
	});
	const email = `${crypto.randomUUID()}@example.com`;
	const signUp = await fetch(`${origin}/auth/sign-up/email`, {
		body: JSON.stringify({ email, name: "Test", password: "local-test-password" }),
		headers: forged(1),
		method: "POST",
	});
	expect(signUp.status).toBe(200);
	const [session] = await queryRaw<{ ipAddress: string }>(
		'SELECT s."ipAddress" FROM "session" s JOIN "user" u ON u.id = s."userId" WHERE u.email = $1',
		[email],
	);
	expect(session?.ipAddress).toBe("127.0.0.1");

	const statuses: number[] = [];
	for (let attempt = 2; attempt <= 31; attempt++)
		statuses.push((await fetch(`${origin}/auth/get-session`, { headers: forged(attempt) })).status);
	expect(statuses.slice(0, 29).every(status => status === 200)).toBe(true);
	expect(statuses.at(-1)).toBe(429);
});
