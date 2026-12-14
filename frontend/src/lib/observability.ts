import { initializeBrowser } from "@template/observability/browser";
import { runtimeConfig } from "./runtime-config";

const api = new URL(runtimeConfig.apiUrl);
export const telemetry = initializeBrowser({
	apiOrigin: api.origin,
	// On by default in production builds; VITE_OTEL_ENABLED=false/true overrides in either mode.
	enabled: (import.meta.env.VITE_OTEL_ENABLED || String(import.meta.env.PROD)) === "true",
	endpoint: new URL("/telemetry/traces", api).href,
	// Must match the backend `projectName` (backend/src/shared/infra/service-namespace.ts): the gateway only accepts `<project>-web` and `<project>-tauri`.
	project: "template",
	tauri: "__TAURI_INTERNALS__" in window,
	version: import.meta.env.MODE,
});
