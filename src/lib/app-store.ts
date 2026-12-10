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

export interface WatchWrestler {
	personKey: string;
	name: string;
	team: string | null;
	createdAt: string;
}

const STARTER_WATCH_TEAMS: WatchTeam[] = [
	{
		name: "Creston Panthers",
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
		createdAt: "2026-12-10T00:00:00.000Z",
	},
	{
		personKey: "kodi lamasters|southwest valley",
		name: "Kodi LaMasters",
		team: "Southwest Valley",
		createdAt: "2026-12-10T00:00:00.000Z",
	},
];

export interface AppState {
	householdKey: string;
	favorites: FollowedWrestler[];
	watchTeams: WatchTeam[];
	watchWrestlers: WatchWrestler[];
	hasSeededWatchlist: boolean;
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
	if (current.hasSeededWatchlist) return;
	appStore.set({
		...current,
		watchTeams:
			current.watchTeams.length > 0 ? current.watchTeams : STARTER_WATCH_TEAMS,
		watchWrestlers:
			current.watchWrestlers.length > 0
				? current.watchWrestlers
				: STARTER_WATCH_WRESTLERS,
		hasSeededWatchlist: true,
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

export function addWatchWrestler(name: string, team: string | null): void {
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
