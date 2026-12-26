import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { branding } from "@/lib/branding";

export type ThemeMode = "dark" | "light" | "system";

export interface ThemeState {
	/** The user's own choice; null follows the branding default. */
	choice: ThemeMode | null;
	initializeTheme: () => void;
	resolvedTheme: "dark" | "light";
	setChoice: (choice: ThemeMode) => void;
}

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");

function resolveTheme(choice: ThemeMode | null) {
	// Variants without a toggle ignore choices stored before the option was turned off.
	const mode = (branding.allowThemeToggle && choice) || branding.defaultTheme;
	if (mode === "system") return systemDark().matches ? "dark" : "light";
	return mode === "dark" ? "dark" : "light";
}

export const useThemeStore = create<ThemeState>()(
	persist(
		(set, get) => {
			const apply = (choice: ThemeMode | null) => {
				const resolvedTheme = resolveTheme(choice);
				document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
				document.documentElement.classList.toggle("light", resolvedTheme === "light");
				set({ choice, resolvedTheme });
			};
			return {
				choice: null,
				/** Runs once, before the first render. */
				initializeTheme: () => {
					apply(get().choice);
					systemDark().addEventListener("change", () => apply(get().choice));
				},
				resolvedTheme: "light",
				setChoice: apply,
			};
		},
		{
			name: "theme",
			partialize: ({ choice }) => ({ choice }),
			storage: createJSONStorage(() => localStorage),
		},
	),
);
