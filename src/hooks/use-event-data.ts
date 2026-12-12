import { useQuery } from "@tanstack/react-query";
import { apiGet, apiGetWithMeta } from "#/lib/api-client";
import { eventStatus } from "#/lib/format";
import type { BracketResponse } from "#/lib/opentw/service";
import type {
	BracketData,
	EventTypeAlias,
	MatAssignment,
	Participant,
	Tournament,
	WeightResults,
} from "#/lib/opentw/types";

const FIVE_MINUTES = 5 * 60 * 1000;
const ONE_MINUTE = 60 * 1000;

export interface EntryList {
	participants: Participant[];
	/** Registered entries for the event, when the source reports one. */
	total: number | null;
	/** True when the source returned only the first page of a larger list. */
	truncated: boolean;
}

function liveInterval(tournament: Tournament | undefined): number | false {
	if (!tournament) return false;
	return eventStatus(tournament.start_date, tournament.end_date) === "live"
		? 30_000
		: false;
}

export interface DiscoveredEvent {
	eventKey: string;
	tournamentType: EventTypeAlias;
	tournamentId: string;
	name: string;
	startDate: string | null;
	endDate: string | null;
}

export function useDiscoveredEvents() {
	return useQuery({
		queryKey: ["discovered-events"],
		queryFn: () => apiGet<DiscoveredEvent[]>("/api/discovered"),
		staleTime: FIVE_MINUTES,
	});
}

export function useTournament(type: EventTypeAlias, id: number) {
	return useQuery({
		queryKey: ["tournament", type, id],
		queryFn: () => apiGet<Tournament>(`/api/tournaments/${type}/${id}`),
		staleTime: FIVE_MINUTES,
	});
}

export function useEntries(type: EventTypeAlias, id: number, search?: string) {
	const term = search?.trim() ?? "";
	return useQuery({
		queryKey: ["entries", type, id, term],
		queryFn: async (): Promise<EntryList> => {
			const result = await apiGetWithMeta<
				Participant[],
				{ total?: number | null; truncated?: boolean }
			>(`/api/tournaments/${type}/${id}/wrestlers`, {
				search: term || undefined,
			});
			return {
				participants: result.data,
				total: result.meta?.total ?? null,
				truncated: result.meta?.truncated ?? false,
			};
		},
		staleTime: FIVE_MINUTES,
	});
}

export function useResults(
	type: EventTypeAlias,
	id: number,
	tournament?: Tournament,
) {
	return useQuery({
		queryKey: ["results", type, id],
		queryFn: () =>
			apiGet<WeightResults[]>(`/api/tournaments/${type}/${id}/results`),
		staleTime: ONE_MINUTE,
		refetchInterval: liveInterval(tournament),
	});
}

export function useBrackets(
	type: EventTypeAlias,
	id: number,
	tournament?: Tournament,
) {
	return useQuery({
		queryKey: ["brackets", type, id],
		queryFn: () =>
			apiGet<BracketData>(`/api/tournaments/${type}/${id}/brackets`),
		staleTime: FIVE_MINUTES,
		refetchInterval: liveInterval(tournament),
	});
}

export function useBracket(
	type: EventTypeAlias,
	id: number,
	weightId: string | null,
) {
	return useQuery({
		queryKey: ["bracket", type, id, weightId],
		queryFn: () =>
			apiGet<BracketResponse>(
				`/api/tournaments/${type}/${id}/brackets/${weightId}`,
			),
		enabled: Boolean(weightId),
		staleTime: ONE_MINUTE,
	});
}

export function useMatches(
	type: EventTypeAlias,
	id: number,
	tournament?: Tournament,
) {
	return useQuery({
		queryKey: ["matches", type, id],
		queryFn: () =>
			apiGet<MatAssignment[]>(`/api/tournaments/${type}/${id}/matches`),
		staleTime: 10_000,
		refetchInterval: liveInterval(tournament),
		retry: false,
	});
}

async function safe<T>(promise: Promise<T>, fallback: T): Promise<T> {
	try {
		return await promise;
	} catch {
		return fallback;
	}
}

export interface EventBundle {
	info: Tournament;
	results: WeightResults[];
	brackets: BracketData;
	matches: MatAssignment[];
}

export async function fetchEventBundle(
	type: EventTypeAlias,
	id: number,
): Promise<EventBundle> {
	const info = await apiGet<Tournament>(`/api/tournaments/${type}/${id}`);
	const [results, brackets, matches] = await Promise.all([
		safe(apiGet<WeightResults[]>(`/api/tournaments/${type}/${id}/results`), []),
		safe(apiGet<BracketData>(`/api/tournaments/${type}/${id}/brackets`), {
			divisions: [],
			weights: [],
			templates: [],
			bracket_types: [],
		}),
		safe(apiGet<MatAssignment[]>(`/api/tournaments/${type}/${id}/matches`), []),
	]);
	return { info, results, brackets, matches };
}

export function useEventBundle(type: EventTypeAlias, id: number) {
	return useQuery({
		queryKey: ["event-bundle", type, id],
		queryFn: () => fetchEventBundle(type, id),
		staleTime: ONE_MINUTE,
		refetchInterval: (query) => liveInterval(query.state.data?.info),
	});
}
