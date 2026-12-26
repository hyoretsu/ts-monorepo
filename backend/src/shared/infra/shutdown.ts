import { shutdown as shutdownTelemetry } from "@template/observability/sdk";

const CLOSE_TIMEOUT_MS = 5000;

/** Whether `work` settled in time; a failure is logged and counts as settled. */
async function settlesWithin(timeoutMs: number, work: () => Promise<unknown>) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			Promise.try(work).then(
				() => true,
				error => {
					console.error("Shutdown step failed", error);
					return true;
				},
			),
			new Promise<boolean>(resolve => {
				timer = setTimeout(resolve, timeoutMs, false);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * On the first SIGTERM/SIGINT: `drain` stops taking work and waits for what is in flight, at most
 * `SHUTDOWN_TIMEOUT_MS` (default 15 s); then `close` releases connections and telemetry is flushed, at most 5 s each,
 * so everything fits Kubernetes' default 30 s grace period. The process always exits; work cut short relies on the
 * at-least-once redelivery of the broker, the outbox and SQS.
 */
export function onShutdown({
	close,
	drain,
}: {
	close?: () => Promise<unknown>;
	drain: () => Promise<unknown>;
}) {
	let stopping = false;
	const stop = /* @otel-ignore */ async () => {
		if (stopping) return;
		stopping = true;
		if (!(await settlesWithin(Number(process.env.SHUTDOWN_TIMEOUT_MS) || 15_000, drain)))
			console.error("Shutdown deadline reached with work still in flight");
		if (close) await settlesWithin(CLOSE_TIMEOUT_MS, close);
		await shutdownTelemetry();
		process.exit(0);
	};
	process.on("SIGTERM", stop);
	process.on("SIGINT", stop);
}
