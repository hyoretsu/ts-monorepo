import legacyClient from "./client-api";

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

export async function getBranding(): Promise<Branding> {
	return (await legacyClient<Branding>({ method: "GET", url: "/branding" })).data as Branding;
}
