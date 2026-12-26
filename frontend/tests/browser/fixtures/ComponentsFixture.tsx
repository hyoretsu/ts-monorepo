import "@/globals.css";
import "@/i18n/config";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AlignedGrid, AlignedGridItem, AlignedSlot } from "@/components/ui/AlignedGrid";
import { Badge } from "@/components/ui/Badge";
import { BrandMark } from "@/components/ui/BrandMark";
import { ColorField } from "@/components/ui/ColorField";
import { DataTable } from "@/components/ui/DataTable";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { TooltipProvider } from "@/components/ui/Tooltip";
import { useThemeStore } from "@/stores/theme";

const cards = [
	{ badge: "Shared", due: "Due tomorrow", name: "First" },
	{ name: "Second" },
	{ due: "Due next week, after the review", name: "Third" },
];

export function ComponentsFixture() {
	const [color, setColor] = useState<string | null>(null);
	return (
		<div className="space-y-6 p-4">
			<div className="flex items-center justify-between">
				<BrandMark />
				<ThemeToggle />
			</div>
			<ColorField onChange={setColor} value={color} />
			<AlignedGrid className="sm:grid-cols-3">
				{cards.map(card => (
					<AlignedGridItem className="bg-card rounded-lg border p-4" key={card.name} slots={4}>
						<AlignedSlot gap={false}>{card.name}</AlignedSlot>
						<AlignedSlot>{card.badge && <Badge>{card.badge}</Badge>}</AlignedSlot>
						<AlignedSlot>{card.due}</AlignedSlot>
						<AlignedSlot data-testid="total">Total</AlignedSlot>
					</AlignedGridItem>
				))}
			</AlignedGrid>
			<DataTable data-testid="table">
				<tbody>
					{cards.map(card => (
						<tr className="border-b last:border-0" key={card.name}>
							<td className="p-3">{card.name}</td>
							<td className="p-3">{card.due ?? "No due date"}</td>
							<td className="p-3 text-right">Last column</td>
						</tr>
					))}
				</tbody>
			</DataTable>
		</div>
	);
}

useThemeStore.getState().initializeTheme();
createRoot(document.getElementById("root")!).render(
	<TooltipProvider>
		<ComponentsFixture />
	</TooltipProvider>,
);
