import { useRouter } from "@tanstack/react-router";
import { useCallback, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { getDialogHistory } from "@/lib/dialog-history";

export function useRouteDismissableOpen(
	{
		open,
		defaultOpen = false,
		onOpenChange,
	}: {
		open?: boolean;
		defaultOpen?: boolean;
		onOpenChange?: (open: boolean) => void;
	},
	{ dismissOnDialogChange = true }: { dismissOnDialogChange?: boolean } = {},
) {
	const router = useRouter({ warn: false });
	const [internalOpen, setInternalOpen] = useState(defaultOpen);
	const changeOpen = useCallback(
		(nextOpen: boolean) => {
			setInternalOpen(nextOpen);
			onOpenChange?.(nextOpen);
		},
		[onOpenChange],
	);
	const isOpen = open ?? internalOpen;
	useLayoutEffect(() => {
		if (!router || !isOpen) return;
		return router.subscribe("onBeforeNavigate", ({ fromLocation, toLocation }) => {
			// The first load has no origin: a dialog opened by a direct link must survive it.
			if (!fromLocation || toLocation.pathname === fromLocation.pathname) return;
			// Remove portals before Activity hides the screen and suspends its effects.
			flushSync(() => changeOpen(false));
		});
	}, [router, isOpen, changeOpen]);

	useLayoutEffect(() => {
		if (!router || !isOpen || !dismissOnDialogChange) return;
		const dialogs = getDialogHistory(router.history);
		const opened = dialogs.signature();
		// A popup that launched a dialog (or outlived one) must not stay open when the dialog stack changes.
		return router.history.subscribe(() => {
			if (dialogs.signature() !== opened) changeOpen(false);
		});
	}, [router, isOpen, dismissOnDialogChange, changeOpen]);

	return { onOpenChange: changeOpen, open: isOpen };
}
