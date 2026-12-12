import type { EventBundle } from "#/hooks/use-event-data";
import { matchResultLabel } from "#/lib/format";
import { addDaysIso, todayIso } from "#/lib/opentw/dates";
import {
	getTournament,
	getTournamentBracket,
	getTournamentBrackets,
	getTournamentMatches,
	getTournamentParticipantPage,
	getTournamentResults,
	searchFlowrestlingEvents,
	searchTournamentParticipants,
	searchTournaments,
} from "#/lib/opentw/service";
import { teamsMatch } from "#/lib/opentw/text";
import type {
	EventTypeAlias,
	Participant,
	Tournament,
} from "#/lib/opentw/types";
import { opponentLabel, summarizeWrestler } from "#/lib/summary";
import type { FavoriteRow } from "./db";
import {
	listDiscoveredEvents,
	listHouseholds,
	loadEventCheck,
	loadHousehold,
	loadWrestlerState,
	markNotification,
	saveEventCheck,
	saveWrestlerState,
	upsertDiscoveredEvent,
} from "./db";
import { sendPushToHousehold } from "./push";

interface EventRef {
	type: EventTypeAlias;
	id: number;
	name: string;
	startDate: string | null;
	endDate: string | null;
	/** Structured division hints (FloWrestling supplies these). */
	gender?: string | null;
	level?: string | null;
}

/** Watch-team discovery pages through at most this many results pages. */
const DISCOVERY_PAGE_LIMIT = 3;

function discoveryNameKey(name: string, startDate: string | null): string {
	return `${startDate ?? ""}|${name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim()}`;
}

/**
 * Candidate events for a watched team from both indexes.
 *
 * TrackWrestling filters by team/state/date server-side. Flo has no such
 * filters, so its 20 relevance-ranked hits are narrowed to the team's state here
 * and any meet already found on TrackWrestling is skipped.
 */
async function discoveryCandidates(
	teamName: string,
	state: string | null,
): Promise<Tournament[]> {
	const candidates: Tournament[] = [];
	const names = new Set<string>();

	for (let page = 0; page < DISCOVERY_PAGE_LIMIT; page += 1) {
		const found = await searchTournaments({
			team: teamName,
			state: state ?? undefined,
			startDate: addDaysIso(-3),
			endDate: addDaysIso(21),
			page,
		});
		for (const event of found.tournaments) {
			candidates.push(event);
			names.add(discoveryNameKey(event.name, event.start_date));
		}
		if (!found.hasMore) break;
	}

	const wantedState = state?.toUpperCase() ?? "";
	const floEvents = await searchFlowrestlingEvents(teamName).catch(
		() => [] as Tournament[],
	);
	for (const event of floEvents) {
		if (
			wantedState &&
			(event.venue_state ?? "").toUpperCase() !== wantedState
		) {
			continue;
		}
		const key = discoveryNameKey(event.name, event.start_date);
		if (names.has(key)) continue;
		names.add(key);
		candidates.push(event);
	}

	return candidates;
}

function eventKey(type: string, id: number | string): string {
	return `${type}:${id}`;
}

const QUIET_EVENT_INTERVAL = 30 * 60 * 1000;
const FINISHED_EVENT_INTERVAL = 6 * 60 * 60 * 1000;

/**
 * How long a scan may skip an event. Live events change minute to minute, so
 * they are always checked; a finished event is stable for hours, and rebuilding
 * its bundle every ten minutes is pure cost.
 */
function eventCheckInterval(event: {
	startDate: string | null;
	endDate: string | null;
}): number {
	const start = event.startDate ?? event.endDate ?? "";
	const end = event.endDate ?? event.startDate ?? "";
	if (!start && !end) return 0;

	const today = todayIso();
	if (today >= start && today <= end) return 0;
	return today < start ? QUIET_EVENT_INTERVAL : FINISHED_EVENT_INTERVAL;
}

async function shouldSkipEvent(
	keyHash: string,
	key: string,
	startDate: string | null,
	endDate: string | null,
): Promise<boolean> {
	const interval = eventCheckInterval({ startDate, endDate });
	if (interval === 0) return false;

	const checkedAt = await loadEventCheck(keyHash, key);
	if (!checkedAt) return false;

	const age = Date.now() - Date.parse(checkedAt);
	return Number.isFinite(age) && age < interval;
}

function participantKey(participant: Participant): string {
	return participant.id
		? `id:${participant.id}`
		: `${participant.name}|${participant.team ?? ""}`;
}

interface MatchingHousehold {
	watchTeams: { name: string; state: string | null }[];
	watchWrestlers: { name: string; team: string | null }[];
	favorites: { name: string }[];
}

/**
 * Entry list for matching, complete even when the source truncates it.
 *
 * Flo renders at most 100 entries and ignores offset parameters. Its search
 * filters the whole list server-side but only matches athlete names — a team
 * name returns nothing — so ask for each person we follow by name.
 */
async function loadParticipantsForMatching(
	type: EventTypeAlias,
	id: number,
	household: MatchingHousehold,
): Promise<Participant[]> {
	const page = await getTournamentParticipantPage(type, id);
	if (page.total === null || page.participants.length >= page.total) {
		return page.participants;
	}

	const terms = new Set<string>();
	for (const wrestler of household.watchWrestlers) terms.add(wrestler.name);
	for (const favorite of household.favorites) terms.add(favorite.name);

	const seen = new Set(page.participants.map(participantKey));
	const merged = [...page.participants];
	for (const term of terms) {
		const found = await searchTournamentParticipants(type, id, term).catch(
			() => [] as Participant[],
		);
		for (const participant of found) {
			const key = participantKey(participant);
			if (seen.has(key)) continue;
			seen.add(key);
			merged.push(participant);
		}
	}
	return merged;
}

function isInWindow(start: string | null, end: string | null): boolean {
	const from = addDaysIso(-3);
	const to = addDaysIso(21);
	const startDate = start ?? end;
	const endDate = end ?? start;
	if (!startDate || !endDate) return false;
	return endDate >= from && startDate <= to;
}

function normalizeName(value: string | null | undefined): string {
	return (value ?? "")
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

interface PersonContext {
	gender?: string | null;
	level?: string | null;
	weight?: string | null;
	eventName?: string | null;
}

function hasGirls(text: string): boolean {
	return /\b(girls?|women|female)\b/.test(text);
}

function hasBoys(text: string): boolean {
	return /\b(boys?|men|male)\b/.test(text);
}

function hasMiddleSchool(text: string): boolean {
	return /\b(middle|junior high|jh|ms|7th|8th)\b/.test(text);
}

function hasHighSchool(text: string): boolean {
	return /\b(high school|hs|varsity|jv|9th|10th|11th|12th|freshman|sophomore|junior|senior)\b/.test(
		text,
	);
}

function weightMatches(
	participant: Participant,
	targetWeight: string | null | undefined,
): boolean {
	if (!targetWeight) return true;
	const target = Number.parseFloat(targetWeight.replace(/[^\d.]/g, ""));
	if (!Number.isFinite(target)) return true;
	const text = [participant.weight_class, participant.weight]
		.filter(Boolean)
		.join(" ");
	const numbers = [...text.matchAll(/\d+(?:\.\d+)?/g)].map((match) =>
		Number.parseFloat(match[0]),
	);
	if (numbers.length === 0) return true;
	return numbers.some((number) => Math.abs(number - target) <= 12);
}

function participantMatchesPerson(
	participant: Participant,
	name: string,
	team: string | null,
	wrestlerId?: string | null,
	context: PersonContext = {},
): boolean {
	if (
		wrestlerId &&
		participant.id !== null &&
		String(participant.id) === wrestlerId
	) {
		return true;
	}

	const participantName = normalizeName(participant.name);
	const targetName = normalizeName(name);
	if (participantName !== targetName) return false;
	if (team && participant.team && !teamsMatch(participant.team, team)) {
		return false;
	}

	const contextText = normalizeName(
		[context.eventName, participant.division, participant.weight_class]
			.filter(Boolean)
			.join(" "),
	);
	if (
		context.gender === "girls" &&
		hasBoys(contextText) &&
		!hasGirls(contextText)
	) {
		return false;
	}
	if (
		context.gender === "boys" &&
		hasGirls(contextText) &&
		!hasBoys(contextText)
	) {
		return false;
	}
	if (context.level === "middle school") {
		if (hasHighSchool(contextText) && !hasMiddleSchool(contextText))
			return false;
	}
	if (context.level === "high school") {
		if (hasMiddleSchool(contextText) && !hasHighSchool(contextText))
			return false;
	}
	if (!weightMatches(participant, context.weight)) return false;

	return true;
}

function participantMatchesFavorite(
	participant: Participant,
	favorite: FavoriteRow,
): boolean {
	return participantMatchesPerson(
		participant,
		favorite.name,
		favorite.team,
		favorite.wrestlerId,
	);
}

async function buildBundle(event: EventRef): Promise<EventBundle | null> {
	try {
		const info = await getTournament(event.type, event.id);
		const [results, brackets, matches] = await Promise.all([
			getTournamentResults(event.type, event.id).catch(() => []),
			getTournamentBrackets(event.type, event.id).catch(() => ({
				divisions: [],
				weights: [],
				templates: [],
				bracket_types: [],
			})),
			getTournamentMatches(event.type, event.id).catch(() => []),
		]);
		return { info, results, brackets, matches };
	} catch (error) {
		console.error(
			"cron: could not build event bundle",
			eventKey(event.type, event.id),
			error,
		);
		return null;
	}
}

function nextLabel(
	opponent: string | null,
	round: string | null,
	mat: number | null,
	bout: number | null,
): string | null {
	const parts = [
		opponent ?? "Opponent TBD",
		round,
		mat ? `Mat ${mat}` : null,
		bout ? `Bout ${bout}` : null,
	];
	return parts.filter(Boolean).join(" · ") || null;
}

export async function scanHousehold(
	keyHash: string,
	discovery: boolean,
): Promise<void> {
	const household = await loadHousehold(keyHash);
	if (household.favorites.length === 0 && household.watchWrestlers.length === 0)
		return;

	const events = new Map<string, EventRef>();
	for (const favorite of household.favorites) {
		const id = Number(favorite.tournamentId);
		if (!Number.isFinite(id)) continue;
		if (!isInWindow(favorite.eventStartDate, favorite.eventStartDate)) continue;
		events.set(eventKey(favorite.tournamentType, id), {
			type: favorite.tournamentType as EventTypeAlias,
			id,
			name: favorite.tournamentName ?? "",
			startDate: favorite.eventStartDate,
			endDate: favorite.eventStartDate,
		});
	}

	if (discovery) {
		for (const team of household.watchTeams) {
			try {
				const candidates = await discoveryCandidates(team.name, team.state);
				const seen = new Set<string>();
				for (const event of candidates) {
					if (!isInWindow(event.start_date, event.end_date)) continue;
					const key = eventKey(event.event_type, event.id);
					if (seen.has(key)) continue;
					seen.add(key);
					if (events.has(key)) continue;
					// Skip entry lists we already read recently; the search itself is
					// cheap, fetching every participant page is not.
					if (
						await shouldSkipEvent(
							keyHash,
							key,
							event.start_date,
							event.end_date,
						)
					) {
						continue;
					}

					let participants: Participant[] = [];
					try {
						participants = await loadParticipantsForMatching(
							event.event_type as EventTypeAlias,
							event.id,
							household,
						);
					} catch {
						continue;
					}
					await saveEventCheck(keyHash, key);

					const matched =
						household.favorites.some((favorite) =>
							participants.some((participant) =>
								participantMatchesFavorite(participant, favorite),
							),
						) ||
						household.watchWrestlers.some((wrestler) =>
							participants.some((participant) =>
								participantMatchesPerson(
									participant,
									wrestler.name,
									wrestler.team,
								),
							),
						);
					if (!matched) continue;

					events.set(key, {
						type: event.event_type as EventTypeAlias,
						id: event.id,
						name: event.name,
						startDate: event.start_date,
						endDate: event.end_date,
						gender: event.gender,
						level: event.level,
					});
					await upsertDiscoveredEvent(keyHash, {
						eventKey: key,
						tournamentType: event.event_type,
						tournamentId: String(event.id),
						name: event.name,
						startDate: event.start_date,
						endDate: event.end_date,
						venueCity: event.venue_city,
						venueState: event.venue_state,
						source: event.source,
					});
				}
			} catch (error) {
				console.error("cron: watch team search failed", team.name, error);
			}
		}

		const discovered = await listDiscoveredEvents(keyHash);
		for (const event of discovered) {
			if (!isInWindow(event.startDate, event.endDate)) continue;
			const id = Number(event.tournamentId);
			if (!Number.isFinite(id)) continue;
			const key = event.eventKey;
			if (events.has(key)) continue;
			events.set(key, {
				type: event.tournamentType as EventTypeAlias,
				id,
				name: event.name,
				startDate: event.startDate,
				endDate: event.endDate,
			});
		}
	}

	for (const event of events.values()) {
		const key = eventKey(event.type, event.id);
		if (await shouldSkipEvent(keyHash, key, event.startDate, event.endDate)) {
			continue;
		}

		const directFavorites = household.favorites.filter(
			(favorite) =>
				favorite.tournamentType === event.type &&
				Number(favorite.tournamentId) === event.id,
		);

		// Load the entry list before the bundle: a bundle fetches results and every
		// weight's bracket, and most events have nobody we follow.
		let participants: Participant[] = [];
		try {
			participants = await loadParticipantsForMatching(
				event.type,
				event.id,
				household,
			);
		} catch {
			participants = [];
		}

		interface Candidate {
			personKey: string;
			name: string;
			team: string | null;
			wrestlerId: string | null;
			weightClass: string | null;
			division: string | null;
			gender: string | null;
			level: string | null;
			weightTarget: string | null;
			createdAt: string;
			watchOnly: boolean;
		}

		const candidates = new Map<string, Candidate>();
		for (const favorite of household.favorites) {
			const participant =
				participants.find((entry) =>
					participantMatchesFavorite(entry, favorite),
				) ?? null;
			const isDirect = directFavorites.some(
				(entry) => entry.personKey === favorite.personKey,
			);
			if (!participant && !isDirect) continue;
			candidates.set(favorite.personKey, {
				personKey: favorite.personKey,
				name: favorite.name,
				team: favorite.team,
				wrestlerId: participant?.id
					? String(participant.id)
					: favorite.wrestlerId,
				weightClass: participant?.weight_class ?? favorite.weightClass,
				division: participant?.division ?? favorite.division,
				gender: null,
				level: null,
				weightTarget: null,
				createdAt: favorite.createdAt,
				watchOnly: !isDirect,
			});
		}

		for (const wrestler of household.watchWrestlers) {
			const participant = participants.find((entry) =>
				participantMatchesPerson(
					entry,
					wrestler.name,
					wrestler.team,
					undefined,
					{
						gender: wrestler.gender ?? event.gender ?? null,
						level: wrestler.level ?? event.level ?? null,
						weight: wrestler.weight,
						eventName: event.name,
					},
				),
			);
			if (!participant) continue;
			if (candidates.has(wrestler.personKey)) continue;
			candidates.set(wrestler.personKey, {
				personKey: wrestler.personKey,
				name: wrestler.name,
				team: wrestler.team,
				wrestlerId: participant.id ? String(participant.id) : null,
				weightClass: participant.weight_class,
				division: participant.division,
				gender: wrestler.gender,
				level: wrestler.level,
				weightTarget: wrestler.weight,
				createdAt: wrestler.createdAt,
				watchOnly: true,
			});
		}

		// Record before the early exit so events with nobody in them are also
		// remembered and skipped next time.
		await saveEventCheck(keyHash, key);

		if (candidates.size === 0) continue;

		const bundle = await buildBundle(event);
		if (!bundle) continue;
		if (!bundle.info.name && event.name) bundle.info.name = event.name;

		for (const candidate of candidates.values()) {
			const participant =
				participants.find((entry) =>
					participantMatchesPerson(
						entry,
						candidate.name,
						candidate.team,
						candidate.wrestlerId,
						candidate.watchOnly
							? {
									gender: candidate.gender ?? event.gender ?? null,
									level: candidate.level ?? event.level ?? null,
									weight: candidate.weightTarget,
									eventName: event.name,
								}
							: undefined,
					),
				) ?? null;
			const weightClass = candidate.weightClass;

			let bracketSheet = null;
			if (weightClass && bundle.brackets.weights.length > 0) {
				const weight = bundle.brackets.weights.find(
					(entry) =>
						entry.weight_name === weightClass ||
						String(entry.weight_id) === weightClass,
				);
				if (weight) {
					try {
						const bracket = await getTournamentBracket(
							event.type,
							event.id,
							String(weight.weight_id),
						);
						if (bracket.source === "flowrestling") {
							bracketSheet = bracket.bracket;
						}
					} catch {
						bracketSheet = null;
					}
				}
			}

			const summary = summarizeWrestler(
				{
					personKey: candidate.personKey,
					name: candidate.name,
					team: candidate.team,
					tournamentType: event.type,
					tournamentId: event.id,
					tournamentName: event.name,
					eventStartDate: event.startDate,
					wrestlerId: candidate.wrestlerId,
					weightClass,
					division: candidate.division,
					createdAt: candidate.createdAt,
				},
				bundle,
				bracketSheet,
				participant,
			);

			const next =
				summary.next &&
				nextLabel(
					summary.next.opponent,
					summary.next.round,
					summary.next.mat,
					summary.next.bout,
				);
			const lastResult = summary.last
				? `${summary.last.outcome} vs ${opponentLabel(summary.last)} (${matchResultLabel(summary.last.match)})`
				: null;

			const previous = await loadWrestlerState(
				keyHash,
				candidate.personKey,
				eventKey(event.type, event.id),
			);

			if (!previous && candidate.watchOnly) {
				// One alert per person+event, and never for something already finished.
				const finishing = event.endDate ?? event.startDate ?? "";
				const current = finishing >= addDaysIso(0);
				const foundKey = `${eventKey(event.type, event.id)}:${candidate.personKey}:found`;
				if (current && (await markNotification(keyHash, foundKey))) {
					await sendPushToHousehold(keyHash, {
						title: `${candidate.name} is entered`,
						body: [
							event.name,
							[candidate.team, weightClass].filter(Boolean).join(" · "),
						]
							.filter(Boolean)
							.join(" — "),
						tag: foundKey,
						url: `/tournaments/${event.type}/${event.id}`,
					});
				}
			}

			if (previous) {
				let message: { kind: string; title: string; body: string } | null =
					null;

				if (
					summary.next?.status === "on_deck" &&
					previous.nextStatus !== "on_deck"
				) {
					message = {
						kind: "on-deck",
						title: `${candidate.name} is on deck`,
						body: [event.name, next].filter(Boolean).join(" · "),
					};
				} else if (
					summary.next?.status === "in_progress" &&
					previous.nextStatus !== "in_progress"
				) {
					message = {
						kind: "wrestling",
						title: `${candidate.name} is wrestling`,
						body: [event.name, next].filter(Boolean).join(" · "),
					};
				} else if (next && next !== previous.nextLabel) {
					message = {
						kind: "next",
						title: `${candidate.name}: ${next}`,
						body: event.name,
					};
				} else if (lastResult && lastResult !== previous.lastResult) {
					message = {
						kind: "result",
						title: `${candidate.name}: ${lastResult}`,
						body: event.name,
					};
				} else if (!previous.nextLabel && next) {
					message = {
						kind: "bracket",
						title: `${candidate.name}'s bracket is out`,
						body: [event.name, next].filter(Boolean).join(" · "),
					};
				}

				if (message) {
					const notificationKey = `${eventKey(event.type, event.id)}:${candidate.personKey}:${message.kind}:${next ?? ""}:${lastResult ?? ""}`;
					const isNew = await markNotification(keyHash, notificationKey);
					if (isNew) {
						await sendPushToHousehold(keyHash, {
							title: message.title,
							body: message.body,
							tag: notificationKey,
							url: `/tournaments/${event.type}/${event.id}`,
						});
					}
				}
			}

			await saveWrestlerState(
				keyHash,
				candidate.personKey,
				eventKey(event.type, event.id),
				{
					nextLabel: next,
					nextStatus: summary.next?.status ?? null,
					lastResult,
				},
			);
		}
	}
}

export async function runScheduled(event: ScheduledController): Promise<void> {
	const discovery = event.cron === "0 */6 * * *";
	const households = await listHouseholds();
	for (const keyHash of households) {
		try {
			await scanHousehold(keyHash, discovery);
		} catch (error) {
			console.error("cron: household scan failed", error);
		}
	}
}
