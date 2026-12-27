import path from "node:path";
import { Value } from "@sinclair/typebox/value";
import { t, type UnwrapSchema } from "elysia";
import { NodeEnv } from "@/shared/types";

const defaultPort = "3333";
const port = (process.env.PORT || defaultPort) as string;

const defaultApiUrl = `http://localhost:${port}`;
const apiUrl = (process.env.API_URL || defaultApiUrl) as string;

const defaultAppUrl = "http://localhost:5173";
const appUrl = (process.env.APP_URL || defaultAppUrl) as string;

/** Public: only for development, tests and builds. */
const defaultAuthSecret = "local-template-development-secret-change-before-production";

export const envSchema = t.Object({
	API_URL: t.String({
		default: defaultApiUrl,
		format: "uri",
	}),
	APP_URL: t.String({
		default: defaultAppUrl,
		format: "uri",
	}),
	BETTER_AUTH_SECRETS: t.String({ default: `1:${defaultAuthSecret}` }),
	BETTER_AUTH_URL: t.String({ default: `${apiUrl}` }),
	CLIENT_IP_HEADER: t.String({ default: "x-forwarded-for" }),
	CORS_WHITELIST: t.String({ default: appUrl.replace(/\/+$/, "") }),
	DATABASE_URL: t.String({
		default: "postgresql://postgres:password@localhost:5432/template",
		format: "uri",
	}),
	NODE_ENV: t.Optional(
		t.Enum(NodeEnv, {
			default: NodeEnv.Development,
		}),
	),
	PORT: t.Optional(t.Numeric({ default: defaultPort })),
	RABBITMQ_URL: t.String({ default: "amqp://guest:guest@127.0.0.1:5672" }),
	REDIS_URL: t.String({ default: "redis://127.0.0.1:6379" }),
	RESEND_API_KEY: t.Optional(t.String()),
	S3_ACCESS_KEY_ID: t.Optional(t.String()),
	S3_BUCKET: t.Optional(t.String()),
	S3_ENDPOINT: t.Optional(
		t.String({
			format: "uri",
		}),
	),
	S3_PREFIX: t.Optional(t.String()),
	S3_SECRET_ACCESS_KEY: t.Optional(t.String()),
	SERVICE_NAMESPACE: t.Optional(t.String()),
	SHUTDOWN_TIMEOUT_MS: t.Optional(t.Numeric({ default: "15000" })),
	SMTP_FROM: t.String({ default: "" }),
	SMTP_HOST: t.String({ default: "" }),
	SMTP_PASSWORD: t.String({ default: "" }),
	SMTP_PORT: t.String({ default: "" }),
	SMTP_SECURE: t.Optional(t.Union([t.Literal("true"), t.Literal("false")])),
	SMTP_USER: t.String({ default: "" }),
	STATIC_DIR: t.Optional(
		t.String({
			default: path.resolve(__dirname, "..", "static"),
		}),
	),
	TRUSTED_PROXIES: t.String({ default: "" }),
	VARIANT_SLUG: t.Optional(t.String()),
	WEBHOOK_QUEUE_URL: t.Optional(t.String({ format: "uri" })),
});

declare global {
	namespace NodeJS {
		interface ProcessEnv extends Omit<UnwrapSchema<typeof envSchema>, "NODE_ENV"> {
			NODE_ENV?: NodeEnv;
		}
	}
}

// Deployment secrets list every key, so an optional variable left blank arrives as "": treat it as unset, like sops-run.
for (const key of Object.keys(envSchema.properties)) if (process.env[key] === "") delete process.env[key];
Object.assign(process.env, Value.Default(envSchema, process.env));

/**
 * Refuses to serve production traffic with the public default secret, which would let anyone forge sessions. Called when
 * the API starts rather than on import, so the OpenAPI export and image builds, which have no secrets, keep working.
 */
export function assertProductionSecrets() {
	if (
		process.env.NODE_ENV === NodeEnv.Production &&
		process.env.BETTER_AUTH_SECRETS.includes(defaultAuthSecret)
	)
		throw new Error(
			'BETTER_AUTH_SECRETS is unset or contains the public default: set "<version>:<secret>" before starting in production.',
		);
}
