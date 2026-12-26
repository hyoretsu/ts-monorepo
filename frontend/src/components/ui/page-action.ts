import type { ComponentProps } from "react";
import type { IconType } from "react-icons";
import type { Button } from "./Button";

export interface PageAction {
	/** Asks for inline confirmation before running (destructive and irreversible actions). */
	confirmation?: string;
	disabled?: boolean;
	icon: IconType;
	label: string;
	onClick?: () => void;
	/** Groups related actions: the item opens an inner list instead of running something. */
	submenu?: PageAction[];
	variant?: ComponentProps<typeof Button>["variant"];
}
