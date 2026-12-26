import "@/env";
import { enabled } from "@template/observability";
import { shutdown as shutdownTelemetry } from "@template/observability/sdk";
import { ProcessExample } from "./modules/example/useCases/ProcessExample";
import { webhookHandlers } from "./modules/webhooks/infra/handlers";
import { sqsWebhookQueue, WebhookQueueConsumer } from "./modules/webhooks/infra/WebhookQueueConsumer";
import { brokerQueues } from "./shared/infra/broker/queues";
import { RabbitMqBroker } from "./shared/infra/broker/RabbitMqBroker";
import { cache } from "./shared/infra/cache";
import { OutboxPublisher } from "./shared/infra/outbox/PrismaOutbox";
import { closeDatabase, db } from "./shared/infra/sql";
import { createPrismaUnitOfWork } from "./shared/repositories/prisma";

const broker = new RabbitMqBroker();
const publisher = new OutboxPublisher(db, broker);
const processor = new ProcessExample(createPrismaUnitOfWork(db));
const webhookQueue = process.env.WEBHOOK_QUEUE_URL
	? new WebhookQueueConsumer(sqsWebhookQueue(process.env.WEBHOOK_QUEUE_URL), webhookHandlers)
	: null;
let stopped = false;
const shutdown = () => {
	stopped = true;
	webhookQueue?.stop();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
await broker.consume("process-example", brokerQueues["process-example"], event => processor.execute(event));
await broker.consume("cache-invalidation", brokerQueues["cache-invalidation"], event =>
	cache.invalidate(`examples:${event.userId}`),
);
let observedAt = 0;
void webhookQueue?.run();
try {
	while (!stopped) {
		if (enabled() && Date.now() - observedAt >= 15_000) {
			observedAt = Date.now();
			await publisher.recordBacklog();
		}
		try {
			await publisher.publishBatch();
		} catch (error) {
			console.error("Outbox publication failed", error);
		}
		await Bun.sleep(500);
	}
} finally {
	webhookQueue?.stop();
	await broker.close();
	await cache.close();
	await closeDatabase();
	await shutdownTelemetry();
}
