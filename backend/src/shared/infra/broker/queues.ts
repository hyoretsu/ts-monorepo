/**
 * Every durable queue of the project and the routing pattern bound to it. The broker declares all of them on connect, so
 * an event published before the worker's first start is kept, and telemetry accepts only these names. Add new queues here
 * and consume them in `worker-app.ts`.
 */
export const brokerQueues = {
	"cache-invalidation": "example.*",
	"process-example": "example.created",
} as const satisfies Record<string, string>;
