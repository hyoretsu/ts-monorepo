import { redirect } from "@tanstack/react-router";
import { authClient } from "@/lib/auth-client";
import { isAdmin, useAuthStore } from "@/stores/auth";

export async function requireAdminBeforeLoad() {
	if (!useAuthStore.getState().hydrated) {
		// Direct visits reach the guard before the root component syncs the session.
		const { data, error } = await authClient.getSession();
		// Only an empty session or 401 means signed out. Rate limits and failures keep the route and its error state.
		if (error && error.status !== 401) throw new Error(error.message || `HTTP ${error.status}`);
		useAuthStore.getState().setUser(data?.user ?? null);
	}
	const { isAuthenticated, role } = useAuthStore.getState();
	if (!isAuthenticated || !isAdmin(role)) {
		throw redirect({ to: "/" });
	}
}
