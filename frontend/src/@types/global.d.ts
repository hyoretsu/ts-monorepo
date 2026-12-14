/// <reference types="vite/client" />

declare module "*.css";

interface ImportMetaEnv {
	readonly VITE_API_URL?: string;
	readonly VITE_APP_URL: string;
	/** Public media CDN base URL (including any path); unset serves media as stored. */
	readonly VITE_CDN_URL?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
