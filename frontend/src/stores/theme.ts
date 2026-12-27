import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getBranding } from "@/lib/api/branding";

export type ThemeMode = "dark" | "light" | "system";

export interface ThemeColorSet {
	accent: string;
	accentForeground: string;
	background: string;
	border: string;
	card: string;
	cardForeground: string;
	destructive: string;
	foreground: string;
	input: string;
	muted: string;
	mutedForeground: string;
	popover: string;
	popoverForeground: string;
	primary: string;
	primaryForeground: string;
	ring: string;
	secondary: string;
	secondaryForeground: string;
	success: string;
	surfaceSunken: string;
	warning: string;
}

export interface Branding {
	slug: string;
	name: string;
	logoUrl: string | null;
	themeColors: { light: ThemeColorSet; dark: ThemeColorSet };
	defaultTheme: "light" | "dark";
	allowThemeToggle: boolean;
	footerText: string | null;
	siteUrl: string | null;
}

export interface ThemeState {
	/** The user's own choice; null follows the branding default. */
	choice: ThemeMode | null;
	/** Branding resolved from the backend (fall back to static defaults). */
	branding: Branding | null;
	isBrandingLoading: boolean;
	resolvedTheme: "dark" | "light";
	setChoice: (choice: ThemeMode | null) => void;
	setBranding: (branding: Branding) => void;
	fetchBranding: () => Promise<void>;
	/** Runs once, before the first render. */
	initializeTheme: () => void;
	applyBrandingColors: () => void;
}

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");

function resolveTheme(choice: ThemeMode | null, defaultTheme: ThemeMode) {
	const mode = (choice && defaultTheme === "system" ? choice : (choice ?? defaultTheme)) as ThemeMode;
	if (mode === "system") return systemDark().matches ? "dark" : "light";
	return mode === "dark" ? "dark" : "light";
}

function cssVariable(name: string, value: string): string {
	return `--brand-${name}:${value}`;
}

function themeColorsToCss(colors: { light: ThemeColorSet; dark: ThemeColorSet }): string {
	const toDecls = (set: ThemeColorSet) =>
		Object.entries(set)
			.map(([key, value]) => cssVariable(key, value))
			.join(";");
	return `:root{${toDecls(colors.light)}}:root.dark{${toDecls(colors.dark)}}`;
}

let brandingStyleEl: HTMLStyleElement | null = null;

export const useThemeStore = create<ThemeState>()(
	persist(
		(set, get) => {
			const apply = (choice: ThemeMode | null) => {
				const defaultTheme = get().branding?.defaultTheme ?? "light";
				const resolvedTheme = resolveTheme(choice, defaultTheme);
				document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
				document.documentElement.classList.toggle("light", resolvedTheme === "light");
				set({ choice, resolvedTheme });
				get().applyBrandingColors();
			};
			return {
				applyBrandingColors: () => {
					if (typeof document === "undefined") return;
					const { branding } = get();
					const colors = branding?.themeColors;
					if (!colors) return;

					if (!brandingStyleEl) {
						brandingStyleEl = document.createElement("style");
						brandingStyleEl.id = "aufklarung-branding";
						document.head.appendChild(brandingStyleEl);
					}
					brandingStyleEl.textContent = themeColorsToCss(colors);
				},
				branding: null,
				choice: null,
				fetchBranding: async () => {
					set({ isBrandingLoading: true });
					try {
						const branding = await getBranding();
						set({ branding, isBrandingLoading: false });
						apply(get().choice);
					} catch {
						set({ isBrandingLoading: false });
					}
				},
				/** Runs once, before the first render. */
				initializeTheme: () => {
					apply(get().choice);
					systemDark().addEventListener("change", () => apply(get().choice));
				},
				isBrandingLoading: false,
				resolvedTheme: "light",
				setBranding: branding => {
					set({ branding });
					apply(get().choice);
				},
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

// Sincroniza com a preferência do sistema em tempo real.
if (typeof window !== "undefined") {
	systemDark().addEventListener("change", () => {
		useThemeStore.getState().setChoice(useThemeStore.getState().choice);
	});
}
