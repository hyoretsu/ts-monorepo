import "@/env";
import { ProcessExample } from "./modules/example/useCases/ProcessExample";
import { webhookHandlers } from "./modules/webhooks/infra/handlers";
import { sqsWebhookQueue, WebhookQueueConsumer } from "./modules/webhooks/infra/WebhookQueueConsumer";
import { brokerQueues } from "./shared/infra/broker/queues";
import { RabbitMqBroker } from "./shared/infra/broker/RabbitMqBroker";
import { cache } from "./shared/infra/cache";
import { OutboxPublisher } from "./shared/infra/outbox/PrismaOutbox";
import { onShutdown } from "./shared/infra/shutdown";
import { closeDatabase, db } from "./shared/infra/sql";
import { createPrismaUnitOfWork } from "./shared/repositories/prisma";

const broker = new RabbitMqBroker();
const publisher = new OutboxPublisher(db, broker);
const processor = new ProcessExample(createPrismaUnitOfWork(db));
const webhookQueue = process.env.WEBHOOK_QUEUE_URL
	? new WebhookQueueConsumer(sqsWebhookQueue(process.env.WEBHOOK_QUEUE_URL), webhookHandlers)
	: null;
onShutdown({
	close: async () => {
		await broker.close();
		await cache.close();
		await closeDatabase();
	},
	drain: () => Promise.all([webhookQueue?.stop(), publisher.stop(), broker.drain()]),
});
await broker.consume("process-example", brokerQueues["process-example"], event => processor.execute(event));
await broker.consume("cache-invalidation", brokerQueues["cache-invalidation"], event =>
	cache.invalidate(`examples:${event.userId}`),
);
void webhookQueue?.run();
await publisher.run();
