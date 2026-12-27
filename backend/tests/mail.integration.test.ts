import "./setup";
import { expect, test } from "bun:test";
import { mailSender, smtpOptions } from "../src/shared/infra/mail";

test("SMTP credentials, TLS and port follow the SMTP_* variables", () => {
	expect(smtpOptions({ SMTP_HOST: "localhost", SMTP_PORT: "1025" })).toEqual({
		auth: undefined,
		host: "localhost",
		port: 1025,
		secure: false,
	});
	const env = { SMTP_HOST: "smtp.example.com", SMTP_PASSWORD: "pass", SMTP_USER: "user" };
	expect(smtpOptions(env)).toMatchObject({
		auth: { pass: "pass", user: "user" },
		port: 587,
		secure: false,
	});
	expect(smtpOptions({ ...env, SMTP_PORT: "465" }).secure).toBe(true);
	expect(smtpOptions({ ...env, SMTP_PORT: "465", SMTP_SECURE: "false" }).secure).toBe(false);
});

test("the sender is SMTP_FROM as written, else the SMTP user under the app name", () => {
	expect(mailSender("App", { SMTP_FROM: "App <hello@example.com>", SMTP_USER: "user" })).toBe(
		"App <hello@example.com>",
	);
	expect(mailSender('My "App"\r\nBcc: x', { SMTP_USER: "user@example.com" })).toBe(
		'"My AppBcc: x" <user@example.com>',
	);
});
