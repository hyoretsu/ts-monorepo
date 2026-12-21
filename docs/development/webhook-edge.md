# Webhook edge (Lambda + SQS)

Optional. Inbound webhooks can be received by an AWS Lambda that authenticates them and parks them in SQS, so a slow or down API, database or broker never costs a delivery. The worker drains the queue into the same `WebhookHandler`s.

- **Handlers:** `backend/src/modules/webhooks/infra/handlers.ts` maps a path segment (`/webhooks/<source>`) to a `WebhookHandler` (`enabled`, `verify`, `handle`; `handle` must be idempotent). The map is empty in the template: add one entry per source.
- **Receiver:** `backend/src/lambda/webhooks.ts` exports `handler` (Function URL or API Gateway HTTP API, payload v2). Register each source in its `sources` map with the headers to forward and a fail-closed `verify`. It answers 404 (unknown source), 413 (over 16 KiB), 401 (bad signature), 503 (SQS failed, so the sender retries) and 200 only after the message is queued. Env: `WEBHOOK_QUEUE_URL` plus the secrets each `verify` reads. Permission: `sqs:SendMessage`.
- **Bundle:** `bun run export` in `backend/` also bundles every `src/lambda/*.ts` (one file, one function exporting `handler`) into `out/lambda/<name>/index.mjs`; `@aws-sdk/*` stays external (the Lambda Node runtime ships SDK v3). Lambda files must not import application modules beyond `WebhookQueueMessage`.
- **Consumer:** with `WEBHOOK_QUEUE_URL` set, the worker runs `WebhookQueueConsumer` (long polling, batches of 10), which re-verifies and calls the handler. A message is deleted only after the handler succeeds or when it can never succeed (malformed, unknown source, bad signature); otherwise it returns after the visibility timeout. Configure a DLQ with redrive (`maxReceiveCount` about 5) and alarms on oldest-message age and DLQ size. The worker needs `sqs:ReceiveMessage` and `sqs:DeleteMessage`.
- **HTTP route:** the template ships no HTTP webhook controller; add one that dispatches to `webhookHandlers` if a source must also be served by the API.

- **Infrastructure:** `infra/cloud/modules/webhook-edge` provisions the queue, DLQ (`maxReceiveCount` 5), the Lambda with a public Function URL (authentication is the signature check inside the function), a consume policy for the worker and the alarms; `infra/cloud/envs/{staging,production}` use it and take the secret as `webhook_secret` (env `WEBHOOK_SECRET`). Deployment steps: [the continuous delivery guide](cd.md#infrastructure-opentofu).

Tests: `backend/tests/webhook-edge-receiver.integration.test.ts` and `backend/tests/webhook-queue-consumer.integration.test.ts` (no network or database).
