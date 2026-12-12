import type { Cheerio, CheerioAPI } from "cheerio";
import * as cheerio from "cheerio";
import type { Element } from "domhandler";
import { cached } from "./cache";
import { parseDateRange, parseVenueAddress } from "./dates";
import { BadRequestError, UpstreamError } from "./errors";
import {
	EVENT_TYPES,
	eventTypeFromAlias,
	eventTypeFromId,
} from "./event-types";
import { floatOrNull, stripScripts } from "./text";
import type {
	BracketData,
	BracketPage,
	BracketTemplate,
	BracketType,
	BracketWeight,
	Division,
	EventTypeAlias,
	MatAssignment,
	MatchStatus,
	Team,
	TeamScore,
	Tournament,
	TournamentSearchPage,
	Wrestler,
} from "./types";
import { fetchTrackWrestling } from "./upstream";

const TW_LOGO = "https://www.trackwrestling.com/images/tw_logo.png";

function absoluteTwUrl(value: string | null | undefined): string | null {
	if (!value) return null;
	if (value.startsWith("http://") || value.startsWith("https://")) return value;
	if (value.startsWith("//")) return `https:${value}`;
	try {
		return new URL(value, "https://www.trackwrestling.com/").toString();
	} catch {
		return value;
	}
}

interface SearchOptions {
	query?: string;
	team?: string;
	state?: string;
	startDate?: string;
	endDate?: string;
	firstName?: string;
	lastName?: string;
	city?: string;
	/** Zero-based TrackWrestling `tournamentIndex`; each page holds 30 events. */
	page?: number;
}

const SEARCH_TTL = 300;

function textWithBreaks(element: Cheerio<Element>): string {
	const clone = element.clone();
	clone.find("br").replaceWith("\n");
	return clone.text();
}

/**
 * eventSelected(123,'Some Open, 3rd-4th Grade',1,'logo.png',0)
 * has quoted commas, so a plain split cannot be used.
 */
export function splitJsArgs(raw: string): string[] {
	const args: string[] = [];
	let current = "";
	let quote: string | null = null;
	let escaped = false;

	for (const char of raw) {
		if (escaped) {
			current += char;
			escaped = false;
		} else if (char === "\\") {
			escaped = true;
		} else if (quote) {
			if (char === quote) quote = null;
			else current += char;
		} else if (char === "'" || char === '"') {
			quote = char;
		} else if (char === ",") {
			args.push(current.trim());
			current = "";
		} else {
			current += char;
		}
	}

	args.push(current.trim());
	return args;
}

function determineEventType(value: string): number {
	if (value.includes("bg-purple")) return 1;
	if (value.includes("bg-green")) return 2;
	if (value.includes("bg-blue")) return 3;
	if (value.includes("bg-orange")) return 4;
	if (value.includes("bg-pink")) return 5;
	return 1;
}

function parseTournamentRows($: CheerioAPI): Tournament[] {
	const tournaments: Tournament[] = [];

	$(".tournament-ul > li").each((_, element) => {
		const item = $(element);
		const anchor = item.find('a[href*="eventSelected"]').first();
		const onclick = anchor.attr("href") ?? "";
		const eventInfo = /eventSelected\(([\s\S]*)\)\s*;?\s*$/.exec(onclick);
		if (!eventInfo) return;

		const params = splitJsArgs(eventInfo[1]);
		if (params.length < 4) return;

		const tournamentId = Number.parseInt(params[0], 10);
		const eventTypeId = Number.parseInt(params[2], 10);
		const eventType = eventTypeFromId(eventTypeId);
		if (Number.isNaN(tournamentId) || !eventType) return;

		const dateText =
			item.find("div").eq(1).find("span").eq(1).text().trim() ||
			item.find("span").eq(1).text().trim();
		const { start, end } = parseDateRange(dateText);

		const venueElement = item.find("table span").first();
		const venue = venueElement.length
			? parseVenueAddress(textWithBreaks(venueElement))
			: { name: null, street: null, city: null, state: null, zip: null };

		let flyerUrl: string | null = null;
		let websiteUrl: string | null = null;
		let registrationUrl: string | null = null;

		item.find("a.externalLink").each((__, link) => {
			const href = $(link).attr("href") ?? "";
			const label = $(link).text().trim().toLowerCase();
			if (label.includes("register") || href.includes("TW_Register")) {
				registrationUrl = href;
			} else if (label.includes("flyer")) {
				flyerUrl = href;
			} else if (label.includes("website")) {
				websiteUrl = href;
			}
		});

		tournaments.push({
			id: tournamentId,
			name: params[1],
			event_type: eventType.alias,
			start_date: start,
			end_date: end,
			venue_name: venue.name,
			venue_street: venue.street,
			venue_city: venue.city,
			venue_state: venue.state,
			venue_zip: venue.zip,
			logo_url:
				params[3] && params[3] !== "null" ? absoluteTwUrl(params[3]) : TW_LOGO,
			event_flyer_url: absoluteTwUrl(flyerUrl),
			website_url: absoluteTwUrl(websiteUrl),
			registration_url: absoluteTwUrl(registrationUrl),
			source: "trackwrestling",
			flowrestling_event_id: null,
			flowrestling_url: null,
		});
	});

	return tournaments;
}

function twDate(value: string | undefined): string {
	if (!value) return "";
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	return match ? `${match[2]}/${match[3]}/${match[1]}` : value;
}

/**
 * TrackWrestling renders `<span>1 - 30 of 5650</span>` plus arrow buttons inside
 * `.dataGridNextPrev`. The right arrow (`.dgNext`) is only rendered while more
 * pages exist, which is more reliable than the total, since the total is stale.
 */
function parsePager($: CheerioAPI): { total: number | null; hasMore: boolean } {
	const pager = $(".dataGridNextPrev").first();
	if (!pager.length) return { total: null, hasMore: false };

	const text = pager.text().replace(/\s+/g, " ").trim();
	const match = /(\d+)\s*-\s*(\d+)\s+of\s+(\d+)/.exec(text);
	const total = match ? Number.parseInt(match[3], 10) : Number.NaN;

	return {
		total: Number.isFinite(total) ? total : null,
		hasMore: pager.find(".dgNext").length > 0,
	};
}

export async function searchTournaments(
	options: SearchOptions = {},
): Promise<TournamentSearchPage> {
	const page = Math.max(0, Math.trunc(options.page ?? 0));
	const key = `tw:search:${page}:${JSON.stringify([
		options.query ?? "",
		options.team ?? "",
		options.state ?? "",
		options.startDate ?? "",
		options.endDate ?? "",
		options.firstName ?? "",
		options.lastName ?? "",
		options.city ?? "",
	])}`;

	return cached(key, SEARCH_TTL, async () => {
		const html = await fetchTrackWrestling("Login.jsp", {
			tName: options.query ?? "",
			state: options.state ?? "",
			sDate: twDate(options.startDate),
			eDate: twDate(options.endDate),
			lastName: options.lastName ?? "",
			firstName: options.firstName ?? "",
			teamName: options.team ?? "",
			city: options.city ?? "",
			sfvString: "",
			gbId: "",
			camps: "false",
			// `withCommonParams` drops empty values, so page 0 omits the parameter
			// exactly like the plain TrackWrestling search form.
			tournamentIndex: page > 0 ? page : "",
		});

		const $ = cheerio.load(html);
		const { total, hasMore } = parsePager($);
		const tournaments = parseTournamentRows($);

		// TrackWrestling shows 31 rows per page but counts 30: the last row is
		// repeated as the first row of the next page. Drop it here so API pages
		// never overlap.
		if (hasMore && tournaments.length > 1) tournaments.pop();

		return {
			tournaments,
			page,
			total,
			hasMore,
		};
	});
}

function parseTournamentInfo(
	type: EventTypeAlias,
	tournamentId: number,
	html: string,
): Tournament | null {
	const $ = cheerio.load(html);
	const content = $(".hub-nav > ul > li:first-child .content").first();
	if (!content.length) return null;

	const name = content.find("h3").first().text().trim();
	const logo = content.find(".logo-icon img").first().attr("src") ?? null;
	const paragraphs = content.find("p");
	const dateText = paragraphs.eq(0).text().trim();
	const { start, end } = parseDateRange(dateText);

	const addressText = paragraphs.eq(1).length
		? textWithBreaks(paragraphs.eq(1))
		: "";
	const venue = addressText
		? parseVenueAddress(addressText)
		: { name: null, street: null, city: null, state: null, zip: null };

	const flyer = $('a[href*="event_flyer"]').first().attr("href") ?? null;
	const website = $('a[href*="website"]').first().attr("href") ?? null;
	const badge = $(
		'[class*="bg-purple-"], [class*="bg-green-"], [class*="bg-blue-"], [class*="bg-orange-"], [class*="bg-pink-"]',
	).first();
	const eventType = badge.length
		? eventTypeFromId(determineEventType(String(badge.attr("class") ?? "")))
		: eventTypeFromAlias(type);

	return {
		id: tournamentId,
		name,
		event_type: eventType?.alias ?? type,
		start_date: start,
		end_date: end,
		venue_name: venue.name,
		venue_street: venue.street,
		venue_city: venue.city,
		venue_state: venue.state,
		venue_zip: venue.zip,
		logo_url: absoluteTwUrl(logo),
		event_flyer_url: absoluteTwUrl(flyer),
		website_url: absoluteTwUrl(website),
		registration_url: null,
		source: "trackwrestling",
		flowrestling_event_id: null,
		flowrestling_url: null,
	};
}

export async function getTournamentInfo(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<Tournament | null> {
	const key = `tw:info:${type}:${tournamentId}`;
	return cached(key, 300, async () => {
		const definition = EVENT_TYPES[type];
		const html = await fetchTrackWrestling(
			`${definition.path}/TournamentHub.jsp`,
			{ tournamentId },
			{ type, tournamentId },
		);
		return parseTournamentInfo(type, tournamentId, html);
	});
}

function parseWrestler($: CheerioAPI, element: Element): Wrestler {
	const node = $(element);
	const wrestlerId = node.attr("data-wrestler-id") ?? "";
	const teamId = node.attr("data-team-id") ?? "";
	const titled = node.find("span[data-short-title]").toArray();
	const first = titled[0] ? $(titled[0]).text().trim() : "";
	const last = titled[1] ? $(titled[1]).text().trim() : "";
	const teamSpan = titled[2] ? $(titled[2]) : null;
	const fullText = node.text();
	const record = /(\d+-\d+)/.exec(fullText)?.[1] ?? null;
	const year = /\b(Sr|Jr|So|Fr)\b/.exec(fullText)?.[1] ?? null;
	const teamMatch = /\((.*?)\)/.exec(fullText);
	const teamName = teamSpan
		? teamSpan.text().trim()
		: (teamMatch?.[1]?.trim() ?? "");
	const teamShort = teamSpan?.attr("data-short-title") ?? "";

	const team: Team = { id: teamId, name: teamName, shortName: teamShort };
	return {
		id: wrestlerId,
		first_name: first,
		last_name: last,
		name: `${first} ${last}`.trim(),
		team,
		record,
		year,
	};
}

function parseMatAssignments(html: string): MatAssignment[] {
	const $ = cheerio.load(html);
	const matches: MatAssignment[] = [];

	$("tr").each((_, row) => {
		const cells = $(row).find("td");
		if (cells.length !== 3) return;

		const statusCell = cells.eq(0);
		const matCell = cells.eq(1);
		const detailsCell = cells.eq(2);
		const matText = matCell.text();
		const matMatch = /Mat (\d+)/.exec(matText);
		const numbers = [...matText.matchAll(/(\d+)/g)].map((match) => match[1]);
		const mat = matMatch ? Number(matMatch[1]) : 0;
		const bout = numbers.length > 1 ? Number(numbers[1]) : 0;

		const weightClass = detailsCell
			.find("div[data-short-title]")
			.first()
			.text()
			.trim();
		const round =
			detailsCell
				.find('div[style*="text-align: right"]')
				.first()
				.text()
				.trim() || "";

		const wrestlerElements = detailsCell.find("font").toArray();
		const wrestler1 = wrestlerElements[0]
			? parseWrestler($, wrestlerElements[0])
			: null;
		const wrestler2 = wrestlerElements[1]
			? parseWrestler($, wrestlerElements[1])
			: null;

		const color = String(statusCell.attr("style") ?? "").toLowerCase();
		let status: MatchStatus = "in_hole";
		if (color.includes("00ff66")) status = "in_progress";
		else if (
			color.includes("yellow") ||
			color.includes("ffff00") ||
			color.includes("rgb(255, 255, 0)")
		) {
			status = "on_deck";
		}

		matches.push({
			mat,
			bout,
			status,
			weight_class: weightClass,
			round,
			wrestler1,
			wrestler2,
		});
	});

	return matches;
}

export async function getMatAssignments(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<MatAssignment[]> {
	const key = `tw:matches:${type}:${tournamentId}`;
	return cached(key, 5, async () => {
		const definition = EVENT_TYPES[type];
		const html = await fetchTrackWrestling(
			`${definition.path}/MB_MatAssignmentDisplay.jsp`,
			{ tournamentId },
			{ type, tournamentId },
		);
		return parseMatAssignments(html);
	});
}

function pilePayloads(script: string): string[] {
	return [...script.matchAll(/str\s*=\s*"([^"]*)"/g)].map((match) => match[1]);
}

function parseTemplates(payload: string): BracketTemplate[] {
	const templates: BracketTemplate[] = [];
	if (!payload) return templates;

	const entries = payload.split("~");
	if (entries.at(-1) === "") entries.pop();

	const isInt = (value: string | undefined) =>
		value !== undefined && /^-?\d+$/.test(value);

	const fits = (stride: number): boolean => {
		if (entries.length % stride !== 0) return false;
		for (let index = 0; index < entries.length; index += stride) {
			const last = entries[index + stride - 1];
			if (!isInt(entries[index]) || !isInt(entries[index + 1])) return false;
			if (last !== "" && !last.includes(",")) return false;
			if (stride === 8 && entries[index + 6]?.includes(",")) return false;
		}
		return true;
	};

	const stride = [7, 8].find(fits);
	if (!stride) {
		throw new UpstreamError(
			`TrackWrestling bracket templates have an unexpected shape (${entries.length} fields)`,
		);
	}

	for (let index = 0; index < entries.length; index += stride) {
		const pagesData = entries[index + stride - 1].split(",");
		const pages: BracketPage[] = [];
		for (let page = 0; page < pagesData.length - 1; page += 2) {
			pages.push({
				page_index: page / 2,
				page_id: Number(pagesData[page]),
				page_name: pagesData[page + 1],
				show_page: ["1", "2", "4", "6"].includes(pagesData[page]),
			});
		}

		templates.push({
			template_index: templates.length,
			bracket_id: Number(entries[index]),
			template_id: Number(entries[index + 1]),
			template_name: entries[index + 2],
			bracket_width: Number(entries[index + 3]),
			bracket_height: Number(entries[index + 4]),
			bracket_font: Number(entries[index + 5]),
			bracket_rows: stride === 8 ? Number(entries[index + 6]) : null,
			pages,
		});
	}

	return templates;
}

function parseDivisions(payload: string): Division[] {
	const divisions: Division[] = [];
	if (!payload) return divisions;
	const entries = payload.split("~");
	for (let index = 0; index < entries.length - 1; index += 2) {
		divisions.push({
			division_index: divisions.length,
			division_id: Number(entries[index]),
			division_name: entries[index + 1],
		});
	}
	return divisions;
}

function parseWeights(payload: string, hasDivisions: boolean): BracketWeight[] {
	const weights: BracketWeight[] = [];
	if (!payload) return weights;

	const entries = payload.split("~");
	const stride = hasDivisions ? 4 : 3;
	const nameAt = hasDivisions ? 2 : 1;

	if (entries.length % stride !== 0) {
		throw new UpstreamError(
			"TrackWrestling bracket weights have an unexpected shape",
		);
	}

	for (let index = 0; index < entries.length; index += stride) {
		const fields = entries.slice(index, index + stride);
		for (let field = 0; field < stride; field += 1) {
			if (field === nameAt) continue;
			if (!/^-?\d+$/.test(fields[field])) {
				throw new UpstreamError(
					"TrackWrestling bracket weights have an unexpected shape",
				);
			}
		}
		if (!fields[nameAt]) {
			throw new UpstreamError(
				"TrackWrestling bracket weights have an unexpected shape",
			);
		}

		if (hasDivisions) {
			weights.push({
				weight_index: weights.length,
				division_id: Number(fields[0]),
				weight_id: Number(fields[1]),
				weight_name: fields[2],
				bracket_id: Number(fields[3]),
			});
		} else {
			weights.push({
				weight_index: weights.length,
				weight_id: Number(fields[0]),
				weight_name: fields[1],
				bracket_id: Number(fields[2]),
				division_id: null,
			});
		}
	}

	return weights;
}

function parseBracketTypes(payload: string): BracketType[] {
	return payload
		.split(",")
		.map((value) => value.trim())
		.filter((value) => /^\d+$/.test(value))
		.map((value) => ({
			bracket_id: Number(value),
			default_template_index: 0,
		}));
}

export function parseBracketData(html: string): BracketData {
	const $ = cheerio.load(html);
	let script: string | null = null;
	$("script").each((_, element) => {
		const content = $(element).text();
		if (content.includes("new Pile()")) script = content;
	});

	if (!script) throw new UpstreamError("Could not find bracket data in HTML");
	const payloads = pilePayloads(script);
	if (payloads.length < 3) {
		throw new UpstreamError(
			`BracketViewer gave ${payloads.length} data blocks; expected at least 3`,
		);
	}

	const templates = parseTemplates(payloads[0]);
	const bracketTypes = parseBracketTypes(payloads.at(-1) ?? "");
	const middle = payloads.slice(1, -1);

	let divisions: Division[] = [];
	let weights: BracketWeight[] = [];
	if (middle.length === 1) {
		weights = parseWeights(middle[0], false);
	} else if (middle.length === 2) {
		divisions = parseDivisions(middle[0]);
		weights = parseWeights(middle[1], true);
	} else {
		throw new UpstreamError(
			`Unrecognised BracketViewer layout: ${payloads.length} data blocks`,
		);
	}

	return { divisions, weights, templates, bracket_types: bracketTypes };
}

export async function getBrackets(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<BracketData> {
	const key = `tw:brackets:${type}:${tournamentId}`;
	return cached(key, 60, async () => {
		const definition = EVENT_TYPES[type];
		const html = await fetchTrackWrestling(
			`${definition.path}/BracketViewer.jsp`,
			{ tournamentId },
			{ type, tournamentId },
		);
		return parseBracketData(html);
	});
}

export interface TwBracketHtml {
	html: string;
	url: string;
}

export async function getBracketHtml(
	type: EventTypeAlias,
	tournamentId: number,
	weightId: number,
	pages?: number[],
): Promise<TwBracketHtml> {
	if (!Number.isInteger(weightId)) {
		throw new BadRequestError(
			"weight_class_id must be a number for TrackWrestling tournaments",
		);
	}

	const definition = EVENT_TYPES[type];
	const html = await fetchTrackWrestling(
		`${definition.path}/AjaxFunctions.jsp`,
		{
			function: "getBracket",
			groupId: weightId,
			chartId: weightId,
			width: 670,
			height: 870,
			font: 8,
			includePages: pages?.join(",") ?? "",
			templateId: 0,
		},
		{ type, tournamentId },
	);

	const trimmed = html.trim();
	if (!trimmed.startsWith("<")) {
		throw new UpstreamError(
			trimmed || "TrackWrestling returned an empty bracket",
			404,
		);
	}

	return {
		html: stripScripts(html),
		url: `https://www.trackwrestling.com/${definition.path}/Bracket.jsp?groupId=${weightId}&tournamentId=${tournamentId}`,
	};
}

function parseTeamScores(html: string): TeamScore[] {
	const $ = cheerio.load(html);
	const scores: TeamScore[] = [];
	$("tr").each((_, row) => {
		const cells = $(row)
			.find("td")
			.toArray()
			.map((cell) => $(cell).text().trim());
		if (![3, 4].includes(cells.length) || !/^\d+$/.test(cells[0])) return;
		const score = floatOrNull(cells.at(-1) ?? "");
		if (score === null) return;
		scores.push({
			rank: Number(cells[0]),
			team: cells[1],
			score,
			abbreviation: cells.length === 4 ? cells[2] : null,
			team_id: null,
			group: null,
		});
	});
	return scores;
}

export async function getTeamScores(
	type: EventTypeAlias,
	tournamentId: number,
): Promise<TeamScore[]> {
	const key = `tw:scores:${type}:${tournamentId}`;
	return cached(key, 60, async () => {
		const definition = EVENT_TYPES[type];
		const html = await fetchTrackWrestling(
			`${definition.path}/PrintTeamScores.jsp`,
			{ tournamentId },
			{ type, tournamentId },
		);
		return parseTeamScores(html);
	});
}
