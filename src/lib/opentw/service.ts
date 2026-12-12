import { cached } from "./cache";
import {
	getClasses,
	getParticipants,
	getResults,
	getRoundOptions,
	getRoundResults,
	getTeams,
	getWeightClasses,
} from "./details";
import { BadRequestError, UpstreamError } from "./errors";
import { CLASS_TYPES, EVENT_TYPES, eventTypeFromAlias } from "./event-types";
import * as flo from "./flowrestling";
import * as tw from "./trackwrestling";
import type {
	BracketData,
	BracketSheet,
	EventTypeAlias,
	MatAssignment,
	MatchResult,
	Participant,
	RoundOptions,
	TeamScore,
	Tournament,
	TournamentClass,
	TournamentSearchPage,
	TournamentTeam,
	WeightClass,
	WeightResults,
} from "./types";
import { flowrestlingEventId, flowrestlingEventUrl } from "./upstream";

export interface SearchParams {
	query?: string;
	team?: string;
	state?: string;
	startDate?: string;
	endDate?: string;
	firstName?: string;
	lastName?: string;
	city?: string;
	page?: number;
}

export function assertEventType(value: string): EventTypeAlias {
	const definition = eventTypeFromAlias(value);
	if (!definition) {
		const valid = Object.keys(EVENT_TYPES).join(", ");
		throw new BadRequestError(
			`Invalid tournament type '${value}'. Expected one of: ${valid}`,
		);
	}
	return definition.alias;
}

export function parseTournamentId(value: string): number {
	const id = Number(value);
	if (!Number.isInteger(id) || id <= 0) {
		throw new BadRequestError("Tournament id must be a positive number");
	}
	return id;
}

export async function searchTournaments(
	params: SearchParams,
): Promise<TournamentSearchPage> {
	return tw.searchTournaments(params);
}

/** Text query for Flo's event index: the free-text box first, then the team filter. */
function floSearchTerm(params: SearchParams): string {
	return (params.query ?? params.team ?? "").trim();
}

export async function searchFlowrestlingEvents(
	term: string,
): Promise<Tournament[]> {
	return flo.searchEvents(term);
}

function searchDedupeKey(tournament: Tournament): string {
	return [
		tournament.start_date ?? "",
		tournament.name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, " ")
			.trim(),
	].join("|");
}

export interface CombinedSearchPage extends TournamentSearchPage {
	/** How many of the returned events came from FloWrestling. */
	floCount: number;
	/** The Flo term that was used, if any. */
	floTerm: string | null;
}

/**
 * Search TrackWrestling and FloWrestling together.
 *
 * TrackWrestling supplies paging (`page`) and exact state/date filters. Flo's
 * search has no such filters, so its 20 relevance-ranked hits are filtered
 * locally against the requested state and date range, then merged in. Flo is
 * only queried for the first page: its results are appended, not paged.
 */
export async function searchEverything(
	params: SearchParams,
): Promise<CombinedSearchPage> {
	const term = floSearchTerm(params);
	const includeFlo = term.length >= 2 && (params.page ?? 0) === 0;

	const [twResult, floResult] = await Promise.all([
		tw.searchTournaments(params),
		includeFlo
			? flo.searchEvents(term).catch(() => [] as Tournament[])
			: Promise.resolve([] as Tournament[]),
	]);

	const state = params.state?.trim().toUpperCase() ?? "";
	const from = params.startDate ?? "";
	const to = params.endDate ?? "";

	const seen = new Set(twResult.tournaments.map(searchDedupeKey));
	const extra: Tournament[] = [];
	for (const event of floResult) {
		if (state && (event.venue_state ?? "").toUpperCase() !== state) continue;
		const start = event.start_date ?? event.end_date ?? "";
		if (from && start && start < from) continue;
		if (to && start && start > to) continue;
		const key = searchDedupeKey(event);
		if (seen.has(key)) continue;
		seen.add(key);
		extra.push(event);
	}

	const tournaments = [...twResult.tournaments, ...extra].sort((a, b) =>
		(b.start_date ?? "").localeCompare(a.start_date ?? ""),
	);

	return {
		tournaments,
		page: twResult.page,
		total: twResult.total === null ? null : twResult.total + extra.length,
		hasMore: twResult.hasMore,
		floCount: extra.length,
		floTerm: includeFlo ? term : null,
	};
}

export async function resolveFloEvent(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<string | null> {
	// A `flo` event is already a Flo event id; there is no TrackWrestling id to
	// resolve, and asking TrackWrestling would 404 on the foreign id space.
	if (type === "flo") return String(tournamentId);

	return cached(`source:${type}:${tournamentId}`, 900, () =>
		flowrestlingEventId(type, tournamentId),
	);
}

export async function getTournament(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<Tournament> {
	const eventId = await resolveFloEvent(type, tournamentId);
	if (eventId) {
		const tournament = await flo.getTournamentInfo(type, tournamentId, eventId);
		return {
			...tournament,
			flowrestling_event_id: eventId,
			flowrestling_url: flowrestlingEventUrl(eventId),
			source: "flowrestling",
		};
	}

	const tournament = await tw.getTournamentInfo(type, tournamentId);
	if (!tournament) throw new UpstreamError("Tournament not found", 404);
	return tournament;
}

export async function getTournamentMatches(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<MatAssignment[]> {
	const eventId = await resolveFloEvent(type, tournamentId);
	return eventId
		? flo.getMatAssignments(eventId)
		: tw.getMatAssignments(type, tournamentId);
}

export async function getTournamentTeams(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<TournamentTeam[]> {
	const eventId = await resolveFloEvent(type, tournamentId);
	return eventId ? flo.getTeams(eventId) : getTeams(type, tournamentId);
}

export async function getTournamentParticipants(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<Participant[]> {
	const eventId = await resolveFloEvent(type, tournamentId);
	return eventId
		? flo.getParticipants(eventId)
		: getParticipants(type, tournamentId);
}

/**
 * Entry list plus the event's registered total, so callers can tell that Flo
 * truncated the table (it renders 100 rows and ignores offset parameters).
 */
export async function getTournamentParticipantPage(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<{ participants: Participant[]; total: number | null }> {
	const eventId = await resolveFloEvent(type, tournamentId);
	if (eventId) return flo.getParticipantPage(eventId);
	const participants = await getParticipants(type, tournamentId);
	return { participants, total: participants.length };
}

/**
 * Flo filters its entry list server-side, which is the only way to reach
 * wrestlers past the 100-row render limit.
 */
export async function searchTournamentParticipants(
	type: EventTypeAlias,
	tournamentId: number,
	term: string,
): Promise<Participant[]> {
	const eventId = await resolveFloEvent(type, tournamentId);
	if (eventId) return flo.searchParticipants(eventId, term);

	const needle = term.trim().toLowerCase();
	if (!needle) return getParticipants(type, tournamentId);
	const participants = await getParticipants(type, tournamentId);
	return participants.filter(
		(participant) =>
			participant.name.toLowerCase().includes(needle) ||
			(participant.team ?? "").toLowerCase().includes(needle),
	);
}

export async function getTournamentWeights(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<WeightClass[]> {
	const eventId = await resolveFloEvent(type, tournamentId);
	if (eventId) {
		if (CLASS_TYPES.includes(type)) {
			throw new UpstreamError(
				`${type[0].toUpperCase()}${type.slice(1)} tournaments list classes, not weight classes; see /classes`,
				404,
			);
		}
		return flo.getWeightClasses(eventId, type === "team");
	}
	return getWeightClasses(type, tournamentId);
}

export async function getTournamentClasses(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<TournamentClass[]> {
	const eventId = await resolveFloEvent(type, tournamentId);
	if (eventId) {
		if (!CLASS_TYPES.includes(type)) {
			throw new UpstreamError(
				"Only open and freestyle tournaments have classes; see /weights",
				404,
			);
		}
		return flo.getClasses(eventId);
	}
	return getClasses(type, tournamentId);
}

export async function getTournamentResults(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<WeightResults[]> {
	const eventId = await resolveFloEvent(type, tournamentId);
	return eventId ? flo.getResults(eventId) : getResults(type, tournamentId);
}

export async function getTournamentRoundOptions(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<RoundOptions> {
	const eventId = await resolveFloEvent(type, tournamentId);
	return eventId
		? flo.getRoundOptions(eventId)
		: getRoundOptions(type, tournamentId);
}

export async function getTournamentRoundResults(
	type: EventTypeAlias,
	tournamentId: number,
	roundId?: string,
	weightId?: string,
): Promise<MatchResult[]> {
	if (!roundId && !weightId) {
		throw new BadRequestError(
			"Pass round and/or weight; ids are listed at /rounds",
		);
	}
	const eventId = await resolveFloEvent(type, tournamentId);
	return eventId
		? flo.getRoundResults(eventId, roundId ?? null, weightId ?? null)
		: getRoundResults(type, tournamentId, roundId ?? null, weightId ?? null);
}

export async function getTournamentScores(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<TeamScore[]> {
	const eventId = await resolveFloEvent(type, tournamentId);
	return eventId
		? flo.getTeamScores(eventId)
		: tw.getTeamScores(type, tournamentId);
}

export async function getTournamentBrackets(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<BracketData> {
	const eventId = await resolveFloEvent(type, tournamentId);
	return eventId
		? flo.getBrackets(eventId)
		: tw.getBrackets(type, tournamentId);
}

export type BracketResponse =
	| { source: "flowrestling"; bracket: BracketSheet }
	| { source: "trackwrestling"; html: string; url: string };

export async function getTournamentBracket(
	type: EventTypeAlias,
	tournamentId: number,
	weightId: string,
	pages?: number[],
): Promise<BracketResponse> {
	const eventId = await resolveFloEvent(type, tournamentId);
	if (eventId) {
		return {
			source: "flowrestling",
			bracket: await flo.getBracketSheet(eventId, weightId),
		};
	}

	const numericWeight = Number(weightId);
	if (!Number.isInteger(numericWeight)) {
		throw new BadRequestError(
			"weight_class_id must be a number for TrackWrestling tournaments",
		);
	}
	const bracket = await tw.getBracketHtml(
		type,
		tournamentId,
		numericWeight,
		pages,
	);
	return { source: "trackwrestling", ...bracket };
}
