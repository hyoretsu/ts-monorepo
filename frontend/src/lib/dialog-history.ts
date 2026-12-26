import type { RouterHistory } from "@tanstack/react-router";
import { type DialogUrl, dialogUrls, isRestorableDialog } from "./dialog-url";

const stateKey = "templateDialogStack";
interface DialogState {
	templateDialogStack?: string[];
}

function stack(history: RouterHistory) {
	return (history.location.state as DialogState)[stateKey] ?? [];
}

const pathnameOf = (href: string) => new URL(href, "http://localhost").pathname;

/**
 * One history entry per dialog, shared by nested and sibling dialogs. A dialog that lives in the URL (`url`) opened
 * by a direct link has no entry of its own: `retain` first replaces that link with the URL of the page behind it,
 * then pushes the dialog, so closing always lands on the parent page instead of leaving the app.
 */
export function createDialogHistory(history: RouterHistory, preserveScroll?: () => void) {
	let previousHref = history.location.href;
	let updatingDialogUrl = false;
	const dialogs = new Map<string, { close: () => void; href: string; version: number }>();

	history.subscribe(({ action }) => {
		if (updatingDialogUrl) return;
		if (pathnameOf(previousHref) === history.location.pathname) preserveScroll?.();
		previousHref = history.location.href;
		const current = stack(history);
		for (const [id, dialog] of dialogs) {
			if (pathnameOf(dialog.href) !== history.location.pathname || !current.includes(id)) {
				dialogs.delete(id);
				dialog.close();
			} else {
				// Search-only changes (filters, the dialog's own parameters) keep it open.
				dialog.href = history.location.href;
			}
		}
		// Closed dialogs must not leave dead steps when traversing page history.
		const top = current.at(-1);
		if (top && !dialogs.has(top) && !isRestorableDialog(top, history.location.href)) {
			if (action.type === "BACK" || (action.type === "GO" && action.index < 0)) history.back();
			else if (action.type === "FORWARD" || (action.type === "GO" && action.index > 0))
				history.forward();
		}
	});

	return {
		depth: (id: string) => stack(history).indexOf(id) + 1,
		dismissTopmost() {
			const id = stack(history).at(-1);
			const dialog = id ? dialogs.get(id) : undefined;
			if (!dialog) return false;
			dialog.close();
			return true;
		},
		isTopmost: (id: string) => stack(history).at(-1) === id,
		release(id: string) {
			const dialog = dialogs.get(id);
			if (!dialog) return;
			const version = ++dialog.version;
			// React StrictMode immediately retains again during its effect replay.
			queueMicrotask(() => {
				if (dialogs.get(id) !== dialog || dialog.version !== version) return;
				dialogs.delete(id);
				if (dialog.href === history.location.href && stack(history).at(-1) === id) history.back();
			});
		},
		retain(id: string, close: () => void, url?: DialogUrl) {
			const existing = dialogs.get(id);
			if (existing) {
				existing.version++;
				existing.close = close;
				return;
			}
			history.flush();
			const currentHref = history.location.href;
			// Stable URL-backed ids survive reloads: adopt their existing entry instead of pushing again.
			if (url && stack(history).includes(id)) {
				dialogs.set(id, { close, href: currentHref, version: 0 });
				return;
			}
			const urls = url
				? dialogUrls(currentHref, url)
				: { background: currentHref, foreground: currentHref };
			const parentStack = stack(history).filter(
				value => dialogs.has(value) || isRestorableDialog(value, currentHref),
			);
			preserveScroll?.();
			updatingDialogUrl = true;
			try {
				// Ids left by a reload would make closing this dialog land on a dead entry and go back again.
				if (urls.background !== currentHref || parentStack.length !== stack(history).length) {
					history.replace(urls.background, { ...history.location.state, [stateKey]: parentStack });
					history.flush();
				}
				dialogs.set(id, { close, href: urls.foreground, version: 0 });
				history.push(urls.foreground, {
					...history.location.state,
					[stateKey]: [...parentStack, id],
				});
				history.flush();
				previousHref = history.location.href;
			} finally {
				updatingDialogUrl = false;
			}
		},
		/** Changes whenever a dialog opens or closes. */
		signature: () => stack(history).join("|"),
	};
}

const histories = new WeakMap<RouterHistory, ReturnType<typeof createDialogHistory>>();

export function getDialogHistory(history: RouterHistory, preserveScroll?: () => void) {
	let dialogs = histories.get(history);
	if (!dialogs) {
		dialogs = createDialogHistory(history, preserveScroll);
		histories.set(history, dialogs);
	}
	return dialogs;
}
