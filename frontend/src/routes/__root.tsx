import { createRootRoute, Outlet } from "@tanstack/react-router";
import { AppServices } from "@/components/AppServices";
import { DesktopUpdateBanner } from "@/components/desktop";

function RootComponent() {
	return (
		<div className="bg-background text-foreground min-h-screen">
			<AppServices />
			<main>
				<Outlet />
			</main>
			<DesktopUpdateBanner />
		</div>
	);
}

export const Route = createRootRoute({
	component: RootComponent,
});
