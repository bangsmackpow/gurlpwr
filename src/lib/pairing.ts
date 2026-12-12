import { apiGetAs } from "./api-client";
import {
	appStore,
	type FollowedWrestler,
	followKey,
	getAppState,
	type WatchTeam,
	type WatchWrestler,
} from "./app-store";
import { syncHousehold } from "./household";

const PAIR_PARAM = "#pair=";

interface HouseholdSnapshot {
	favorites: {
		followKey: string;
		personKey: string;
		name: string;
		team: string | null;
		tournamentType: string;
		tournamentId: string;
		tournamentName: string | null;
		eventStartDate: string | null;
		wrestlerId: string | null;
		weightClass: string | null;
		division: string | null;
		createdAt: string;
	}[];
	watchTeams: WatchTeam[];
	watchWrestlers: WatchWrestler[];
}

/** Both sides of a pair link must agree to this many characters. */
const MIN_KEY_LENGTH = 16;

export type PairingState =
	| { status: "idle" }
	| { status: "joining" }
	| {
			status: "joined";
			favorites: number;
			watchTeams: number;
			watchWrestlers: number;
	  }
	| { status: "error"; message: string };

let pairing: PairingState = { status: "idle" };
const listeners = new Set<() => void>();

function setPairing(next: PairingState): void {
	pairing = next;
	for (const listener of listeners) listener();
}

export function subscribePairing(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function pairingState(): PairingState {
	return pairing;
}

export function dismissPairing(): void {
	setPairing({ status: "idle" });
}

/** `#pair=<householdKey>` keeps the secret out of server logs and referrers. */
export function readPairingKey(hash: string): string | null {
	if (!hash.startsWith(PAIR_PARAM)) return null;
	let value = hash.slice(PAIR_PARAM.length);
	try {
		value = decodeURIComponent(value);
	} catch {
		return null;
	}
	const key = value.trim();
	return key.length >= MIN_KEY_LENGTH ? key : null;
}

function teamKey(team: WatchTeam): string {
	return `${team.name.toLowerCase()}|${team.state ?? ""}`;
}

function mergeFavorites(
	local: FollowedWrestler[],
	remote: HouseholdSnapshot["favorites"],
): FollowedWrestler[] {
	const merged = new Map<string, FollowedWrestler>();
	for (const favorite of local) {
		merged.set(
			followKey(
				favorite.personKey,
				favorite.tournamentType,
				favorite.tournamentId,
			),
			favorite,
		);
	}
	for (const favorite of remote) {
		const key = favorite.followKey;
		if (merged.has(key)) continue;
		const tournamentId = Number(favorite.tournamentId);
		if (!Number.isFinite(tournamentId)) continue;
		merged.set(key, {
			personKey: favorite.personKey,
			name: favorite.name,
			team: favorite.team,
			tournamentType:
				favorite.tournamentType as FollowedWrestler["tournamentType"],
			tournamentId,
			tournamentName: favorite.tournamentName ?? "",
			eventStartDate: favorite.eventStartDate,
			wrestlerId: favorite.wrestlerId,
			weightClass: favorite.weightClass,
			division: favorite.division,
			createdAt: favorite.createdAt,
		});
	}
	return [...merged.values()];
}

/**
 * Join a household that was paired from another device.
 *
 * The server copy is merged into whatever this device already has rather than
 * replacing it, then pushed back up, so pairing never drops local follows.
 */
export async function adoptHousehold(key: string): Promise<PairingState> {
	setPairing({ status: "joining" });
	try {
		const remote = await apiGetAs<HouseholdSnapshot>("/api/household", key);
		const current = getAppState();

		appStore.set({
			...current,
			householdKey: key,
			favorites: mergeFavorites(current.favorites, remote.favorites ?? []),
			watchTeams: mergeWatchTeams(current.watchTeams, remote.watchTeams ?? []),
			watchWrestlers: mergeWatchWrestlers(
				current.watchWrestlers,
				remote.watchWrestlers ?? [],
			),
		});

		await syncHousehold();
		const next: PairingState = {
			status: "joined",
			favorites: remote.favorites?.length ?? 0,
			watchTeams: remote.watchTeams?.length ?? 0,
			watchWrestlers: remote.watchWrestlers?.length ?? 0,
		};
		setPairing(next);
		return next;
	} catch (error) {
		const message =
			error instanceof Error ? error.message : "Could not join that household";
		setPairing({ status: "error", message });
		return { status: "error", message };
	}
}

function mergeWatchTeams(local: WatchTeam[], remote: WatchTeam[]): WatchTeam[] {
	const merged = new Map(local.map((team) => [teamKey(team), team]));
	for (const team of remote) {
		const key = teamKey(team);
		if (!merged.has(key)) merged.set(key, team);
	}
	return [...merged.values()];
}

function mergeWatchWrestlers(
	local: WatchWrestler[],
	remote: WatchWrestler[],
): WatchWrestler[] {
	const merged = new Map(
		local.map((wrestler) => [wrestler.personKey, wrestler]),
	);
	for (const wrestler of remote) {
		if (!merged.has(wrestler.personKey))
			merged.set(wrestler.personKey, wrestler);
	}
	return [...merged.values()];
}

/**
 * Boot hook: if this page was opened from a pairing link, join that household
 * and drop the fragment from the address bar.
 */
export async function initPairing(): Promise<void> {
	if (typeof window === "undefined") return;

	const key = readPairingKey(window.location.hash);
	if (!key) return;

	const current = getAppState();
	// Seeded watch rules alone are not worth a prompt: pairing merges them, and a
	// fresh install should just work.
	const hasLocalWork = current.favorites.length > 0;

	if (hasLocalWork && current.householdKey !== key) {
		const proceed = window.confirm(
			"Join the household from the shared link? Your follows on this device will be merged in.",
		);
		if (!proceed) {
			clearPairingHash();
			return;
		}
	}

	await adoptHousehold(key);
	clearPairingHash();
}

function clearPairingHash(): void {
	const { pathname, search } = window.location;
	window.history.replaceState(null, "", `${pathname}${search}`);
}
