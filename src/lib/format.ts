import { formatDateRange, todayIso } from "./opentw/dates";
import { normalizePerson, teamsMatch } from "./opentw/text";
import type { MatchResult, Tournament } from "./opentw/types";

export type EventStatus = "upcoming" | "live" | "completed";

export function eventStatus(
	startDate: string | null,
	endDate: string | null,
): EventStatus {
	const today = todayIso();
	const start = startDate ?? endDate;
	const end = endDate ?? startDate;
	if (!start || !end) return "upcoming";
	if (today < start) return "upcoming";
	if (today > end) return "completed";
	return "live";
}

export function eventStatusLabel(status: EventStatus): string {
	if (status === "upcoming") return "Upcoming";
	if (status === "live") return "Live now";
	return "Completed";
}

export function eventDateLabel(tournament: Tournament): string {
	return formatDateRange(tournament.start_date, tournament.end_date);
}

export function sourceLabel(source: string): string {
	return source === "flowrestling" ? "FloWrestling" : "TrackWrestling";
}

export function eventTypeLabel(type: string): string {
	if (type === "predefined") return "Tournament";
	if (type === "open") return "Open";
	if (type === "team") return "Team";
	if (type === "freestyle") return "Freestyle";
	if (type === "season") return "Season";
	if (type === "flo") return "Flo";
	return type;
}

/** Structured division hint ("girls · high school") when the source provides one. */
export function divisionLabel(tournament: Tournament): string | null {
	const parts = [tournament.gender, tournament.level].filter(Boolean);
	return parts.length > 0 ? parts.join(" · ") : null;
}

export function matchOutcome(
	match: MatchResult,
	name: string,
	team?: string | null,
): "W" | "L" | null {
	const target = normalizePerson(name);
	const targetTeam = normalizePerson(team ?? "");
	const same = (competitorName: string | null, competitorTeam: string | null) =>
		Boolean(
			competitorName &&
				normalizePerson(competitorName) === target &&
				(!targetTeam || teamsMatch(competitorTeam, team)),
		);

	if (same(match.winner?.name ?? null, match.winner?.team ?? null)) return "W";
	if (same(match.loser?.name ?? null, match.loser?.team ?? null)) return "L";
	return null;
}

export function opponentFor(
	match: MatchResult,
	outcome: "W" | "L",
): {
	name: string;
	team: string | null;
	record: string | null;
	seed: number | null;
} | null {
	const competitor = outcome === "W" ? match.loser : match.winner;
	if (!competitor) return null;
	return {
		name: competitor.name,
		team: competitor.team,
		record: competitor.record,
		seed: competitor.seed,
	};
}

export function matchResultLabel(match: MatchResult): string {
	const base = match.result ?? match.win_type?.replaceAll("_", " ") ?? "";
	if (match.winner_score !== null && match.loser_score !== null) {
		const score = `${match.winner_score}-${match.loser_score}`;
		return base.includes(score) ? base : `${base} ${score}`.trim();
	}
	return base;
}

export function matchRoundLabel(match: MatchResult): string {
	return match.round ?? match.weight_class ?? "";
}

export function formatRecord(wins: number, losses: number): string {
	if (wins === 0 && losses === 0) return "No matches yet";
	return `${wins}-${losses}`;
}

export function shortName(name: string): string {
	const parts = name.trim().split(/\s+/);
	if (parts.length < 2) return name;
	return `${parts[0][0]}. ${parts.slice(1).join(" ")}`;
}
