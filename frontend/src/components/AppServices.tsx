import { useSyncSession } from "@/hooks/use-sync-session";
import { useThemeStore } from "@/stores/theme";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { Toaster } from "./ui/Sonner";
export function AppServices() {
	useSyncSession();
	const theme = useThemeStore(state => state.resolvedTheme);
	return (
		<>
			<ConfirmDialog />
			<Toaster richColors theme={theme} />
		</>
	);
}
