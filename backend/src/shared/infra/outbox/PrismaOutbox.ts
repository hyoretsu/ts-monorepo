import { captureContext, enabled, linkedOperation, recordOutboxBacklog } from "@template/observability";
import type { TxClient } from "@/shared/repositories/UnitOfWork";
import type { DomainEvent, EventBroker } from "@/shared/types/events";
import { type DatabaseClient, queryRaw } from "../sql";

export class PrismaOutbox {
	constructor(private readonly db: TxClient) {}
	async append(event: DomainEvent) {
		await this.db.orm.public.OutboxEvent.create({
			aggregateId: event.aggregateId,
			id: event.id,
			payload: JSON.parse(JSON.stringify(event.payload)),
			telemetryContext: event.telemetryContext ?? captureContext(),
			type: event.type,
			userId: event.userId,
		});
	}
}
export class OutboxPublisher {
	private stopped = false;
	private loop?: Promise<void>;
	constructor(
		private readonly db: DatabaseClient,
		private readonly broker: EventBroker,
	) {}
	async publishBatch() {
		const token = crypto.randomUUID();
		// Claim and lease atomically; the ORM has no SKIP LOCKED update primitive.
		const rows = await queryRaw<DomainEvent>(
			`
   UPDATE "OutboxEvent" SET "leaseToken"=$1, "leaseUntil"=NOW()+INTERVAL '30 seconds'
   WHERE id IN (SELECT id FROM "OutboxEvent" WHERE "publishedAt" IS NULL AND "availableAt"<=NOW()
    AND ("leaseUntil" IS NULL OR "leaseUntil"<NOW()) ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 25)
   RETURNING id, type, "userId", "aggregateId", payload, "telemetryContext"`,
			[token],
		);
		for (const event of rows) {
			try {
				await linkedOperation("messaging.publish", event.telemetryContext, () =>
					this.broker.publish(event),
				);
				await this.db.orm.public.OutboxEvent.where({
					id: event.id,
					leaseToken: token,
				}).updateAndCount({ leaseToken: null, leaseUntil: null, publishedAt: new Date() });
			} catch (error) {
				console.error(`Outbox publication failed, retrying: ${event.type}`, error);
				await this.db.orm.public.OutboxEvent.where({
					id: event.id,
					leaseToken: token,
				}).updateAndCount({
					availableAt: new Date(Date.now() + 5000),
					leaseToken: null,
					leaseUntil: null,
				});
			}
		}
		return rows.length;
	}
	/** Unpublished events, reported as a gauge; telemetry reads must never stop publication. */
	async recordBacklog() {
		try {
			const [row] = await queryRaw<{ count: string }>(
				'SELECT count(*)::text AS count FROM "OutboxEvent" WHERE "publishedAt" IS NULL',
			);
			recordOutboxBacklog(Number(row?.count ?? 0));
		} catch {
			/* Backlog is informational. */
		}
	}
	run(pollIntervalMs = 500) {
		this.loop ??= this.poll(pollIntervalMs);
		return this.loop;
	}
	/** @otel-ignore The loop's lifetime is not an operation; each publication batch has its own budget. */
	private async poll(pollIntervalMs: number) {
		let observedAt = 0;
		while (!this.stopped) {
			if (enabled() && Date.now() - observedAt >= 15_000) {
				observedAt = Date.now();
				await this.recordBacklog();
			}
			try {
				await this.publishBatch();
			} catch (error) {
				console.error("Outbox publication failed", error);
			}
			if (!this.stopped) await Bun.sleep(pollIntervalMs);
		}
	}
	/** Resolves once the batch in progress is published and recorded. */
	async stop() {
		this.stopped = true;
		await this.loop;
	}
}
