import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/Badge";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

export function HeroSection() {
	const { t } = useTranslation();

	return (
		<header className="flex flex-col gap-4">
			<div className="flex items-center justify-between gap-4">
				<Badge>{t("home.hero.badge")}</Badge>
				<ThemeToggle />
			</div>
			<div className="space-y-3">
				<h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
					{t("home.hero.title")}
				</h1>
				<p className="text-muted-foreground max-w-2xl text-lg">{t("home.hero.description")}</p>
			</div>
		</header>
	);
}
