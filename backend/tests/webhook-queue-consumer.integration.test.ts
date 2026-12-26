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

	test("stopping ends the long poll but finishes and deletes the batch in progress", async () => {
		const started = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const deleted: string[] = [];
		const errors: unknown[] = [];
		const handler: WebhookHandler = {
			enabled: () => true,
			handle: async () => {
				started.resolve();
				await finish.promise;
			},
			verify: () => true,
		};
		let batches = [[message("1", envelope())]];
		const queue = {
			delete: async (ids: { id: string }[]) => void deleted.push(...ids.map(({ id }) => id)),
			receive: (signal: AbortSignal) => {
				const [batch, ...rest] = batches;
				batches = rest;
				if (batch) return Promise.resolve(batch);
				return new Promise<Message[]>((_, reject) => {
					signal.addEventListener("abort", () => reject(signal.reason), { once: true });
					polling.resolve();
				});
			},
		};
		const polling = Promise.withResolvers<void>();
		const busy = new WebhookQueueConsumer(queue, { x: handler }, error => errors.push(error));
		void busy.run();
		await started.promise;
		let stopped = false;
		const stopping = busy.stop().then(() => {
			stopped = true;
		});
		await Bun.sleep(20);
		expect(stopped).toBe(false);
		finish.resolve();
		await stopping;
		expect(deleted).toEqual(["1"]);

		const idle = new WebhookQueueConsumer(queue, { x: handler }, error => errors.push(error));
		void idle.run();
		await polling.promise;
		await idle.stop();
		expect(errors).toEqual([]);
	});
});
