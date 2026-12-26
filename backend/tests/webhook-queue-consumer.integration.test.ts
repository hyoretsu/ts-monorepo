import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { Message } from "@aws-sdk/client-sqs";
import type { WebhookHandler } from "../src/modules/webhooks/domain/WebhookHandler";
import { WebhookQueueConsumer } from "../src/modules/webhooks/infra/WebhookQueueConsumer";

const message = (id: string, body: unknown): Message => ({
	Body: typeof body === "string" ? body : JSON.stringify(body),
	MessageId: id,
	ReceiptHandle: `r-${id}`,
});
const envelope = (source = "x", signature = "ok") => ({
	body: '{"a":1}',
	headers: { "x-sig": signature },
	receivedAt: "2026-01-01T00:00:00.000Z",
	source,
});

const setup = (handle: WebhookHandler["handle"] = async () => {}) => {
	const deleted: string[] = [];
	const handled: string[] = [];
	const errors: unknown[] = [];
	const handler: WebhookHandler = {
		enabled: () => true,
		handle: async body => {
			handled.push(body);
			await handle(body);
		},
		verify: (_body, headers) => headers.get("x-sig") === "ok",
	};
	const consumer = new WebhookQueueConsumer(
		{ delete: async ids => void deleted.push(...ids.map(({ id }) => id)), receive: async () => [] },
		{
			broken: {
				...handler,
				verify: () => {
					throw new Error("missing secret");
				},
			},
			off: { ...handler, enabled: () => false },
			x: handler,
		},
		error => errors.push(error),
	);
	return { consumer, deleted, errors, handled };
};

describe("WebhookQueueConsumer", () => {
	afterEach(() => {
		mock.restore();
	});

	test("handles a valid message and deletes it", async () => {
		const { consumer, deleted, handled } = setup();
		expect(await consumer.drain([message("1", envelope())])).toBe(1);
		expect(handled).toEqual(['{"a":1}']);
		expect(deleted).toEqual(["1"]);
	});

	test("keeps a message whose handler failed so the queue retries it", async () => {
		const { consumer, deleted, errors } = setup(async () => {
			throw new Error("db down");
		});
		expect(await consumer.drain([message("1", envelope()), message("2", envelope())])).toBe(0);
		expect(deleted).toEqual([]);
		expect(errors).toHaveLength(2);
	});

	test("deletes only malformed messages and keeps every other rejection for the DLQ", async () => {
		const logged = spyOn(console, "error").mockImplementation(() => undefined);
		const { consumer, deleted, handled } = setup();
		await consumer.drain([
			message("garbage", "not json private-body"),
			message("unknown", envelope("other")),
			message("forged", envelope("x", "private-signature")),
			message("disabled", envelope("off")),
		]);
		expect(handled).toEqual([]);
		expect(deleted).toEqual(["garbage"]);
		const records = logged.mock.calls.map(([line]) => JSON.parse(line as string));
		expect(
			records.map(({ action, messageId, reason, source }) => [messageId, reason, action, source]),
		).toEqual([
			["garbage", "malformed", "deleted", undefined],
			["unknown", "unknown_source", "kept", "other"],
			["forged", "bad_signature", "kept", "x"],
			["disabled", "disabled_source", "kept", "off"],
		]);
		expect(logged.mock.calls.flat().join("\n")).not.toMatch(/private-|a\\*":1|x-sig/);
	});

	test("a check that throws keeps its message without holding back the batch", async () => {
		const { consumer, deleted, errors } = setup();
		await consumer.drain([message("1", envelope("broken")), message("2", envelope())]);
		expect(deleted).toEqual(["2"]);
		expect(errors).toHaveLength(1);
	});

	test("a failure does not hold back the rest of the batch", async () => {
		let calls = 0;
		const { consumer, deleted } = setup(async () => {
			if (++calls === 1) throw new Error("first fails");
		});
		await consumer.drain([message("1", envelope()), message("2", envelope())]);
		expect(deleted).toEqual(["2"]);
	});
});
