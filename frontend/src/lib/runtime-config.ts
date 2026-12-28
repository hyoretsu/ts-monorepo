/** Values the deployment can set per environment in `/config.js` (see frontend/public/config.js). */
interface AppConfig {
	apiUrl?: string;
	cdnUrl?: string;
}

declare global {
	interface Window {
		__APP_CONFIG__?: AppConfig;
	}
}

const injected: AppConfig = (typeof window !== "undefined" && window.__APP_CONFIG__) || {};

const trimmed = (value: string | undefined) => value?.trim().replace(/\/+$/, "") || undefined;

const isLoopbackHost = (host: string) =>
	host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";

// When nothing is configured at runtime or build time, a non-loopback http(s) origin
// derives the API URL from its own host (e.g. delivery.example.com -> api.delivery.example.com).
const derivedApiUrl = (() => {
	if (typeof location === "undefined") {
		return undefined;
	}
	const { protocol, hostname } = location;
	if ((protocol !== "http:" && protocol !== "https:") || isLoopbackHost(hostname)) {
		return undefined;
	}
	return `${protocol}//${hostname.startsWith("api.") ? hostname : `api.${hostname}`}`;
})();

// Runtime value first, then the build-time one, then an origin-derived fallback
// (native apps and local development).
const apiUrl = trimmed(injected.apiUrl) ?? trimmed(import.meta.env.VITE_API_URL) ?? derivedApiUrl;
if (!apiUrl && import.meta.env.PROD) {
	throw new Error("apiUrl is not configured: set it in /config.js or build with VITE_API_URL.");
}

export const runtimeConfig = {
	apiUrl: apiUrl ?? "http://localhost:3333",
	cdnUrl: trimmed(injected.cdnUrl) ?? trimmed(import.meta.env.VITE_CDN_URL),
};
