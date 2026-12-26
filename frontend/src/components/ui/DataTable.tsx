import type { ComponentProps, ReactNode } from "react";
import { ScrollArea } from "@/components/ui/ScrollArea";
import { cn } from "@/lib/utils";

interface DataTableProps extends ComponentProps<typeof ScrollArea> {
	children: ReactNode;
}

export function DataTable({ children, className, ...props }: DataTableProps) {
	return (
		<ScrollArea
			className={cn("border-border bg-card rounded-lg border", className)}
			horizontalScrollbar
			{...props}
		>
			<table className="w-full min-w-[720px] text-sm">{children}</table>
		</ScrollArea>
	);
}
