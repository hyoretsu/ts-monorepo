import "@/globals.css";
import "@/i18n/config";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { requireAdminBeforeLoad } from "@/lib/admin-guard";

const rootRoute = createRootRoute({ component: Outlet });
const router = createRouter({
	history: createMemoryHistory({ initialEntries: ["/admin"] }),
	routeTree: rootRoute.addChildren([
		createRoute({ component: () => <h1>Home</h1>, getParentRoute: () => rootRoute, path: "/" }),
		createRoute({
			beforeLoad: requireAdminBeforeLoad,
			component: () => <h1>Administration</h1>,
			errorComponent: () => <h1>Retry</h1>,
			getParentRoute: () => rootRoute,
			path: "/admin",
		}),
	]),
});
createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
