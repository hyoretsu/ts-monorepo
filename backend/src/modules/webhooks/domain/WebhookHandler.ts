/** One inbound webhook source: the edge receiver (`src/lambda/webhooks.ts`) queues it, the worker handles it. */
export interface WebhookHandler {
	/** The instance is configured to handle this webhook; otherwise its messages stay queued until the DLQ. */
	enabled(): boolean;
	/** Provider-specific authentication over the exact raw body (signature, token...). Fails closed. */
	verify(rawBody: string, headers: Headers): boolean;
	/** Runs only after `verify`; must tolerate duplicated, delayed, reordered and unknown deliveries. */
	handle(rawBody: string): Promise<void>;
}
