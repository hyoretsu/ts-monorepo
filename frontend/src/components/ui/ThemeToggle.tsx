import { useTranslation } from "react-i18next";
import { LuMoon, LuSun } from "react-icons/lu";
import { branding } from "@/lib/branding";
import { useThemeStore } from "@/stores/theme";
import { Button } from "./Button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip";

/** Switches between light and dark. Hidden when the variant sets `allowThemeToggle` to false. */
export function ThemeToggle() {
	const { t } = useTranslation();
	const { resolvedTheme, setChoice } = useThemeStore();
	if (!branding.allowThemeToggle) return null;

	const dark = resolvedTheme === "dark";
	const label = t(dark ? "theme.useLight" : "theme.useDark");
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<Button
					aria-label={label}
					onClick={() => setChoice(dark ? "light" : "dark")}
					size="icon"
					type="button"
					variant="outline"
				>
					{dark ? <LuSun /> : <LuMoon />}
				</Button>
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	);
}
