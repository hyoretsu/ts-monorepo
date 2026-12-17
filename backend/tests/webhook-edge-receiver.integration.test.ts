import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { createWebhookReceiver } from "../src/lambda/webhooks";
import type { WebhookQueueMessage } from "../src/modules/webhooks/domain/WebhookQueueMessage";

const sign = (body: string) => createHmac("sha256", "secret").update(body).digest("hex");
const registry = {
	test: {
		headers: ["x-signature"],
		verify: (body: string, headers: Record<string, string | undefined>) =>
			headers["x-signature"] === sign(body),
	},
};
const body = JSON.stringify({ event: "ping" });
const at = () => new Date("2026-01-01T00:00:00.000Z");

const setup = (fail = false) => {
	const sent: WebhookQueueMessage[] = [];
	const receive = createWebhookReceiver(
		async message => {
			if (fail) throw new Error("sqs down");
			sent.push(message);
		},
		at,
		registry,
	);
	return { receive, sent };
};
const event = (over: Record<string, unknown> = {}) => ({
	body,
	headers: { "X-Signature": sign(body) },
	rawPath: "/webhooks/test",
	...over,
});

describe("webhook edge receiver", () => {
	test("queues a verified delivery and acknowledges it", async () => {
		const { receive, sent } = setup();
		expect((await receive(event())).statusCode).toBe(200);
		expect(sent).toEqual([
			{
				body,
				headers: { "x-signature": sign(body) },
				receivedAt: "2026-01-01T00:00:00.000Z",
				source: "test",
			},
		]);
	});

	test("decodes a base64 body before verifying", async () => {
		const { receive, sent } = setup();
		const result = await receive(
			event({ body: Buffer.from(body).toString("base64"), isBase64Encoded: true }),
		);
		expect(result.statusCode).toBe(200);
		expect(sent[0]?.body).toBe(body);
	});

	test("rejects bad signatures, unknown sources and oversized bodies without queueing", async () => {
		const { receive, sent } = setup();
		expect((await receive(event({ headers: {} }))).statusCode).toBe(401);
		expect((await receive(event({ body: `${body} ` }))).statusCode).toBe(401);
		expect((await receive(event({ rawPath: "/webhooks/other" }))).statusCode).toBe(404);
		expect((await receive(event({ body: "x".repeat(20_000) }))).statusCode).toBe(413);
		expect(sent).toEqual([]);
	});

	test("answers 5xx when the queue is unavailable so the sender retries", async () => {
		expect((await setup(true).receive(event())).statusCode).toBe(503);
	});
});
