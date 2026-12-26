import "@/globals.css";
import "@/i18n/config";
import {
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
	useLocation,
	useRouter,
} from "@tanstack/react-router";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { LuPencil, LuPlus, LuTrash2 } from "react-icons/lu";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/Dialog";
import { FloatingActionMenu } from "@/components/ui/FloatingActionMenu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/Popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/Tooltip";
import { useUrlDialogSelection } from "@/hooks/use-url-dialog-selection";

const itemParameters = ["tab"];

export function OverlayDismissalFixture() {
	const router = useRouter();
	const pathname = useLocation().pathname;
	const [recordOpen, setRecordOpen] = useState(false);
	const [removed, setRemoved] = useState(0);
	const [item, setItem] = useUrlDialogSelection("item", itemParameters);
	return (
		<div className="flex flex-wrap gap-2 p-4">
			<h1 className="w-full">Overlay dismissal</h1>
			<Button
				className="relative z-[100]"
				onClick={() => router.history.push(pathname === "/other" ? "/" : "/other")}
			>
				Navigate
			</Button>
			<Button onClick={() => setItem("1")}>Open item</Button>
			<Popover>
				<PopoverTrigger asChild>
					<Button>Open popover</Button>
				</PopoverTrigger>
				<PopoverContent>
					Popover content
					<Button onClick={() => setRecordOpen(true)}>Open record from popover</Button>
				</PopoverContent>
			</Popover>
			<Tooltip>
				<TooltipTrigger asChild>
					<Button onKeyDown={event => event.key === "o" && setRecordOpen(true)}>Hinted</Button>
				</TooltipTrigger>
				<TooltipContent>Hint</TooltipContent>
			</Tooltip>
			<p>Removed: {removed}</p>
			<Dialog onOpenChange={setRecordOpen} open={recordOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Record</DialogTitle>
					</DialogHeader>
					<Popover>
						<PopoverTrigger asChild>
							<Button>Record options</Button>
						</PopoverTrigger>
						<PopoverContent>Record popover</PopoverContent>
					</Popover>
				</DialogContent>
			</Dialog>
			<Dialog
				onOpenChange={open => !open && setItem(null)}
				open={!!item}
				url={{ clear: itemParameters, parameter: "item", value: item ?? "" }}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Item</DialogTitle>
					</DialogHeader>
				</DialogContent>
			</Dialog>
			<div className="fixed right-4 bottom-4 z-50">
				<FloatingActionMenu
					actions={[
						{ icon: LuPlus, label: "New record", onClick: () => setRecordOpen(true) },
						{
							icon: LuPencil,
							label: "Edit",
							submenu: [{ icon: LuPencil, label: "Rename", onClick: () => undefined }],
						},
						{
							confirmation: "Remove permanently?",
							icon: LuTrash2,
							label: "Remove",
							onClick: () => setRemoved(value => value + 1),
						},
					]}
				/>
			</div>
			<Outlet />
		</div>
	);
}

const rootRoute = createRootRoute({ component: OverlayDismissalFixture, notFoundComponent: () => null });
const router = createRouter({
	routeTree: rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: "/other" })]),
});
createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<TooltipProvider>
			<RouterProvider router={router} />
		</TooltipProvider>
	</StrictMode>,
);
