import { RefreshCw } from "lucide-react";
import { useSyncExternalStore } from "react";
import {
	applyServiceWorkerUpdate,
	serviceWorkerUpdateReady,
	subscribeServiceWorker,
} from "#/lib/pwa";

/**
 * Shown when a new service worker is installed and waiting. The app never swaps
 * runtimes silently: a long-lived event view keeps working until the user
 * chooses to refresh.
 */
export function PwaUpdateBanner() {
	const updateReady = useSyncExternalStore(
		subscribeServiceWorker,
		serviceWorkerUpdateReady,
		() => false,
	);

	if (!updateReady) return null;

	return (
		<div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
			<div className="pointer-events-auto mx-auto flex max-w-md items-center gap-3 rounded-xl border border-border/80 bg-card/95 p-3 shadow-lg backdrop-blur">
				<RefreshCw className="size-4 shrink-0 text-primary" />
				<p className="flex-1 text-xs font-medium leading-tight">
					A new version of gurlpwr is ready.
				</p>
				<button
					type="button"
					onClick={applyServiceWorkerUpdate}
					className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
				>
					Refresh
				</button>
			</div>
		</div>
	);
}
