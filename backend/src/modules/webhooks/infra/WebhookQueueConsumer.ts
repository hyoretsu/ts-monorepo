import {
	DeleteMessageBatchCommand,
	type Message,
	ReceiveMessageCommand,
	SQSClient,
} from "@aws-sdk/client-sqs";
import type { WebhookHandler } from "../domain/WebhookHandler";
import { parseWebhookQueueMessage } from "../domain/WebhookQueueMessage";

export interface WebhookQueueClient {
	delete(ids: { id: string; receipt: string }[]): Promise<void>;
	receive(): Promise<Message[]>;
}

export const sqsWebhookQueue = (queueUrl: string, client = new SQSClient({})): WebhookQueueClient => ({
	async delete(ids) {
		if (!ids.length) return;
		await client.send(
			new DeleteMessageBatchCommand({
				Entries: ids.map(({ id, receipt }) => ({ Id: id, ReceiptHandle: receipt })),
				QueueUrl: queueUrl,
			}),
		);
	},
	async receive() {
		const result = await client.send(
			new ReceiveMessageCommand({ MaxNumberOfMessages: 10, QueueUrl: queueUrl, WaitTimeSeconds: 20 }),
		);
		return result.Messages ?? [];
	},
});

type Rejection = "bad_signature" | "disabled_source" | "malformed" | "unknown_source";

/**
 * Drains the edge queue into the registered `WebhookHandler`s. The sender already got its 200, so the queue holds the
 * only copy: a message is deleted only after its handler succeeded, or when it is malformed and can never succeed.
 * Anything else, including an unknown or disabled source and a failed signature (a deployment or secret mismatch that
 * can be fixed), returns after the visibility timeout until the queue's redrive policy moves it to the DLQ.
 */
export class WebhookQueueConsumer {
	private running = false;
	constructor(
		private readonly queue: WebhookQueueClient,
		private readonly handlers: Readonly<Record<string, WebhookHandler>>,
		private readonly onError: (error: unknown) => void = error =>
			console.error("Webhook queue consumer failed", error),
		private readonly pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
	) {}

	/** Handles one received batch; returns how many messages were removed from the queue. */
	async drain(messages: Message[]) {
		const done = await Promise.all(messages.map(message => this.process(message)));
		const settled = messages.flatMap((message, index) =>
			done[index] && message.MessageId && message.ReceiptHandle
				? [{ id: message.MessageId, receipt: message.ReceiptHandle }]
				: [],
		);
		await this.queue.delete(settled);
		return settled.length;
	}

	/** Resolves to whether the message can leave the queue. */
	private async process(message: Message) {
		const parsed = parseWebhookQueueMessage(message.Body ?? "");
		if (!parsed) {
			this.reject(message, "malformed");
			return true;
		}
		try {
			const handler = Object.hasOwn(this.handlers, parsed.source) ? this.handlers[parsed.source] : null;
			if (!handler) return this.reject(message, "unknown_source", parsed.source);
			if (!handler.enabled()) return this.reject(message, "disabled_source", parsed.source);
			// The Lambda already verified; checking again keeps the queue from becoming an unauthenticated entry point.
			if (!handler.verify(parsed.body, new Headers(parsed.headers)))
				return this.reject(message, "bad_signature", parsed.source);
			await handler.handle(parsed.body);
			return true;
		} catch (error) {
			this.onError(error);
			return false;
		}
	}

	/** Never logs the body, headers or secrets. An error record, because others leave the console while exporting. */
	private reject(message: Message, reason: Rejection, source?: string) {
		console.error(
			JSON.stringify({
				action: reason === "malformed" ? "deleted" : "kept",
				messageId: message.MessageId,
				reason,
				source: source?.slice(0, 64),
				type: "webhook_rejected",
			}),
		);
		return false;
	}

	async run() {
		this.running = true;
		while (this.running) {
			try {
				await this.drain(await this.queue.receive());
			} catch (error) {
				this.onError(error);
				await this.pause(5_000);
			}
		}
	}
	stop() {
		this.running = false;
	}
}
