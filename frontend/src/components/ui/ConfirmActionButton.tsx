import { type ComponentProps, type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuCheck } from "react-icons/lu";
import { Button } from "./Button";
import { Popover, PopoverAnchor, PopoverContent } from "./Popover";

export function ConfirmActionButton({
	confirmation,
	confirmChildren,
	onConfirm,
	...props
}: Omit<ComponentProps<typeof Button>, "onClick"> & {
	confirmation?: string;
	confirmChildren?: ReactNode;
	onConfirm: () => void | Promise<void>;
}) {
	const { t } = useTranslation();
	const label = confirmation ?? t("ui.confirmAction");
	const [confirming, setConfirming] = useState(false);
	const isIconButton = props.size?.startsWith("icon");
	const confirmationContent = confirmChildren ?? (isIconButton ? <LuCheck /> : t("ui.confirm"));
	useEffect(() => {
		if (!confirming) return;
		const timeout = window.setTimeout(() => setConfirming(false), 3000);
		return () => window.clearTimeout(timeout);
	}, [confirming]);
	return (
		<Popover
			onOpenChange={open => {
				if (!open) setConfirming(false);
			}}
			open={confirming}
		>
			<PopoverAnchor asChild>
				<div className="inline-flex">
					<Button
						{...props}
						aria-label={confirming ? label : props["aria-label"]}
						onClick={() => {
							setConfirming(!confirming);
							if (confirming) void onConfirm();
						}}
					>
						{confirming ? confirmationContent : props.children}
					</Button>
				</div>
			</PopoverAnchor>
			<PopoverContent
				align="end"
				className="w-max max-w-52 rounded-lg px-3 py-2 text-xs"
				onCloseAutoFocus={event => event.preventDefault()}
				onInteractOutside={event => event.preventDefault()}
				onOpenAutoFocus={event => event.preventDefault()}
				side="top"
			>
				{label}
			</PopoverContent>
		</Popover>
	);
}
