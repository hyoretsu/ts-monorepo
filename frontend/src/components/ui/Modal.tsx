import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./Dialog";
import { DialogBody } from "./DialogBody";
export function Modal({
	isOpen,
	onClose,
	title,
	children,
	maxWidth = "640px",
}: {
	isOpen: boolean;
	onClose: () => void;
	title: ReactNode;
	children: ReactNode;
	maxWidth?: string;
}) {
	return (
		<Dialog
			onOpenChange={open => {
				if (!open) onClose();
			}}
			open={isOpen}
		>
			<DialogContent style={{ maxWidth }}>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
				</DialogHeader>
				<DialogBody>{children}</DialogBody>
			</DialogContent>
		</Dialog>
	);
}
