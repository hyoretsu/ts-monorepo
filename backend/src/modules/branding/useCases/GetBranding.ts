import type { TxClient } from "@/shared/repositories/UnitOfWork";
import type { BrandingReturn, ThemeColors, ThemeMode } from "../dtos";

const DEFAULT_THEME_COLORS: ThemeColors = {
	dark: {
		accent: "#f70",
		accentForeground: "#000",
		background: "#121212",
		border: "#444",
		card: "#1a1a1a",
		cardForeground: "#f5f5f5",
		destructive: "#ff6b57",
		foreground: "#f5f5f5",
		input: "#333",
		muted: "#222",
		mutedForeground: "#aaa",
		popover: "#1a1a1a",
		popoverForeground: "#f5f5f5",
		primary: "#f70",
		primaryForeground: "#000",
		ring: "#f70",
		secondary: "#479",
		secondaryForeground: "#fff",
		success: "#25d366",
		surfaceSunken: "#2a2a2a",
		warning: "#ffb800",
	},
	light: {
		accent: "#f70",
		accentForeground: "#fff",
		background: "#fff",
		border: "#ddd",
		card: "#fff",
		cardForeground: "#0007",
		destructive: "#c71552",
		foreground: "#0007",
		input: "#ddd",
		muted: "#f5f5f5",
		mutedForeground: "#555",
		popover: "#fff",
		popoverForeground: "#0007",
		primary: "#f70",
		primaryForeground: "#fff",
		ring: "#f70",
		secondary: "#479",
		secondaryForeground: "#fff",
		success: "#1cb85a",
		surfaceSunken: "#eee",
		warning: "#f5ba00",
	},
};

export class GetBranding {
	constructor(private readonly db: TxClient) {}

	async execute(): Promise<BrandingReturn> {
		const slug = process.env.VARIANT_SLUG ?? process.env.VARIANT;
		const variant = slug
			? await this.db.orm.public.Variant.where({ slug }).first()
			: await this.db.orm.public.Variant.orderBy(v => v.slug.asc()).first();

		const themeColors = (variant?.themeColors as ThemeColors | undefined) ?? DEFAULT_THEME_COLORS;
		const defaultTheme = (variant?.defaultTheme ?? "light") as ThemeMode;

		const footerText = variant?.footerText ?? undefined;
		const siteUrl = variant?.siteUrl ?? undefined;

		return {
			allowThemeToggle: variant?.allowThemeToggle ?? true,
			defaultTheme,
			footerText,
			logoUrl: variant?.logoUrl ?? undefined,
			name: variant?.name ?? "Template App",
			siteUrl,
			slug: variant?.slug ?? "template",
			themeColors,
		};
	}
}
