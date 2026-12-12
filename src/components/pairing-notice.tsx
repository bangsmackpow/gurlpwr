import { Check, TriangleAlert, X } from "lucide-react";
import { useSyncExternalStore } from "react";
import {
	dismissPairing,
	type PairingState,
	pairingState,
	subscribePairing,
} from "#/lib/pairing";

const IDLE: PairingState = { status: "idle" };

function plural(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** Banner shown after a `#pair=` link is used. */
export function PairingNotice() {
	const state = useSyncExternalStore(
		subscribePairing,
		pairingState,
		() => IDLE,
	);

	if (state.status === "idle") return null;

	const joined = state.status === "joined";
	const joining = state.status === "joining";

	return (
		<div className="pointer-events-none fixed inset-x-0 top-0 z-50 px-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
			<div
				className={`pointer-events-auto mx-auto flex max-w-md items-start gap-3 rounded-xl border p-3 shadow-lg backdrop-blur ${
					joined
						? "border-primary/40 bg-card/95"
						: "border-destructive/40 bg-card/95"
				}`}
			>
				{joined ? (
					<Check className="mt-0.5 size-4 shrink-0 text-primary" />
				) : (
					<TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
				)}
				<div className="min-w-0 flex-1">
					<p className="text-xs font-bold leading-tight">
						{joining
							? "Joining the shared household…"
							: joined
								? "Joined the shared household"
								: "Could not join that household"}
					</p>
					{joined ? (
						<p className="mt-1 text-xs text-muted-foreground">
							{state.favorites} followed · {plural(state.watchTeams, "team")} ·{" "}
							{plural(state.watchWrestlers, "wrestler")}. You can turn on push
							on this device in Settings.
						</p>
					) : null}
					{state.status === "error" ? (
						<p className="mt-1 text-xs text-muted-foreground">
							{state.message}
						</p>
					) : null}
				</div>
				{joining ? null : (
					<button
						type="button"
						onClick={dismissPairing}
						aria-label="Dismiss"
						className="shrink-0 rounded-md p-1 text-muted-foreground hover:text-foreground"
					>
						<X className="size-4" />
					</button>
				)}
			</div>
		</div>
	);
}
