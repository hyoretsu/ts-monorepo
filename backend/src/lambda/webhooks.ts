import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import type { WebhookQueueMessage } from "../modules/webhooks/domain/WebhookQueueMessage";

/**
 * Edge receiver for inbound webhooks, deployed as an AWS Lambda (Function URL or API Gateway HTTP API, payload
 * v2). It authenticates the delivery and parks it in SQS; nothing else, so a slow or down API, database or broker
 * never costs a webhook. The worker drains the queue (`WebhookQueueConsumer`) through the `WebhookHandler`s
 * registered in `modules/webhooks/infra/handlers.ts`. Bundled by `bun run export` into
 * `out/lambda/webhooks/index.mjs`.
 *
 * Env: `WEBHOOK_QUEUE_URL`, plus whatever each source's `verify` reads, optional `AWS_REGION` (set by Lambda).
 */
const MAX_BODY_BYTES = 16_384;

interface SourceConfig {
	/** Headers copied into the queue message (lowercased). */
	headers: string[];
	verify(body: string, headers: Record<string, string | undefined>): boolean;
}
/**
 * Path segment (`/webhooks/<source>`, same key as in `webhookHandlers`) -> source. Register one entry per source:
 *
 *   example: {
 *     headers: ["x-signature"],
 *     verify: (body, headers) => isValidSignature(body, headers["x-signature"], process.env.EXAMPLE_SECRET),
 *   },
 *
 * `headers` lists the headers the worker-side `WebhookHandler.verify` reads; `verify` must fail closed.
 */
const sources: Record<string, SourceConfig> = {};

export interface WebhookEvent {
	body?: string | null;
	headers?: Record<string, string | undefined>;
	isBase64Encoded?: boolean;
	rawPath?: string;
}
export interface WebhookResult {
	body: string;
	headers: { "content-type": "application/json" };
	statusCode: number;
}
const respond = (statusCode: number, body: object): WebhookResult => ({
	body: JSON.stringify(body),
	headers: { "content-type": "application/json" },
	statusCode,
});

export const createWebhookReceiver =
	(
		send: (message: WebhookQueueMessage) => Promise<void>,
		now = () => new Date(),
		registry: Readonly<Record<string, SourceConfig>> = sources,
	) =>
	async (event: WebhookEvent): Promise<WebhookResult> => {
		const source = (event.rawPath ?? "").split("/").filter(Boolean).pop() ?? "";
		const config = Object.hasOwn(registry, source) ? registry[source] : null;
		if (!config) return respond(404, { error: "Not found" });
		const raw = event.body ?? "";
		const body = event.isBase64Encoded ? Buffer.from(raw, "base64").toString("utf8") : raw;
		if (Buffer.byteLength(body) > MAX_BODY_BYTES) return respond(413, { error: "Body too large" });
		const headers = Object.fromEntries(
			Object.entries(event.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]),
		);
		if (!config.verify(body, headers)) return respond(401, { error: "Invalid signature" });
		try {
			await send({
				body,
				headers: Object.fromEntries(
					config.headers.flatMap(name => (headers[name] ? [[name, headers[name] as string]] : [])),
				),
				receivedAt: now().toISOString(),
				source,
			});
		} catch {
			// Not acknowledged: the sender's retry is the only copy left.
			return respond(503, { error: "Queue unavailable" });
		}
		return respond(200, { success: true });
	};

let client: SQSClient | undefined;
export const handler = createWebhookReceiver(async message => {
	const queueUrl = process.env.WEBHOOK_QUEUE_URL;
	if (!queueUrl) throw new Error("WEBHOOK_QUEUE_URL is not set");
	client ??= new SQSClient({});
	await client.send(new SendMessageCommand({ MessageBody: JSON.stringify(message), QueueUrl: queueUrl }));
});
