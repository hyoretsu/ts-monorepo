import nodemailer from "nodemailer";

/** Transport options from the `SMTP_*` variables. Servers without credentials get no `auth`, which they would refuse. */
export const smtpOptions = (env: Record<string, string | undefined>) => ({
	auth: env.SMTP_USER && env.SMTP_PASSWORD ? { pass: env.SMTP_PASSWORD, user: env.SMTP_USER } : undefined,
	host: env.SMTP_HOST,
	port: Number(env.SMTP_PORT) || 587,
	secure: env.SMTP_SECURE ? env.SMTP_SECURE === "true" : Number(env.SMTP_PORT) === 465,
});

export const mailer = nodemailer.createTransport(smtpOptions(process.env));

/** `From` header: `SMTP_FROM` as written (`Name <address>` or an address), else the SMTP user under the app name. */
export const mailSender = (name: string, env: Record<string, string | undefined> = process.env) =>
	env.SMTP_FROM || `"${name.replaceAll(/['"\r\n]/g, "")}" <${env.SMTP_USER || "no-reply@localhost"}>`;
