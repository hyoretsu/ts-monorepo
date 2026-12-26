import { emailBranding } from "./branding";
import "@/env";
import { render } from "@react-email/components";
import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins/bearer";
import { ResetPasswordEmail } from "@/modules/users/emails";
import { prisma8Adapter } from "./auth-adapter";
import { AuthSecondaryStorage } from "./auth-secondary-storage";
import { VERIFIED_IP_HEADER } from "./elysia/clientIp";
import { mailer } from "./mail";
import { TAURI_ORIGINS } from "./tauri-origins";

const algorithm = "argon2id";

export const auth = betterAuth({
	// `ipAddress`: see `VERIFIED_IP_HEADER`; the default first X-Forwarded-For value can be forged.
	// Tauri webviews call the API cross-site; default SameSite=Lax cookies would never be stored or sent,
	// so sign-in appears to succeed but the session read comes back empty.
	advanced: {
		defaultCookieAttributes:
			process.env.NODE_ENV === "production" ? { sameSite: "none", secure: true } : undefined,
		ipAddress: { ipAddressHeaders: [VERIFIED_IP_HEADER] },
	},
	basePath: "/auth",
	database: prisma8Adapter(),
	emailAndPassword: {
		enabled: true,
		minPasswordLength: 8,
		password: {
			hash: password => Bun.password.hash(password, { algorithm }),
			verify: ({ hash, password }) => Bun.password.verify(password, hash, algorithm),
		},
		sendResetPassword: async ({ url, user }) => {
			const link = new URL("/auth/reset-password/", emailBranding.siteUrl || process.env.APP_URL);
			link.searchParams.set("token", new URL(url).searchParams.get("token") ?? "");
			url = link.href;
			await mailer.sendMail({
				from: `"${emailBranding.name.replaceAll(/['"\r\n]/g, "")}" <${process.env.MAIL_USER}>`,
				html: await render(ResetPasswordEmail({ name: user.name, url })),
				subject: "Redefinição de senha",
				text: `Olá, ${user.name}! Acesse o link para redefinir sua senha: ${url}. O link expira em 1 hora.`,
				to: user.email,
			});
		},
	},
	emailVerification: {
		sendVerificationEmail: async ({ url, user }) => {
			const link = new URL("/auth/verify-email/", emailBranding.siteUrl || process.env.APP_URL);
			link.searchParams.set("token", new URL(url).searchParams.get("token") ?? "");
			await mailer.sendMail({
				from: process.env.MAIL_USER || "template@localhost",
				subject: "Verify your email",
				text: link.href,
				to: user.email,
			});
		},
	},
	experimental: {
		joins: false,
	},
	plugins: [bearer()],
	secondaryStorage: new AuthSecondaryStorage(),
	session: { cookieCache: { enabled: false }, storeSessionInDatabase: true },
	trustedOrigins: [...process.env.CORS_WHITELIST!.split(","), ...TAURI_ORIGINS],
	user: { additionalFields: { role: { defaultValue: "user", input: false, type: "string" } } },
	verification: { storeInDatabase: true },
});
