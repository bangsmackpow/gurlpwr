import { personKey as makePersonKey } from "./opentw/text";
import type { EventTypeAlias } from "./opentw/types";
import { createLocalStore } from "./store";

export interface FollowedWrestler {
	personKey: string;
	name: string;
	team: string | null;
	tournamentType: EventTypeAlias;
	tournamentId: number;
	tournamentName: string;
	eventStartDate: string | null;
	wrestlerId: string | null;
	weightClass: string | null;
	division: string | null;
	createdAt: string;
}

export interface WatchTeam {
	name: string;
	state: string | null;
	createdAt: string;
}

export type WatchGender = "girls" | "boys";
export type WatchLevel = "high school" | "middle school";

export interface WatchWrestler {
	personKey: string;
	name: string;
	team: string | null;
	gender: WatchGender | null;
	level: WatchLevel | null;
	weight: string | null;
	createdAt: string;
}

const WATCHLIST_VERSION = 4;

const STARTER_WATCH_TEAMS: WatchTeam[] = [
	{
		name: "Creston Panthers",
		state: "IA",
		createdAt: "2026-12-10T00:00:00.000Z",
	},
	{
		name: "Creston",
		state: "IA",
		createdAt: "2026-12-10T00:00:00.000Z",
	},
	{
		name: "Southwest Valley",
		state: "IA",
		createdAt: "2026-12-10T00:00:00.000Z",
	},
];

const STARTER_WATCH_WRESTLERS: WatchWrestler[] = [
	{
		personKey: "lydia williams|creston panthers",
		name: "Lydia Williams",
		team: "Creston Panthers",
		gender: "girls",
		level: "high school",
		weight: "190",
		createdAt: "2026-12-10T00:00:00.000Z",
	},
	{
		personKey: "kodi lamasters|southwest valley",
		name: "Kodi LaMasters",
		team: "Southwest Valley",
		gender: "girls",
		level: "middle school",
		weight: null,
		createdAt: "2026-12-10T00:00:00.000Z",
	},
];

/**
 * Starter weights superseded by a later watchlist version. Used so a migration
 * can correct the built-in value without overwriting a weight the user chose.
 */
const SUPERSEDED_STARTER_WEIGHTS: Record<string, string> = {
	"lydia williams|creston panthers": "170",
};

export interface AppState {
	householdKey: string;
	favorites: FollowedWrestler[];
	watchTeams: WatchTeam[];
	watchWrestlers: WatchWrestler[];
	hasSeededWatchlist: boolean;
	watchlistVersion: number;
	pushEnabled: boolean;
	lastSyncAt: string | null;
}

function randomKey(): string {
	const bytes = new Uint8Array(24);
	globalThis.crypto.getRandomValues(bytes);
	return Array.from(bytes)
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

function initialState(): AppState {
	return {
		// Filled in lazily in the browser. Generating random values at module scope is
		// disallowed in a Cloudflare Worker, where this module is also imported for SSR.
		householdKey: "",
		favorites: [],
		watchTeams: [],
		watchWrestlers: [],
		hasSeededWatchlist: false,
		watchlistVersion: 0,
		pushEnabled: false,
		lastSyncAt: null,
	};
}

export const appStore = createLocalStore<AppState>(
	"gurlpwr.state.v1",
	initialState,
);

export function useAppState<S>(selector: (state: AppState) => S): S {
	return appStore.useStore(selector);
}

export function getAppState(): AppState {
	return appStore.get();
}

export function ensureHouseholdKey(): string {
	const current = appStore.get();
	if (current.householdKey) return current.householdKey;
	const householdKey = randomKey();
	appStore.set({ ...current, householdKey });
	return householdKey;
}

function seedStarterWatchlist(): void {
	const current = appStore.get();
	if (current.watchlistVersion >= WATCHLIST_VERSION) return;

	const teamMap = new Map(
		current.watchTeams.map((team) => [
			`${team.name.toLowerCase()}|${team.state ?? ""}`,
			team,
		]),
	);
	for (const team of STARTER_WATCH_TEAMS) {
		const key = `${team.name.toLowerCase()}|${team.state ?? ""}`;
		if (!teamMap.has(key)) teamMap.set(key, team);
	}

	const wrestlerMap = new Map(
		current.watchWrestlers.map((wrestler) => [wrestler.personKey, wrestler]),
	);
	for (const wrestler of STARTER_WATCH_WRESTLERS) {
		const existing = wrestlerMap.get(wrestler.personKey);
		if (!existing) {
			wrestlerMap.set(wrestler.personKey, wrestler);
			continue;
		}
		const next = { ...existing, ...wrestler, createdAt: existing.createdAt };
		// Keep a weight the user picked by hand; only fix a stale built-in default.
		const superseded = SUPERSEDED_STARTER_WEIGHTS[wrestler.personKey];
		if (existing.weight && superseded && existing.weight !== superseded) {
			next.weight = existing.weight;
		}
		wrestlerMap.set(wrestler.personKey, next);
	}

	appStore.set({
		...current,
		watchTeams: [...teamMap.values()],
		watchWrestlers: [...wrestlerMap.values()],
		hasSeededWatchlist: true,
		watchlistVersion: WATCHLIST_VERSION,
	});
}

if (typeof window !== "undefined") {
	ensureHouseholdKey();
	seedStarterWatchlist();
}

export function followKey(
	personKey: string,
	tournamentType: string,
	tournamentId: number,
): string {
	return `${personKey}|${tournamentType}|${tournamentId}`;
}

export function followWrestler(
	input: Omit<FollowedWrestler, "createdAt">,
): void {
	const current = appStore.get();
	const key = followKey(
		input.personKey,
		input.tournamentType,
		input.tournamentId,
	);
	if (
		current.favorites.some(
			(favorite) =>
				followKey(
					favorite.personKey,
					favorite.tournamentType,
					favorite.tournamentId,
				) === key,
		)
	) {
		return;
	}
	appStore.set({
		...current,
		favorites: [
			...current.favorites,
			{ ...input, createdAt: new Date().toISOString() },
		],
	});
}

export function unfollowWrestler(
	personKey: string,
	tournamentType: EventTypeAlias,
	tournamentId: number,
): void {
	const current = appStore.get();
	const key = followKey(personKey, tournamentType, tournamentId);
	appStore.set({
		...current,
		favorites: current.favorites.filter(
			(favorite) =>
				followKey(
					favorite.personKey,
					favorite.tournamentType,
					favorite.tournamentId,
				) !== key,
		),
	});
}

export function removeEventFavorites(
	tournamentType: EventTypeAlias,
	tournamentId: number,
): void {
	const current = appStore.get();
	appStore.set({
		...current,
		favorites: current.favorites.filter(
			(favorite) =>
				favorite.tournamentType !== tournamentType ||
				favorite.tournamentId !== tournamentId,
		),
	});
}

export function isFollowing(
	personKey: string,
	tournamentType: EventTypeAlias,
	tournamentId: number,
): boolean {
	const key = followKey(personKey, tournamentType, tournamentId);
	return appStore
		.get()
		.favorites.some(
			(favorite) =>
				followKey(
					favorite.personKey,
					favorite.tournamentType,
					favorite.tournamentId,
				) === key,
		);
}

export function addWatchTeam(name: string, state: string | null): void {
	const current = appStore.get();
	const normalized = name.trim();
	if (!normalized) return;
	if (
		current.watchTeams.some(
			(team) =>
				team.name.toLowerCase() === normalized.toLowerCase() &&
				(team.state ?? "") === (state ?? ""),
		)
	) {
		return;
	}
	appStore.set({
		...current,
		watchTeams: [
			...current.watchTeams,
			{
				name: normalized,
				state: state?.trim().toUpperCase() || null,
				createdAt: new Date().toISOString(),
			},
		],
	});
}

export function removeWatchTeam(name: string, state: string | null): void {
	const current = appStore.get();
	appStore.set({
		...current,
		watchTeams: current.watchTeams.filter(
			(team) => team.name !== name || (team.state ?? "") !== (state ?? ""),
		),
	});
}

export function addWatchWrestler(
	name: string,
	team: string | null,
	details: {
		gender?: WatchGender | null;
		level?: WatchLevel | null;
		weight?: string | null;
	} = {},
): void {
	const current = appStore.get();
	const normalized = name.trim();
	if (!normalized) return;
	const key = makePersonKey(normalized, team);
	if (current.watchWrestlers.some((wrestler) => wrestler.personKey === key)) {
		return;
	}
	appStore.set({
		...current,
		watchWrestlers: [
			...current.watchWrestlers,
			{
				personKey: key,
				name: normalized,
				team: team?.trim() || null,
				gender: details.gender ?? null,
				level: details.level ?? null,
				weight: details.weight?.trim() || null,
				createdAt: new Date().toISOString(),
			},
		],
	});
}

export function removeWatchWrestler(personKey: string): void {
	const current = appStore.get();
	appStore.set({
		...current,
		watchWrestlers: current.watchWrestlers.filter(
			(wrestler) => wrestler.personKey !== personKey,
		),
	});
}

export function setPushEnabled(enabled: boolean): void {
	const current = appStore.get();
	appStore.set({ ...current, pushEnabled: enabled });
}

export function clearLocalData(): void {
	if (typeof window === "undefined") return;
	window.localStorage.removeItem("gurlpwr.state.v1");
	window.location.reload();
}
