import type { Cheerio, CheerioAPI } from "cheerio";
import * as cheerio from "cheerio";
import type { Element } from "domhandler";
import { cached } from "./cache";
import { UpstreamError } from "./errors";
import { CLASS_TYPES, EVENT_TYPES } from "./event-types";
import {
	boolOrNull,
	collapseWhitespace,
	floatOrNull,
	intOrNull,
	splitName,
} from "./text";
import type {
	Competitor,
	EventTypeAlias,
	MatchResult,
	Option,
	Participant,
	Placement,
	RoundOptions,
	TournamentClass,
	TournamentTeam,
	WeightClass,
	WeightResults,
} from "./types";
import { fetchTrackWrestling } from "./upstream";

const MAX_PAGES = 100;
const NOT_RELEASED =
	"This information is not being released to the public yet.";

const LINK_IDS: Record<string, string> = {
	editParticipant: "wrestler_id",
	viewTeamMembers: "team_id",
	viewWeightClass: "weight_class_id",
	viewClass: "division_id",
	viewClassWeights: "class_id",
	openTeamPointsDetail: "team_id",
};

const HEADER_ALIASES: Record<string, string> = {
	abbr: "abbreviation",
	count: "wrestler_count",
	wrestlers: "wrestler_count",
	max_wt: "max_weight",
	group: "division",
	seed_saved: "seeds_saved",
	dob_range: "birth_date_range",
	pre_reg_entry_fee: "pre_registration_fee",
	onsite_entry_fee: "onsite_fee",
	reg_limit: "registration_limit",
	class_name: "name",
	wrestler_name: "name",
};

function headerKey(header: string): string {
	const key = header
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "");
	return HEADER_ALIASES[key] ?? key;
}

function readTable(html: string): Record<string, string>[] {
	const cleaned = html.replace(/<\/div>\s*(?=<\/td>)/g, "");
	const $ = cheerio.load(cleaned);
	const table = $("table.tw-table").first();
	if (!table.length) return [];

	const rows = table.find("tr").toArray();
	if (rows.length === 0) return [];

	const headers = $(rows[0])
		.find("th, td")
		.toArray()
		.map((cell) => headerKey(collapseWhitespace($(cell).text())));

	const records: Record<string, string>[] = [];
	for (const row of rows.slice(1)) {
		const cells = $(row).find("td").toArray();
		if (cells.length !== headers.length) continue;

		const record: Record<string, string> = {};
		cells.forEach((cell, index) => {
			const header = headers[index];
			if (header) record[header] = collapseWhitespace($(cell).text());

			const candidates = [cell, ...$(cell).find("*").toArray()];
			for (const candidate of candidates) {
				const node = $(candidate);
				for (const attr of ["href", "onclick"]) {
					const value = node.attr(attr) ?? "";
					const match = /(\w+)\((\d+)/.exec(value);
					if (match && LINK_IDS[match[1]]) {
						record[LINK_IDS[match[1]]] ??= match[2];
					}
				}
			}
			const teamAbbr = $(cell).attr("data-team-abbr");
			if (teamAbbr) record.team_abbreviation ??= teamAbbr;
		});
		records.push(record);
	}

	return records;
}

function hasNextPage(html: string): boolean {
	return /javascript:next\w*\(\)/.test(html);
}

async function fetchDetailsPage(
	type: EventTypeAlias,
	tournamentId: number,
	page: string,
	params: Record<string, string | number | undefined> = {},
): Promise<string> {
	const definition = EVENT_TYPES[type];
	const html = await fetchTrackWrestling(
		`${definition.path}/${page}`,
		{ tournamentId, ...params },
		{ type, tournamentId },
	);
	if (html.includes(NOT_RELEASED)) {
		throw new UpstreamError(NOT_RELEASED, 404);
	}
	return html;
}

async function allPages(
	type: EventTypeAlias,
	tournamentId: number,
	page: string,
	indexParam: string,
	extra: Record<string, string | number | undefined> = {},
): Promise<Record<string, string>[]> {
	const records: Record<string, string>[] = [];
	const seen = new Set<string>();

	for (let index = 0; index < MAX_PAGES; index += 1) {
		const html = await fetchDetailsPage(type, tournamentId, page, {
			[indexParam]: index,
			...extra,
		});
		const rows = readTable(html);
		let added = 0;
		for (const row of rows) {
			const key = JSON.stringify(row);
			if (seen.has(key)) continue;
			seen.add(key);
			records.push(row);
			added += 1;
		}
		if (!hasNextPage(html) || added === 0) break;
	}

	return records;
}

function parseTeams(records: Record<string, string>[]): TournamentTeam[] {
	return records.map((record) => ({
		id: intOrNull(record.team_id),
		name: record.team ?? "",
		abbreviation: record.abbreviation || null,
		season_team:
			record.season_team?.replace(/\s*\(\s*GET\s*\)\s*$/, "").trim() || null,
		wrestler_count: intOrNull(record.wrestler_count),
		points: floatOrNull(record.points),
	}));
}

function parseParticipants(records: Record<string, string>[]): Participant[] {
	return records.map((record) => {
		const { first, last } = splitName(record.name ?? "");
		return {
			id: intOrNull(record.wrestler_id),
			name: first ? `${first} ${last}`.trim() : (last ?? ""),
			first_name: first,
			last_name: last,
			team: record.team || null,
			team_id: intOrNull(record.team_id),
			weight_class: record.weight_class || null,
			weight_class_id: intOrNull(record.weight_class_id),
			division: record.division || null,
			division_id: intOrNull(record.division_id),
			weight: record.weight || null,
			grade: record.grade || null,
			record: record.record || null,
			scoring: boolOrNull(record.scoring),
			qualifying_tournament: record.qualifying_tournament || null,
			qualifying_place: record.qualifying_place || null,
			placement: null,
		};
	});
}

function uniqueById<T extends { id: string | number | null }>(items: T[]): T[] {
	const seen = new Set<string>();
	return items.filter((item) => {
		const key = String(item.id ?? JSON.stringify(item));
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

export async function getTeams(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<TournamentTeam[]> {
	const key = `tw:teams:${type}:${tournamentId}`;
	return cached(key, 300, async () => {
		const records = await allPages(
			type,
			tournamentId,
			"TournamentTeams.jsp",
			"displayIndex",
		);
		return uniqueById(parseTeams(records));
	});
}

export async function getParticipants(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<Participant[]> {
	const key = `tw:participants:${type}:${tournamentId}`;
	return cached(key, 300, async () => {
		const records = await allPages(
			type,
			tournamentId,
			"TournamentParticipants.jsp",
			"participantIndex",
		);
		return uniqueById(parseParticipants(records));
	});
}

function parseWeightClasses(records: Record<string, string>[]): WeightClass[] {
	return records.map((record) => ({
		id: intOrNull(record.weight_class_id),
		name: record.weight ?? "",
		max_weight: record.max_weight || null,
		wrestler_count: intOrNull(record.wrestler_count),
		bracket_type: record.bracket_type || null,
		seeds_saved: boolOrNull(record.seeds_saved),
		bracket_built: boolOrNull(record.bracket_built),
	}));
}

function parseClasses(records: Record<string, string>[]): TournamentClass[] {
	return records.map((record) => ({
		id: intOrNull(record.class_id),
		name: record.name ?? "",
		wrestler_count: intOrNull(record.wrestler_count),
		birth_date_range: record.birth_date_range || null,
		style: record.style || null,
		pre_registration_fee: record.pre_registration_fee || null,
		onsite_fee: record.onsite_fee || null,
		registration_limit: record.registration_limit || null,
		match_length: record.match_length || null,
	}));
}

export async function getWeightClasses(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<WeightClass[]> {
	if (CLASS_TYPES.includes(type)) {
		throw new UpstreamError(
			`${type[0].toUpperCase()}${type.slice(1)} tournaments list classes, not weight classes; see /classes`,
			404,
		);
	}
	const key = `tw:weights:${type}:${tournamentId}`;
	return cached(key, 300, async () => {
		const html = await fetchDetailsPage(
			type,
			tournamentId,
			"TournamentWeightClasses.jsp",
		);
		return parseWeightClasses(readTable(html));
	});
}

export async function getClasses(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<TournamentClass[]> {
	if (!CLASS_TYPES.includes(type)) {
		throw new UpstreamError(
			"Only open and freestyle tournaments have classes; see /weights",
			404,
		);
	}
	const key = `tw:classes:${type}:${tournamentId}`;
	return cached(key, 300, async () => {
		const html = await fetchDetailsPage(
			type,
			tournamentId,
			"TournamentClasses.jsp",
		);
		return parseClasses(readTable(html));
	});
}

const WIN_TYPES = (
	[
		["M. For", "medical_forfeit"],
		["FF", "forfeit"],
		["For", "forfeit"],
		["Inj", "injury_default"],
		["DQ", "disqualification"],
		["Dec", "decision"],
		["MD", "major_decision"],
		["TF", "tech_fall"],
		["Fall", "fall"],
		["SV", "sudden_victory"],
		["TB", "tie_breaker"],
		["UTB", "tie_breaker"],
		["OT", "overtime"],
		["2-OT", "overtime"],
		["Bye", "bye"],
	] as [string, string][]
).sort((a, b) => b[0].length - a[0].length);

const HOW: Record<string, string> = {
	decision: "decision",
	"major decision": "major_decision",
	"tech fall": "tech_fall",
	fall: "fall",
	forfeit: "forfeit",
	"medical forfeit": "medical_forfeit",
	"injury default": "injury_default",
	disqualification: "disqualification",
	"sudden victory": "sudden_victory",
	"tie breaker": "tie_breaker",
	overtime: "overtime",
	"double overtime": "overtime",
};

function winType(result: string | null): string | null {
	if (!result) return null;
	for (const [prefix, value] of WIN_TYPES) {
		if (result.startsWith(prefix)) return value;
	}
	return null;
}

const competitorPattern = (name: string) =>
	`(?<${name}>.+?) \\((?<${name}_team>[^()]*)\\)(?: (?<${name}_record>\\d+-\\d+))?(?:, \\.)?`;

const BOUT = new RegExp(
	`^${competitorPattern("winner")} (?:won (?:by|in) (?<how>[a-z \\-\\d]+?) over|over) ${competitorPattern("loser")}(?: (?<bare_result>(?:Dec|MD|TF|Fall|FF|For|M\\. For|Inj|DQ|SV|TB|UTB|OT|2-OT|NC)\\b.*))?$`,
);
const BYE = new RegExp(`^${competitorPattern("winner")} received a bye`);
const DUAL = /^(?<winner>.+) defeated (?<loser>.+) (?<ws>\d+)-(?<ls>\d+)\.?$/;

function trailingParens(text: string): {
	body: string;
	result: string | null;
} {
	const trimmed = text.trimEnd();
	if (!trimmed.endsWith(")")) return { body: trimmed, result: null };
	let depth = 0;
	for (let index = trimmed.length - 1; index >= 0; index -= 1) {
		if (trimmed[index] === ")") depth += 1;
		else if (trimmed[index] === "(") {
			depth -= 1;
			if (depth === 0) {
				return {
					body: trimmed.slice(0, index).trimEnd(),
					result: trimmed.slice(index + 1, -1).trim(),
				};
			}
		}
	}
	return { body: trimmed, result: null };
}

function competitorFrom(match: RegExpExecArray, prefix: string): Competitor {
	const groups = match.groups ?? {};
	return {
		name: (groups[prefix] ?? "").trim(),
		team: (groups[`${prefix}_team`] ?? "").trim() || null,
		record: groups[`${prefix}_record`] ?? null,
		id: null,
		team_id: null,
		team_abbreviation: null,
		seed: null,
	};
}

export function parseMatchLine(
	text: string,
	roundName: string | null = null,
	weightClass: string | null = null,
): MatchResult {
	const normalized = collapseWhitespace(text);
	let body = normalized;
	let round = roundName;

	const prefix = /^([^()]+?) - (?=.*\()/.exec(body);
	if (prefix && !/\d+-\d+$/.test(prefix[1])) {
		round = round ?? prefix[1].trim();
		body = body.slice(prefix[0].length);
	}

	const dual = DUAL.exec(body);
	if (dual?.groups) {
		return {
			round,
			weight_class: weightClass,
			winner: {
				name: dual.groups.winner.trim(),
				team: null,
				record: null,
				id: null,
				team_id: null,
				team_abbreviation: null,
				seed: null,
			},
			loser: {
				name: dual.groups.loser.trim(),
				team: null,
				record: null,
				id: null,
				team_id: null,
				team_abbreviation: null,
				seed: null,
			},
			win_type: "dual",
			result: `${dual.groups.ws}-${dual.groups.ls}`,
			winner_score: Number(dual.groups.ws),
			loser_score: Number(dual.groups.ls),
			time: null,
			text: normalized,
			id: null,
			bout_number: null,
		};
	}

	const bye = BYE.exec(body);
	if (bye) {
		return {
			round,
			weight_class: weightClass,
			winner: competitorFrom(bye, "winner"),
			loser: null,
			win_type: "bye",
			result: "Bye",
			winner_score: null,
			loser_score: null,
			time: null,
			text: normalized,
			id: null,
			bout_number: null,
		};
	}

	const peeled = trailingParens(body);
	let result = peeled.result;
	let match = BOUT.exec(peeled.body);
	if (!match) {
		match = BOUT.exec(body);
		result = null;
	}
	if (match?.groups?.bare_result) result = match.groups.bare_result.trim();

	if (!match?.groups) {
		return {
			round,
			weight_class: weightClass,
			winner: null,
			loser: null,
			win_type: null,
			result,
			winner_score: null,
			loser_score: null,
			time: null,
			text: normalized,
			id: null,
			bout_number: null,
		};
	}

	const scores = [...(result ?? "").matchAll(/(\d+)-(\d+)/g)];
	const lastScore = scores.at(-1);
	const time = /\b(\d+:\d\d)\b/.exec(result ?? "")?.[1] ?? null;
	const type =
		winType(result) ??
		HOW[(match.groups.how ?? "").split(" - ")[0].trim()] ??
		null;

	return {
		round,
		weight_class: weightClass,
		winner: competitorFrom(match, "winner"),
		loser: competitorFrom(match, "loser"),
		win_type: type,
		result,
		winner_score: lastScore && type !== "forfeit" ? Number(lastScore[1]) : null,
		loser_score: lastScore && type !== "forfeit" ? Number(lastScore[2]) : null,
		time,
		text: normalized,
		id: null,
		bout_number: null,
	};
}

function parsePlacement(text: string): Placement | null {
	const match = /^\s*(\d+)\w{2} Place - (.+?)\s*$/.exec(text);
	if (!match) return null;
	const [name, team] = match[2].split(" of ");
	return {
		place: Number(match[1]),
		name: name.trim(),
		team: team?.trim() || null,
		id: null,
	};
}

function listItems($: CheerioAPI, section: Cheerio<Element>): string[] {
	const items: string[] = [];
	section.find("li").each((_, element) => {
		const own = $(element)
			.contents()
			.toArray()
			.filter((node) => node.type === "text")
			.map((node) => ("data" in node ? node.data : ""))
			.join("");
		const value = collapseWhitespace(own);
		if (
			value &&
			!/(^|- )\(\) received a bye|has not been wrestled yet/.test(value)
		) {
			items.push(value);
		}
	});
	return items;
}

function parseResults(html: string): WeightResults[] {
	const $ = cheerio.load(html);
	const results: WeightResults[] = [];

	$("section.tw-list").each((_, block) => {
		const blockNode = $(block);
		const weight = blockNode.find("h1").first().text().trim();
		const entry: WeightResults = {
			weight_class: weight,
			placements: [],
			matches: [],
		};

		blockNode.find("section").each((__, section) => {
			const sectionNode = $(section);
			const title = sectionNode.find("h2").first().text().trim();
			for (const item of listItems($, sectionNode)) {
				if (title === "Guaranteed Places") {
					const placement = parsePlacement(item);
					if (placement) entry.placements.push(placement);
				} else {
					entry.matches.push(parseMatchLine(item, title, weight));
				}
			}
		});

		results.push(entry);
	});

	return results;
}

export async function getResults(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<WeightResults[]> {
	const key = `tw:results:${type}:${tournamentId}`;
	return cached(key, 60, async () => {
		const html = await fetchDetailsPage(
			type,
			tournamentId,
			"TournamentResults.jsp",
		);
		return parseResults(html);
	});
}

function parseSelect($: CheerioAPI, name: string): Option[] {
	const select = $(`select[name="${name}"]`).first();
	if (!select.length) return [];
	const options: Option[] = [];
	select.find("option").each((_, element) => {
		const value = ($(element).attr("value") ?? "").trim();
		if (!value) return;
		const group = $(element).closest("optgroup").attr("label") ?? null;
		options.push({
			id: /^\d+$/.test(value) ? Number(value) : value,
			name: collapseWhitespace($(element).text()),
			group,
		});
	});
	return options;
}

export async function getRoundOptions(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<RoundOptions> {
	const key = `tw:rounds:${type}:${tournamentId}`;
	return cached(key, 300, async () => {
		const html = await fetchDetailsPage(type, tournamentId, "RoundResults.jsp");
		const $ = cheerio.load(html);
		return {
			rounds: parseSelect($, "roundIdBox"),
			weight_classes: parseSelect($, "groupIdBox"),
		};
	});
}

function parseRoundResults(html: string): MatchResult[] {
	const $ = cheerio.load(html);
	const matches: MatchResult[] = [];

	$("section.tw-list").each((_, block) => {
		const blockNode = $(block);
		const first = blockNode.find("h1").first().text().trim() || null;
		const groups: [string | null, Cheerio<Element>][] = [];

		blockNode.find("h2").each((__, heading) => {
			const list = $(heading).nextAll("ul").first();
			if (list.length) {
				groups.push([collapseWhitespace($(heading).text()), list]);
			}
		});
		if (groups.length === 0) groups.push([null, blockNode]);

		for (const [second, container] of groups) {
			for (const item of listItems($, container)) {
				const match = parseMatchLine(item);
				if (match.round && match.round === first) {
					match.weight_class = second;
				} else if (match.round) {
					match.weight_class = second !== match.round ? second : first;
				} else {
					match.round = first;
					match.weight_class = second;
				}
				matches.push(match);
			}
		}
	});

	return matches;
}

export async function getRoundResults(
	type: EventTypeAlias,
	tournamentId: number,
	roundId?: number | string | null,
	weightClassId?: number | string | null,
): Promise<MatchResult[]> {
	const key = `tw:round-results:${type}:${tournamentId}:${roundId ?? ""}:${weightClassId ?? ""}`;
	return cached(key, 60, async () => {
		const html = await fetchDetailsPage(
			type,
			tournamentId,
			"RoundResults.jsp",
			{
				displayResult: "Y",
				roundId: roundId ?? "",
				groupId: weightClassId ?? "",
				displayFormatBox: "1",
				includeByesBox: "Y",
				fontSizeBox: "10",
				patternBox: "",
			},
		);
		return parseRoundResults(html);
	});
}
