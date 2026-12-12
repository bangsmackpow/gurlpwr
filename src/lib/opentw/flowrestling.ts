import * as cheerio from "cheerio";
import { cached } from "./cache";
import { UpstreamError } from "./errors";
import type {
	BracketBout,
	BracketData,
	BracketSheet,
	BracketSide,
	BracketWeight,
	Competitor,
	Division,
	EventTypeAlias,
	MatAssignment,
	MatchResult,
	MatchStatus,
	Participant,
	Placement,
	RoundOptions,
	TeamScore,
	Tournament,
	TournamentClass,
	TournamentTeam,
	WeightClass,
	WeightResults,
	Wrestler,
} from "./types";
import {
	fetchFloExperiences,
	fetchFloHtml,
	fetchFloJson,
	fetchFloRsc,
	flowrestlingEventUrl,
} from "./upstream";

interface FloHeader {
	eventId?: string;
	coreId?: string;
	title?: string;
	startDate?: string;
	endDate?: string;
	timeZone?: string;
	logoUrl?: string;
	eventStatus?: string;
}

interface FloDivisionContent {
	divisions?: Record<string, { text?: string; divisionId: string }[]>;
}

interface FloBracketOptionsContent {
	bracketOptions?: Record<string, { bracketId: string; text?: string }[]>;
}

interface CompactSide {
	id?: string;
	displayName?: string;
	name?: string;
	displayTeamName?: string;
	team?: string;
	grade?: string;
	score?: number;
	seed?: number;
	winner?: boolean;
	isUnattached?: boolean;
}

interface CompactBout {
	id?: string;
	matchNumber?: string | number | null;
	resultLabel?: string | null;
	winType?: string | null;
	state?: string | null;
	roundName?: string | null;
	matName?: string | null;
	top?: CompactSide | null;
	bottom?: CompactSide | null;
	winnerTo?: string | null;
	loserTo?: string | null;
	x?: number | null;
	y?: number | null;
}

interface CompactPlacement {
	participantId?: string;
	place?: number;
	name?: string;
	teamName?: string | null;
}

interface CompactBracket {
	status?: string;
	bracketName?: string;
	participantType?: string | null;
	bouts?: CompactBout[];
	placements?: CompactPlacement[];
	placementsError?: boolean;
}

interface BracketIndex {
	divisions: Division[];
	weights: BracketWeight[];
}

/** One row of Flo's `/search?q=…&tab=events` RSC payload. */
interface FloSearchItem {
	entityType?: string;
	id?: string;
	title?: string;
	url?: string;
	event?: {
		startDate?: string;
		endDate?: string;
		timeZone?: string;
		status?: string;
		venueName?: string | null;
		city?: string | null;
		region?: string | null;
		genders?: string[] | null;
		levels?: string[] | null;
		isSeasonTournament?: boolean;
	} | null;
}

interface FloSearchPage {
	kind?: string;
	total?: number;
	items?: FloSearchItem[];
}

const FLO_LEVEL_PATTERNS: [RegExp, "high school" | "middle school"][] = [
	[/middle school|junior high|\bjh\b|\bms\b/i, "middle school"],
	[/varsity|junior varsity|\bjv\b|high school|\bhs\b/i, "high school"],
];

function floGender(
	genders: string[] | null | undefined,
): "girls" | "boys" | null {
	const values = (genders ?? []).map((value) => value.toLowerCase());
	if (values.includes("female")) return "girls";
	if (values.includes("male")) return "boys";
	return null;
}

function floLevel(
	levels: string[] | null | undefined,
): "high school" | "middle school" | null {
	for (const level of levels ?? []) {
		for (const [pattern, mapped] of FLO_LEVEL_PATTERNS) {
			if (pattern.test(level)) return mapped;
		}
	}
	return null;
}

// Exported for fixture tests (scripts/parser-checks.mjs); not part of the public API.
export function floSearchTournament(item: FloSearchItem): Tournament | null {
	const event = item.event;
	if (!event) return null;

	const idMatch = /\/events\/(\d+)\//.exec(item.url ?? "");
	if (!idMatch) return null;
	const id = Number.parseInt(idMatch[1], 10);
	if (!Number.isFinite(id) || id <= 0) return null;

	const name = item.title?.trim();
	if (!name) return null;

	return {
		id,
		name,
		event_type: "flo",
		start_date: localDate(event.startDate, event.timeZone),
		end_date: localDate(event.endDate, event.timeZone),
		venue_name: event.venueName ?? null,
		venue_street: null,
		venue_city: event.city ?? null,
		venue_state: event.region ?? null,
		venue_zip: null,
		logo_url: null,
		event_flyer_url: null,
		website_url: null,
		registration_url: null,
		source: "flowrestling",
		flowrestling_event_id: String(id),
		flowrestling_url: flowrestlingEventUrl(String(id)),
		gender: floGender(event.genders),
		level: floLevel(event.levels),
	};
}

/**
 * Flo indexes the events TrackWrestling never sees — duals, tri-meets, and
 * everything else hosted on Flo. The search page renders 20 events per term and
 * carries venue, state, date, gender, and level metadata in its RSC payload.
 */
export async function searchEvents(term: string): Promise<Tournament[]> {
	const query = term.trim();
	if (query.length < 2) return [];

	const key = `flo:search:${query.toLowerCase()}`;
	return cached(key, 300, async () => {
		const rsc = await fetchFloRsc(
			`/search?q=${encodeURIComponent(query)}&tab=events`,
		);
		const page = (jsonValueAfter(rsc, "firstPage") ?? {}) as FloSearchPage;
		const items = Array.isArray(page.items) ? page.items : [];

		const seen = new Set<number>();
		const events: Tournament[] = [];
		for (const item of items) {
			const tournament = floSearchTournament(item);
			if (!tournament || seen.has(tournament.id)) continue;
			seen.add(tournament.id);
			events.push(tournament);
		}
		return events;
	});
}

function decodeJsString(raw: string): string {
	return raw.replace(
		/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g,
		(_match, sequence: string) => {
			if (sequence.startsWith("u")) {
				return String.fromCharCode(Number.parseInt(sequence.slice(1), 16));
			}
			if (sequence.startsWith("x")) {
				return String.fromCharCode(Number.parseInt(sequence.slice(1), 16));
			}
			const map: Record<string, string> = {
				n: "\n",
				r: "\r",
				t: "\t",
				b: "\b",
				f: "\f",
				v: "\v",
				"0": "\0",
				"\\": "\\",
				'"': '"',
				"'": "'",
				"/": "/",
			};
			return map[sequence] ?? sequence;
		},
	);
}

function rscText(html: string): string {
	const chunks: string[] = [];
	const pattern = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
	for (const match of html.matchAll(pattern)) {
		chunks.push(decodeJsString(match[1]));
	}
	return chunks.join("\n");
}

/**
 * Parse the JSON object or array that follows `"key":` in a flight payload.
 * Tracks both braces and brackets so arrays of objects survive.
 */
function jsonAfter(text: string, key: string): unknown {
	const marker = `"${key}":`;
	const index = text.indexOf(marker);
	if (index < 0) return null;

	let start = -1;
	for (let cursor = index + marker.length; cursor < text.length; cursor += 1) {
		const char = text[cursor];
		if (char === "{" || char === "[") {
			start = cursor;
			break;
		}
		// A string/number/null value: nothing structured to return.
		if (char !== " " && char !== "\t" && char !== "\n" && char !== "\r") {
			return null;
		}
	}
	if (start < 0) return null;

	const stack: string[] = [];
	let inString = false;
	let escaped = false;
	for (let position = start; position < text.length; position += 1) {
		const char = text[position];
		if (inString) {
			if (escaped) escaped = false;
			else if (char === "\\") escaped = true;
			else if (char === '"') inString = false;
			continue;
		}
		if (char === '"') {
			inString = true;
		} else if (char === "{" || char === "[") {
			stack.push(char);
		} else if (char === "}" || char === "]") {
			stack.pop();
			if (stack.length === 0) {
				try {
					return JSON.parse(text.slice(start, position + 1));
				} catch {
					return null;
				}
			}
		}
	}
	return null;
}

function jsonValueAfter(text: string, key: string): unknown {
	return jsonAfter(text, key);
}

function jsonArrayAfter(text: string, key: string): unknown[] | null {
	const value = jsonAfter(text, key);
	return Array.isArray(value) ? value : null;
}

function localDate(
	stamp: string | undefined,
	zone: string | undefined,
): string | null {
	if (!stamp) return null;
	const date = new Date(stamp);
	if (Number.isNaN(date.getTime())) return null;
	try {
		return new Intl.DateTimeFormat("en-CA", {
			timeZone: zone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		}).format(date);
	} catch {
		return stamp.slice(0, 10);
	}
}

function parseInfoPage(
	type: EventTypeAlias,
	tournamentId: number,
	eventId: string,
	html: string,
): Tournament {
	const $ = cheerio.load(html);
	const rsc = rscText(html);
	const headerValue = (jsonValueAfter(rsc, "header") ?? {}) as
		| FloHeader
		| { header?: FloHeader };
	const header =
		"header" in headerValue && headerValue.header
			? headerValue.header
			: (headerValue as FloHeader);
	const start = localDate(header.startDate, header.timeZone);
	const end = localDate(header.endDate, header.timeZone);

	const locationLink = $('a[href*="google.com/maps"]').first();
	const addressLines = $(".Q3KcgG_addressLine")
		.toArray()
		.map((line) => $(line).text().trim())
		.filter(Boolean);
	const venueName = locationLink.length ? locationLink.text().trim() : null;
	let street: string | null = null;
	let city: string | null = null;
	let state: string | null = null;
	let zip: string | null = null;

	if (addressLines.length > 0) {
		street = addressLines[0] ?? null;
		const cityLine = addressLines[1];
		if (cityLine) {
			const comma = cityLine.lastIndexOf(",");
			if (comma >= 0) {
				city = cityLine.slice(0, comma).trim() || null;
				const stateZip = cityLine
					.slice(comma + 1)
					.trim()
					.split(/\s+/);
				state = stateZip[0] || null;
				zip = stateZip[1] || null;
			} else {
				city = cityLine;
			}
		}
	}

	return {
		id: tournamentId,
		name: header.title ?? $("h1").first().text().trim(),
		event_type: type,
		start_date: start,
		end_date: end && end !== start ? end : null,
		venue_name: venueName,
		venue_street: street,
		venue_city: city,
		venue_state: state,
		venue_zip: zip,
		logo_url: header.logoUrl ?? null,
		event_flyer_url: null,
		website_url: null,
		registration_url: null,
		source: "flowrestling",
		flowrestling_event_id: eventId,
		flowrestling_url: flowrestlingEventUrl(eventId),
	};
}

export async function getTournamentInfo(
	type: EventTypeAlias,
	tournamentId: number,
	eventId: string,
): Promise<Tournament> {
	const key = `flo:info:${eventId}`;
	return cached(key, 300, async () => {
		const html = await fetchFloHtml(`/events/${eventId}/information`);
		return parseInfoPage(type, tournamentId, eventId, html);
	});
}

async function getBracketIndex(eventId: string): Promise<BracketIndex> {
	const key = `flo:bracket-index:${eventId}`;
	return cached(key, 300, async () => {
		const html = await fetchFloHtml(`/events/${eventId}/brackets`);
		const rsc = rscText(html);
		const divisionContent = (jsonValueAfter(rsc, "divisionContent") ??
			{}) as FloDivisionContent;
		const bracketContent = (jsonValueAfter(rsc, "bracketOptionsContent") ??
			{}) as FloBracketOptionsContent;

		const divisions: Division[] = [];
		for (const group of Object.values(divisionContent.divisions ?? {})) {
			for (const division of group) {
				divisions.push({
					division_index: divisions.length,
					division_id: division.divisionId,
					division_name: division.text ?? "",
				});
			}
		}
		const divisionIds = new Set(
			divisions.map((division) => division.division_id),
		);

		const weights: BracketWeight[] = [];
		for (const [groupId, brackets] of Object.entries(
			bracketContent.bracketOptions ?? {},
		)) {
			for (const bracket of brackets) {
				weights.push({
					weight_index: weights.length,
					weight_id: bracket.bracketId,
					weight_name: bracket.text ?? "",
					bracket_id: bracket.bracketId,
					division_id: divisionIds.has(groupId) ? groupId : null,
				});
			}
		}

		if (weights.length === 0) {
			// Fallback for markup changes: every bracket id/name pair still carries enough data.
			const pairs = [
				...rsc.matchAll(/"bracketId":"([^"]+)","text":"([^"]*)"/g),
			];
			for (const pair of pairs) {
				weights.push({
					weight_index: weights.length,
					weight_id: pair[1],
					weight_name: pair[2],
					bracket_id: pair[1],
					division_id: null,
				});
			}
		}

		return { divisions, weights };
	});
}

export async function getBrackets(eventId: string): Promise<BracketData> {
	const { divisions, weights } = await getBracketIndex(eventId);
	return { divisions, weights, templates: [], bracket_types: [] };
}

export async function getWeightClasses(
	eventId: string,
	teamTournament = false,
): Promise<WeightClass[]> {
	const { weights } = await getBracketIndex(eventId);
	const participants = await getParticipants(eventId);
	const counts = new Map<string, number>();
	for (const participant of participants) {
		if (participant.weight_class) {
			counts.set(
				participant.weight_class,
				(counts.get(participant.weight_class) ?? 0) + 1,
			);
		}
	}

	if (teamTournament && weights.length === 0) {
		return [...counts.entries()].map(([name, count]) => ({
			id: name,
			name,
			max_weight: null,
			wrestler_count: count,
			bracket_type: null,
			seeds_saved: null,
			bracket_built: null,
		}));
	}

	return weights.map((weight) => ({
		id: weight.weight_id,
		name: weight.weight_name,
		max_weight: null,
		wrestler_count: counts.get(weight.weight_name) ?? null,
		bracket_type: null,
		seeds_saved: null,
		bracket_built: null,
	}));
}

export async function getClasses(eventId: string): Promise<TournamentClass[]> {
	const { divisions } = await getBracketIndex(eventId);
	const participants = await getParticipants(eventId);
	const counts = new Map<string, number>();
	for (const participant of participants) {
		if (participant.division) {
			counts.set(
				participant.division,
				(counts.get(participant.division) ?? 0) + 1,
			);
		}
	}
	return divisions.map((division) => ({
		id: division.division_id,
		name: division.division_name,
		wrestler_count: counts.get(division.division_name) ?? null,
		birth_date_range: null,
		style: null,
		pre_registration_fee: null,
		onsite_fee: null,
		registration_limit: null,
		match_length: null,
	}));
}

function splitName(value: string): {
	first: string | null;
	last: string | null;
} {
	const comma = value.indexOf(",");
	if (comma < 0) return { first: null, last: value.trim() || null };
	return {
		first: value.slice(comma + 1).trim() || null,
		last: value.slice(0, comma).trim() || null,
	};
}

/** One row of Flo's participants payload (an `arenaWrestlerId`-keyed entry list). */
interface FloParticipantRecord {
	id?: string;
	personId?: string | null;
	firstName?: string | null;
	lastName?: string | null;
	grade?: string | null;
	division?: string | null;
	subEventName?: string | null;
	weightClass?: string | null;
	bracketName?: string | null;
	teamId?: string | null;
	teamName?: string | null;
	teamAbbreviation?: string | null;
	isUnattached?: boolean;
	currentPlacement?: string | null;
	arenaWrestlerId?: string | null;
	legacyCorePersonId?: string | null;
}

export interface FloParticipantPage {
	participants: Participant[];
	/** Registered entries for the event; `>= participants.length`. */
	total: number | null;
}

export function participantFromRecord(
	record: FloParticipantRecord,
): Participant | null {
	const first = record.firstName?.trim() || null;
	const last = record.lastName?.trim() || null;
	const name = [first, last].filter(Boolean).join(" ").trim();
	if (!name) return null;

	const placement = Number.parseInt(record.currentPlacement ?? "", 10);
	return {
		// Matches the `wrestlerId` query param on Flo's bracket links, so followed
		// wrestlers keep resolving by id.
		id:
			record.arenaWrestlerId ??
			record.legacyCorePersonId ??
			record.personId ??
			record.id ??
			null,
		name,
		first_name: first,
		last_name: last,
		team: record.teamName?.trim() || record.teamAbbreviation?.trim() || null,
		team_id: record.teamAbbreviation?.trim() || record.teamId || null,
		weight_class:
			record.weightClass?.trim() || record.bracketName?.trim() || null,
		weight_class_id: null,
		division: record.division?.trim() || record.subEventName?.trim() || null,
		division_id: null,
		weight: record.weightClass?.trim() || null,
		grade: record.grade?.trim() || null,
		record: null,
		scoring: null,
		qualifying_tournament: null,
		qualifying_place: null,
		placement: Number.isFinite(placement) ? String(placement) : null,
	};
}

function parseParticipantHtml(html: string): Participant[] {
	const $ = cheerio.load(html);
	const participants: Participant[] = [];

	$("table tbody tr").each((_, row) => {
		const cells = $(row).find("td");
		if (cells.length < 3) return;

		const firstCell = cells.eq(0);
		const nameText =
			firstCell.find("button.W95MiG_athleteName").first().text().trim() ||
			firstCell.find("button").first().text().trim();
		if (!nameText) return;

		const meta = firstCell.find('[data-cy="participant-meta"]');
		const metaSpans = meta.find("span").toArray();
		const teamAbbr = meta
			.find('[data-cy="participants-team-abbreviation"]')
			.first()
			.text()
			.trim();
		const weightLink = meta.find("a.W95MiG_weightLink").first();
		const weight = weightLink.text().trim();
		const wrestlerId =
			new URLSearchParams(weightLink.attr("href")?.split("?")[1] ?? "").get(
				"wrestlerId",
			) ?? null;
		const division =
			metaSpans
				.map((span) => $(span).text().trim())
				.filter((text) => text && text !== teamAbbr && text !== weight)
				.at(-1) ?? null;
		const team = $(row)
			.find('[data-cy="participants-team"]')
			.first()
			.text()
			.trim();
		const actualWeight = cells.eq(1).text().trim();
		const grade = cells.eq(2).text().trim();
		const { first, last } = splitName(nameText);

		participants.push({
			id: wrestlerId,
			name: [first, last].filter(Boolean).join(" "),
			first_name: first,
			last_name: last,
			team: team || teamAbbr || null,
			team_id: teamAbbr || null,
			weight_class: weight || null,
			weight_class_id: null,
			division,
			division_id: null,
			weight: actualWeight || null,
			grade: grade || null,
			record: null,
			scoring: null,
			qualifying_tournament: null,
			qualifying_place: null,
			placement: null,
		});
	});

	return participants;
}

/**
 * One page of Flo's entry list.
 *
 * Flo renders at most 100 rows and offers no offset parameter, but it *does*
 * filter server-side: `?search=` returns every match for a term. Large events
 * (a 115-entry invitational, for example) therefore need a search to see the
 * tail of the list.
 */
export async function getParticipantPage(
	eventId: string,
	search?: string,
): Promise<FloParticipantPage> {
	const term = search?.trim() ?? "";
	const key = `flo:participants:${eventId}:${term.toLowerCase()}`;

	return cached(key, 300, async () => {
		const suffix = term ? `?search=${encodeURIComponent(term)}` : "";
		const rsc = await fetchFloRsc(`/events/${eventId}/participants${suffix}`);

		const records = jsonArrayAfter(rsc, "participants");
		if (Array.isArray(records)) {
			const participants = records
				.map((record) => participantFromRecord(record as FloParticipantRecord))
				.filter((entry): entry is Participant => entry !== null);
			const totalMatch = /"total":(\d+)/.exec(
				rsc.slice(rsc.indexOf('"participants":')),
			);
			const total = totalMatch ? Number.parseInt(totalMatch[1], 10) : null;
			return {
				participants,
				total: Number.isFinite(total) ? total : null,
			};
		}

		// Markup fallback if the flight payload changes shape.
		const html = await fetchFloHtml(`/events/${eventId}/participants${suffix}`);
		return { participants: parseParticipantHtml(html), total: null };
	});
}

export async function getParticipants(eventId: string): Promise<Participant[]> {
	return (await getParticipantPage(eventId)).participants;
}

export async function searchParticipants(
	eventId: string,
	term: string,
): Promise<Participant[]> {
	const trimmed = term.trim();
	if (!trimmed) return getParticipants(eventId);
	return (await getParticipantPage(eventId, trimmed)).participants;
}

export async function getTeams(eventId: string): Promise<TournamentTeam[]> {
	const key = `flo:teams:${eventId}`;
	return cached(key, 300, async () => {
		const participants = await getParticipants(eventId);
		const teams = new Map<string, TournamentTeam>();
		for (const participant of participants) {
			if (!participant.team) continue;
			const existing = teams.get(participant.team);
			if (existing) {
				existing.wrestler_count = (existing.wrestler_count ?? 0) + 1;
				continue;
			}
			teams.set(participant.team, {
				id: participant.team,
				name: participant.team,
				abbreviation:
					participant.team_id === null ? null : String(participant.team_id),
				season_team: null,
				wrestler_count: 1,
				points: null,
			});
		}
		return [...teams.values()].sort((a, b) => a.name.localeCompare(b.name));
	});
}

export async function getTeamScores(_eventId: string): Promise<TeamScore[]> {
	return [];
}

const WIN_CODES: Record<string, string> = {
	DEC: "decision",
	MD: "major_decision",
	TF: "tech_fall",
	F: "fall",
	FALL: "fall",
	FF: "forfeit",
	FOR: "forfeit",
	MFF: "medical_forfeit",
	MFOR: "medical_forfeit",
	"M FOR": "medical_forfeit",
	INJ: "injury_default",
	IJ: "injury_default",
	DEF: "injury_default",
	DQ: "disqualification",
	BYE: "bye",
	NC: "no_contest",
	DFF: "double_forfeit",
};

function winType(code: string | null | undefined): string | null {
	if (!code) return null;
	const upper = code.toUpperCase().replace(/\./g, "").trim();
	return WIN_CODES[upper] ?? null;
}

function timeFrom(...texts: (string | null | undefined)[]): string | null {
	for (const text of texts) {
		const match = /\b(\d+:\d\d)\b/.exec(text ?? "");
		if (match) return match[1];
	}
	return null;
}

function bracketSide(raw: CompactSide | null | undefined): BracketSide | null {
	if (!raw || (!raw.name && !raw.displayName)) return null;
	return {
		id: raw.id ?? null,
		name: raw.name ?? raw.displayName ?? "",
		team: raw.team ?? null,
		team_abbreviation: raw.displayTeamName ?? null,
		seed: raw.seed ?? null,
		score: raw.score ?? null,
		winner: Boolean(raw.winner),
	};
}

function compactBout(raw: CompactBout): BracketBout {
	return {
		id: raw.id ?? "",
		bout_number:
			raw.matchNumber === undefined || raw.matchNumber === null
				? null
				: String(raw.matchNumber),
		round: raw.roundName ?? null,
		mat: raw.matName ?? null,
		state: raw.state ?? null,
		result: raw.resultLabel ?? null,
		win_type: winType(raw.winType),
		time: timeFrom(raw.resultLabel),
		top: bracketSide(raw.top),
		bottom: bracketSide(raw.bottom),
		winner_to: raw.winnerTo ?? null,
		loser_to: raw.loserTo ?? null,
		x: raw.x ?? null,
		y: raw.y ?? null,
	};
}

function boutSortKey(bout: BracketBout): [number, string] {
	const number = bout.bout_number ?? "";
	return [/^\d+$/.test(number) ? Number(number) : 10 ** 9, number];
}

async function getCompactBracket(
	eventId: string,
	bracketId: string,
): Promise<CompactBracket> {
	const key = `flo:bracket-compact:${eventId}:${bracketId}`;
	return cached(key, 60, () =>
		fetchFloJson<CompactBracket>(
			`event-hub/${eventId}/brackets-compact/${bracketId}`,
		),
	);
}

function bracketSheetFrom(
	bracketId: string,
	compact: CompactBracket,
): BracketSheet {
	const bouts = (compact.bouts ?? []).map(compactBout).sort((a, b) => {
		const [aNumber, aText] = boutSortKey(a);
		const [bNumber, bText] = boutSortKey(b);
		return aNumber - bNumber || aText.localeCompare(bText);
	});

	let placements: Placement[] = (compact.placements ?? [])
		.filter((placement) => placement.place)
		.map((placement) => ({
			place: placement.place as number,
			name: placement.name ?? "",
			team: placement.teamName ?? null,
			id: placement.participantId ?? null,
		}));
	if (
		placements.length > 1 &&
		new Set(placements.map((placement) => placement.place)).size === 1
	) {
		placements = [];
	}

	const wrestlerIds = new Set<string>();
	for (const bout of bouts) {
		if (bout.top?.id) wrestlerIds.add(bout.top.id);
		if (bout.bottom?.id) wrestlerIds.add(bout.bottom.id);
	}

	return {
		id: bracketId,
		name: compact.bracketName ?? "",
		participant_type: compact.participantType ?? null,
		wrestler_count: wrestlerIds.size || null,
		bouts,
		placements,
	};
}

export async function getBracketSheet(
	eventId: string,
	bracketId: string,
): Promise<BracketSheet> {
	const compact = await getCompactBracket(eventId, bracketId);
	return bracketSheetFrom(bracketId, compact);
}

function competitor(side: BracketSide | null): Competitor | null {
	if (!side) return null;
	return {
		name: side.name,
		team: side.team,
		record: null,
		id: side.id,
		team_id: null,
		team_abbreviation: side.team_abbreviation,
		seed: side.seed,
	};
}

function matchFromBout(
	bout: BracketBout,
	weightClass: string,
	duals = false,
): MatchResult | null {
	const sides = [bout.top, bout.bottom].filter((side): side is BracketSide =>
		Boolean(side),
	);
	const winner = sides.find((side) => side.winner);
	if (!winner) return null;
	const loser = sides.find((side) => side !== winner) ?? null;
	const type = loser ? (duals ? "dual" : bout.win_type) : "bye";
	const scored =
		Boolean(loser) &&
		![
			"forfeit",
			"medical_forfeit",
			"injury_default",
			"disqualification",
			"double_forfeit",
			"bye",
		].includes(type ?? "");

	let result = bout.result ?? (loser ? null : "Bye");
	if (duals && scored && loser && winner.score !== null) {
		result = `${winner.score}-${loser.score}`;
	} else if (
		scored &&
		type !== "fall" &&
		result &&
		!/\d+-\d+/.test(result) &&
		winner.score !== null
	) {
		result = `${result} ${winner.score}-${loser ? loser.score : null}`;
	}

	const who = (side: BracketSide) =>
		side.team ? `${side.name} (${side.team})` : side.name;
	const text = loser
		? `${who(winner)} ${duals ? "defeated" : "over"} ${who(loser)} (${result})`
		: `${who(winner)} received a bye`;

	return {
		round: bout.round,
		weight_class: weightClass,
		winner: competitor(winner),
		loser: competitor(loser),
		win_type: type,
		result,
		winner_score: scored ? winner.score : null,
		loser_score: scored && loser ? loser.score : null,
		time: bout.time ?? timeFrom(result),
		text,
		id: bout.id || null,
		bout_number: bout.bout_number,
	};
}

interface FloResultCard {
	id?: string;
	weightClass?: string | null;
	outcome?: string | null;
	competitor1?: {
		name?: string | null;
		teamName?: string | null;
		winnerText?: string | null;
		rank?: number | null;
	} | null;
	competitor2?: {
		name?: string | null;
		teamName?: string | null;
		winnerText?: string | null;
		rank?: number | null;
	} | null;
}

function collectResultCards(
	node: unknown,
	out: FloResultCard[] = [],
): FloResultCard[] {
	if (!node || typeof node !== "object") return out;
	if (Array.isArray(node)) {
		for (const item of node) collectResultCards(item, out);
		return out;
	}
	const record = node as Record<string, unknown> & FloResultCard;
	if (record.type === "card:wrestling-result") out.push(record);
	for (const value of Object.values(record)) collectResultCards(value, out);
	return out;
}

function cardCompetitor(side: FloResultCard["competitor1"]): Competitor | null {
	const name = side?.name?.trim();
	if (!name) return null;
	return {
		name,
		team: side?.teamName?.trim() || null,
		record: null,
		id: null,
		team_id: null,
		team_abbreviation: null,
		seed: typeof side?.rank === "number" ? side.rank : null,
	};
}

export function matchFromCard(card: FloResultCard): MatchResult | null {
	const first = cardCompetitor(card.competitor1);
	const second = cardCompetitor(card.competitor2);
	if (!first && !second) return null;

	const secondWon = card.competitor2?.winnerText === "W";
	const winner = secondWon ? second : first;
	const loser = secondWon ? first : second;
	if (!winner) return null;

	const outcome = (card.outcome ?? "").trim();
	const code = outcome.split(/\s+/)[0]?.toUpperCase() ?? "";
	const score = /(\d+)\s*-\s*(\d+)/.exec(outcome);
	const time = /(\d+:\d{2})/.exec(outcome)?.[1] ?? null;

	const who = (side: Competitor) =>
		side.team ? `${side.name} (${side.team})` : side.name;
	const text = loser
		? `${who(winner)} over ${who(loser)}${outcome ? ` (${outcome})` : ""}`
		: `${who(winner)} won`;

	return {
		round: null,
		weight_class: card.weightClass?.trim() || null,
		winner,
		loser,
		win_type: WIN_CODES[code] ?? null,
		result: outcome || null,
		winner_score: score ? Number.parseInt(score[1], 10) : null,
		loser_score: score ? Number.parseInt(score[2], 10) : null,
		time,
		text,
		id: card.id?.replace(/^event-wrestling-result-/, "") ?? null,
		bout_number: null,
	};
}

/**
 * Dual meets have no brackets, so `getResults` finds nothing. Flo still renders
 * a handful of `card:wrestling-result` entries for them, which is better than an
 * empty tab. Tournaments keep the bracket reader because it is complete.
 */
async function getResultsFromCards(eventId: string): Promise<WeightResults[]> {
	const key = `flo:results-cards:${eventId}`;
	return cached(key, 120, async () => {
		const payload = await fetchFloExperiences<unknown>(
			`event-hub/${eventId}/results`,
			{
				version: "1.33.2",
				tz: "UTC",
				isEventHubLayoutEnabled: "true",
				isEventHubBracketsEnabled: "false",
				site_id: 2,
			},
		);

		const byWeight = new Map<string, WeightResults>();
		for (const card of collectResultCards(payload)) {
			const match = matchFromCard(card);
			if (!match) continue;
			const label = match.weight_class ?? "Dual";
			const bucket = byWeight.get(label) ?? {
				weight_class: label,
				placements: [],
				matches: [],
			};
			bucket.matches.push(match);
			byWeight.set(label, bucket);
		}

		return [...byWeight.values()].sort((a, b) => {
			const aWeight = Number.parseFloat(a.weight_class.replace(/[^\d.]/g, ""));
			const bWeight = Number.parseFloat(b.weight_class.replace(/[^\d.]/g, ""));
			if (Number.isFinite(aWeight) && Number.isFinite(bWeight)) {
				return aWeight - bWeight;
			}
			return a.weight_class.localeCompare(b.weight_class);
		});
	});
}

export async function getResults(eventId: string): Promise<WeightResults[]> {
	const key = `flo:results:${eventId}`;
	const results = await cached(key, 120, async () => {
		const { divisions, weights } = await getBracketIndex(eventId);
		const divisionNames = new Map(
			divisions.map((division) => [
				String(division.division_id),
				division.division_name,
			]),
		);
		const brackets = await Promise.all(
			weights.map((weight) =>
				getCompactBracket(eventId, String(weight.weight_id)).catch(
					(error: unknown) => {
						// Flo keeps stale bracket ids around. One missing weight must not
						// blank out every other weight's results.
						if (error instanceof UpstreamError && error.status === 404) {
							return null;
						}
						throw error;
					},
				),
			),
		);

		return weights.map((weight, index) => {
			const compact = brackets[index];
			const division = divisionNames.get(String(weight.division_id ?? ""));
			const label = division
				? `${division} - ${weight.weight_name}`
				: weight.weight_name;
			if (!compact) {
				return { weight_class: label, placements: [], matches: [] };
			}
			const duals = compact.participantType === "team";
			const matches = (compact.bouts ?? [])
				.map((bout) => matchFromBout(compactBout(bout), label, duals))
				.filter((match): match is MatchResult => Boolean(match));

			const placements: Placement[] = (compact.placements ?? [])
				.filter((placement) => placement.place)
				.map((placement) => ({
					place: placement.place as number,
					name: placement.name ?? "",
					team: placement.teamName ?? null,
					id: placement.participantId ?? null,
				}));

			return { weight_class: label, placements, matches };
		});
	});

	const hasMatches = results.some((weight) => weight.matches.length > 0);
	if (hasMatches) return results;

	// Duals and meets have no brackets; fall back to Flo's result cards.
	const cards = await getResultsFromCards(eventId).catch(() => []);
	return cards.length > 0 ? cards : results;
}

export async function getRoundOptions(eventId: string): Promise<RoundOptions> {
	const key = `flo:rounds:${eventId}`;
	return cached(key, 300, async () => {
		const { divisions, weights } = await getBracketIndex(eventId);
		const rounds = new Set<string>();
		const brackets = await Promise.all(
			weights.map((weight) =>
				getCompactBracket(eventId, String(weight.weight_id)),
			),
		);
		for (const compact of brackets) {
			for (const bout of compact.bouts ?? []) {
				if (bout.roundName) rounds.add(bout.roundName);
			}
		}
		const divisionNames = new Map(
			divisions.map((division) => [
				String(division.division_id),
				division.division_name,
			]),
		);
		return {
			rounds: [...rounds].map((name) => ({ id: name, name, group: null })),
			weight_classes: weights.map((weight) => ({
				id: weight.weight_id,
				name: weight.weight_name,
				group: divisionNames.get(String(weight.division_id ?? "")) ?? null,
			})),
		};
	});
}

export async function getRoundResults(
	eventId: string,
	roundId?: string | null,
	weightClassId?: string | null,
): Promise<MatchResult[]> {
	if (!roundId && !weightClassId) {
		throw new UpstreamError("Pass round and/or weight", 400);
	}
	const { divisions, weights } = await getBracketIndex(eventId);
	const selected = weightClassId
		? weights.filter((weight) => String(weight.weight_id) === weightClassId)
		: weights;
	const divisionNames = new Map(
		divisions.map((division) => [
			String(division.division_id),
			division.division_name,
		]),
	);

	const output: MatchResult[] = [];
	for (const weight of selected) {
		const compact = await getCompactBracket(eventId, String(weight.weight_id));
		const division = divisionNames.get(String(weight.division_id ?? ""));
		const label = division
			? `${division} - ${weight.weight_name}`
			: weight.weight_name;
		for (const bout of compact.bouts ?? []) {
			if (roundId && bout.roundName !== roundId) continue;
			const match = matchFromBout(
				compactBout(bout),
				label,
				compact.participantType === "team",
			);
			if (match) output.push(match);
		}
	}
	return output;
}

interface FloAreaParticipant {
	id?: string;
	firstName?: string;
	lastName?: string;
	ofpId?: string;
	team?: { id?: string; name?: string; abbreviation?: string };
	eventTeam?: { id?: string; name?: string; abbreviation?: string };
}

interface FloAreaBout {
	ofpId?: string;
	order?: number;
	activityStatus?: string;
	detail?: {
		detailType?: string;
		roundName?: string;
		weightClassName?: string;
		boutNumber?: string;
		topEventParticipant?: FloAreaParticipant | null;
		bottomEventParticipant?: FloAreaParticipant | null;
	};
}

interface FloArea {
	areaId?: string;
	matName?: string;
	bouts?: FloAreaBout[];
}

function wrestlerFromParticipant(
	participant: FloAreaParticipant | null | undefined,
): Wrestler {
	if (!participant) {
		return {
			id: "",
			first_name: "TBD",
			last_name: "",
			name: "TBD",
			team: { id: "", name: "", shortName: "" },
			record: null,
			year: null,
		};
	}
	const first = participant.firstName ?? "";
	const last = participant.lastName ?? "";
	const team = participant.eventTeam ?? participant.team ?? {};
	return {
		id: participant.ofpId ?? participant.id ?? "",
		first_name: first,
		last_name: last,
		name: `${first} ${last}`.trim(),
		team: {
			id: team.id ?? "",
			name: team.name ?? "",
			shortName: team.abbreviation ?? "",
		},
		record: null,
		year: null,
	};
}

const MAT_STATUS: Record<string, MatchStatus> = {
	live: "in_progress",
	"on-deck": "on_deck",
	assigned: "in_hole",
	queued: "in_hole",
};

export async function getMatAssignments(
	eventId: string,
): Promise<MatAssignment[]> {
	const key = `flo:matches:${eventId}`;
	return cached(key, 5, async () => {
		const reply = await fetchFloJson<{ mats?: FloArea[] }>(
			`event-hub/${eventId}/mat-center/areas`,
		);
		const matches: MatAssignment[] = [];
		for (const mat of reply.mats ?? []) {
			const matNumber = /\d+/.exec(mat.matName ?? "");
			for (const bout of mat.bouts ?? []) {
				const status = MAT_STATUS[bout.activityStatus ?? ""];
				const detail = bout.detail ?? {};
				if (!status || detail.detailType !== "wrestling-bout") continue;
				const boutNumber = String(detail.boutNumber ?? "");
				matches.push({
					mat: matNumber ? Number(matNumber[0]) : 0,
					bout: /^\d+$/.test(boutNumber) ? Number(boutNumber) : 0,
					status,
					weight_class: detail.weightClassName ?? "",
					round: detail.roundName ?? "",
					wrestler1: wrestlerFromParticipant(detail.topEventParticipant),
					wrestler2: wrestlerFromParticipant(detail.bottomEventParticipant),
				});
			}
		}
		return matches.sort((a, b) => a.mat - b.mat || a.bout - b.bout);
	});
}
