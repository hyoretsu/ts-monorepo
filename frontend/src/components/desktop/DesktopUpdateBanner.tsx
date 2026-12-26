import { useMutation, useQuery } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { LuDownload } from "react-icons/lu";
import { Button } from "@/components/ui/Button";
import { checkNativeUpdate, isAndroid } from "@/lib/native-updater";
import { toast } from "@/lib/toast";

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Desktop and Android shells: announces a new release and installs it on demand. Never restarts by itself, so open work is not lost. */
export function DesktopUpdateBanner() {
	const { t } = useTranslation();
	const updateQuery = useQuery({
		// Every shell checks: site files update silently, even where the app itself cannot be replaced (iOS).
		enabled: isTauri(),
		queryFn: checkNativeUpdate,
		queryKey: ["native-update"],
		refetchInterval: CHECK_INTERVAL_MS,
		retry: false,
		staleTime: CHECK_INTERVAL_MS,
	});
	const installMutation = useMutation({
		mutationFn: async () => {
			await updateQuery.data?.install();
		},
		onError: () => toast.error(t("desktopUpdate.error")),
	});

	const update = updateQuery.data;
	if (!update) return null;

	return (
		<aside className="pointer-events-none fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 flex justify-end sm:inset-x-5">
			<section className="border-border bg-card pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-xl border p-3 shadow-lg">
				<p className="text-sm">{t("desktopUpdate.available", { version: update.version })}</p>
				<Button
					disabled={installMutation.isPending}
					onClick={() => installMutation.mutate()}
					size="sm"
					type="button"
					variant="outline"
				>
					<LuDownload />
					{t(
						installMutation.isPending
							? "desktopUpdate.installing"
							: isAndroid()
								? "desktopUpdate.installAndroid"
								: "desktopUpdate.install",
					)}
				</Button>
			</section>
		</aside>
	);
}
