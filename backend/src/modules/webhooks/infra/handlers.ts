import type { WebhookHandler } from "../domain/WebhookHandler";

/** Path segment -> handler. Add one entry per inbound webhook source. */
export const webhookHandlers: Readonly<Record<string, WebhookHandler>> = {};
