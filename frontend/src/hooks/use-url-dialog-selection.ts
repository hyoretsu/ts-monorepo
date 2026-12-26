import { useRouter } from "@tanstack/react-router";
import { useCallback, useState, useSyncExternalStore } from "react";
import { dialogUrls } from "@/lib/dialog-url";

const noParameters: string[] = [];

/**
 * Selected record of a dialog kept in a URL parameter, so it can be shared and reloaded. Pass the same parameters to
 * the dialog as `url={{ clear, parameter, value }}`; closing also removes the `clear` parameters it owns.
 */
export function useUrlDialogSelection(parameter: string, clear: string[] = noParameters) {
	const router = useRouter();
	const [pathname] = useState(() => router.history.location.pathname);
	const selected = useSyncExternalStore(
		useCallback(listener => router.history.subscribe(listener), [router]),
		() => new URLSearchParams(router.history.location.search).get(parameter) || null,
	);
	const select = useCallback(
		(value: string | null) => {
			if (router.history.location.pathname !== pathname) return;
			const current = router.history.location.href;
			const urls = dialogUrls(current, { clear, parameter, value: value ?? "" });
			const next = value ? urls.foreground : urls.background;
			if (next !== current)
				void router.navigate({
					href: next,
					replace: true,
					resetScroll: false,
					state: previous => previous,
				});
		},
		[clear, parameter, pathname, router],
	);
	return [selected, select] as const;
}
