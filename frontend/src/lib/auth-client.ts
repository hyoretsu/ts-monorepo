import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { branding } from "./branding";
import { runtimeConfig } from "./runtime-config";
import { captureTauriAuthToken, getTauriAuthToken } from "./tauri-auth-token";

export const authClient = createAuthClient({
	basePath: "/auth",
	baseURL: branding.apiUrl ?? runtimeConfig.apiUrl,
	fetchOptions: {
		auth: {
			token: () => getTauriAuthToken() ?? undefined,
			type: "Bearer",
		},
		credentials: "include",
		onSuccess: ctx => {
			captureTauriAuthToken(ctx.response.headers);
		},
	},
	// Mirrors `user.additionalFields` in backend/src/shared/infra/betterAuth.ts.
	plugins: [inferAdditionalFields({ user: { role: { input: false, type: "string" } } })],
});
export type AuthSession = ReturnType<typeof authClient.useSession>;
