import { t } from "elysia";

const HexColor = t.String({ pattern: "^#[0-9a-fA-F]{3,8}$" });

const ThemeColorSet = t.Object({
	accent: HexColor,
	accentForeground: HexColor,
	background: HexColor,
	border: HexColor,
	card: HexColor,
	cardForeground: HexColor,
	destructive: HexColor,
	foreground: HexColor,
	input: HexColor,
	muted: HexColor,
	mutedForeground: HexColor,
	popover: HexColor,
	popoverForeground: HexColor,
	primary: HexColor,
	primaryForeground: HexColor,
	ring: HexColor,
	secondary: HexColor,
	secondaryForeground: HexColor,
	success: HexColor,
	surfaceSunken: HexColor,
	warning: HexColor,
});

export const ThemeColors = t.Object({ dark: ThemeColorSet, light: ThemeColorSet });
export type ThemeColors = typeof ThemeColors.static;

export const ThemeMode = t.Union([t.Literal("dark"), t.Literal("light")]);
export type ThemeMode = typeof ThemeMode.static;

export const BrandingReturn = t.Object({
	allowThemeToggle: t.Boolean(),
	defaultTheme: ThemeMode,
	footerText: t.Optional(t.String({ maxLength: 2000 })),
	logoUrl: t.Optional(t.String({ format: "uri", maxLength: 1000 })),
	name: t.String(),
	siteUrl: t.Optional(t.String({ format: "uri", maxLength: 1000 })),
	slug: t.String(),
	themeColors: ThemeColors,
});
export type BrandingReturn = typeof BrandingReturn.static;
