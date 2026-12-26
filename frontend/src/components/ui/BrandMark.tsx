import { useTranslation } from "react-i18next";
import { branding } from "@/lib/branding";
import { cn } from "@/lib/utils";

interface BrandMarkProps {
	className?: string;
	showWordmark?: boolean;
	variant?: "default" | "inverse";
}

/** Placeholder logo: first letters of the first two words of the app name. */
const initials = (name: string) =>
	name
		.trim()
		.split(/\s+/)
		.slice(0, 2)
		.map(word => [...word][0]?.toLocaleUpperCase())
		.join("");

export function BrandMark({ className, showWordmark = true, variant = "default" }: BrandMarkProps) {
	const { t } = useTranslation();
	const name = branding.slug ? branding.name : t("app.name");
	const inverse = variant === "inverse";

	return (
		<div className={cn("flex items-center gap-2", className)}>
			{branding.logoUrl ? (
				<img alt={branding.name} className="h-8 w-auto" src={branding.logoUrl} />
			) : (
				<span
					aria-hidden
					className={cn(
						"inline-flex h-8 w-8 items-center justify-center rounded-md text-sm font-extrabold",
						inverse ? "text-primary bg-white" : "bg-primary text-primary-foreground",
					)}
				>
					{initials(name)}
				</span>
			)}
			{showWordmark && (
				<span className={cn("text-base font-black italic sm:text-lg", inverse && "text-white")}>
					{name}
				</span>
			)}
		</div>
	);
}
