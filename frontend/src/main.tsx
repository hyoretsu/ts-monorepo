import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initializeVisibleViewport } from "./lib/visible-viewport";
import "@fontsource-variable/inter/index.css";
import { initializeDeepLinks } from "./lib/deep-links";
import { confirmSiteStarted, installUpdateBeforeLaunch } from "./lib/native-updater";
import { telemetry } from "./lib/observability";
import { reactQueryClient } from "./lib/tanstack";
import { Providers } from "./Providers";
import { routeTree } from "./routeTree.gen";
import "./i18n/config";
import "./globals.css";

import { branding } from "./lib/branding";

const dark =
	branding.defaultTheme === "dark" ||
	(branding.defaultTheme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
document.documentElement.classList.toggle("dark", dark);
document.documentElement.classList.toggle("light", !dark);

const router = createRouter({
	context: {
		queryClient: reactQueryClient,
	},
	defaultPreload: "intent",
	defaultPreloadStaleTime: 0,
	routeTree,
});

router.subscribe("onBeforeNavigate", () => telemetry.navigationStart());
router.subscribe("onResolved", () => telemetry.navigation());
const stopWaitingForStart = router.subscribe("onRendered", () => {
	// An error page also renders, but it is no proof that this site works.
	if (router.state.matches.some(match => match.status === "error")) return;
	stopWaitingForStart();
	void confirmSiteStarted();
});

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}

void initializeDeepLinks(router);

const rootElement = document.getElementById("root")!;
await installUpdateBeforeLaunch(rootElement);

createRoot(rootElement).render(
	<StrictMode>
		<Providers>
			<RouterProvider router={router} />
		</Providers>
	</StrictMode>,
);

const disposeVisibleViewport = initializeVisibleViewport();
if (import.meta.hot) import.meta.hot.dispose(disposeVisibleViewport);
