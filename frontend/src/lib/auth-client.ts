import { createAuthClient } from "better-auth/react";
import { branding } from "./branding";
import { runtimeConfig } from "./runtime-config";
export const authClient = createAuthClient({
	basePath: "/auth",
	baseURL: branding.apiUrl ?? runtimeConfig.apiUrl,
});
export type AuthSession = ReturnType<typeof authClient.useSession>;
