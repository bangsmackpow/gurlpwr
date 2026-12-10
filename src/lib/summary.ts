import type { EventBundle } from "#/hooks/use-event-data";
import type { FollowedWrestler } from "./app-store";
import { matchOutcome, opponentFor } from "./format";
import { normalizePerson } from "./opentw/text";
import type {
	BracketBout,
	BracketSheet,
	BracketSide,
	MatAssignment,
	MatchResult,
	Participant,
	WeightResults,
} from "./opentw/types";

export interface WrestlerMatch {
	match: MatchResult;
	outcome: "W" | "L";
}

export interface NextMatch {
	opponent: string | null;
	opponentTeam: string | null;
	opponentSeed: number | null;
	round: string | null;
	mat: number | null;
	bout: number | null;
	status: string | null;
	weight: string | null;
}

export interface WrestlerSummary {
	participant: Participant | null;
	matches: WrestlerMatch[];
	wins: number;
	losses: number;
	next: NextMatch | null;
	last: WrestlerMatch | null;
}

function sideMatches(
	side: BracketSide | null,
	name: string,
	team: string | null,
): boolean {
	if (!side) return false;
	if (normalizePerson(side.name) !== normalizePerson(name)) return false;
	if (team && side.team) {
		return normalizePerson(side.team) === normalizePerson(team);
	}
	return true;
}

function boutMatches(
	bout: BracketBout,
	name: string,
	team: string | null,
): boolean {
	return (
		sideMatches(bout.top, name, team) || sideMatches(bout.bottom, name, team)
	);
}

function nextFromBracket(
	bouts: BracketBout[],
	name: string,
	team: string | null,
	weight: string | null,
): NextMatch | null {
	const involved = bouts.filter((bout) => boutMatches(bout, name, team));
	const uncompleted = involved.filter(
		(bout) => !bout.top?.winner && !bout.bottom?.winner,
	);
	const bout = uncompleted.at(-1);
	if (!bout) return null;

	const isTop = sideMatches(bout.top, name, team);
	const other = isTop ? bout.bottom : bout.top;
	const matMatch = /\d+/.exec(bout.mat ?? "");
	const boutNumber = bout.bout_number ? Number(bout.bout_number) : null;

	return {
		opponent: other?.name ?? null,
		opponentTeam: other?.team ?? null,
		opponentSeed: other?.seed ?? null,
		round: bout.round,
		mat: matMatch ? Number(matMatch[0]) : null,
		bout:
			boutNumber !== null && Number.isFinite(boutNumber) ? boutNumber : null,
		status: bout.state,
		weight,
	};
}

function nameMatchesAssignment(
	assignment: MatAssignment,
	name: string,
	team: string | null,
): boolean {
	const target = normalizePerson(name);
	const targetTeam = normalizePerson(team ?? "");
	for (const wrestler of [assignment.wrestler1, assignment.wrestler2]) {
		if (!wrestler) continue;
		if (normalizePerson(wrestler.name) !== target) continue;
		if (targetTeam && wrestler.team.name) {
			if (normalizePerson(wrestler.team.name) !== targetTeam) continue;
		}
		return true;
	}
	return false;
}

function nextFromAssignments(
	assignments: MatAssignment[],
	name: string,
	team: string | null,
	weight: string | null,
): NextMatch | null {
	const active = assignments
		.filter((assignment) => nameMatchesAssignment(assignment, name, team))
		.filter((assignment) =>
			["in_progress", "on_deck", "in_hole"].includes(assignment.status),
		);
	const sorted = active.sort((a, b) => {
		const priority = { in_progress: 0, on_deck: 1, in_hole: 2 };
		return priority[a.status] - priority[b.status];
	});
	const assignment = sorted[0];
	if (!assignment) return null;

	const firstIsMe = Boolean(
		assignment.wrestler1 &&
			nameMatchesAssignment({ ...assignment, wrestler2: null }, name, team),
	);
	const other = firstIsMe ? assignment.wrestler2 : assignment.wrestler1;

	return {
		opponent: other?.name ?? null,
		opponentTeam: other?.team.name ?? null,
		opponentSeed: null,
		round: assignment.round,
		mat: assignment.mat || null,
		bout: assignment.bout || null,
		status: assignment.status,
		weight: weight ?? assignment.weight_class,
	};
}

export function summarizeWrestler(
	favorite: FollowedWrestler,
	bundle: EventBundle,
	bracket: BracketSheet | null,
	participant: Participant | null,
): WrestlerSummary {
	const matches: WrestlerMatch[] = [];
	for (const weight of bundle.results) {
		for (const match of weight.matches) {
			if (match.win_type === "bye" || !match.winner || !match.loser) continue;
			const outcome = matchOutcome(match, favorite.name, favorite.team);
			if (outcome) matches.push({ match, outcome });
		}
	}

	const wins = matches.filter((entry) => entry.outcome === "W").length;
	const losses = matches.filter((entry) => entry.outcome === "L").length;
	const weight = favorite.weightClass ?? participant?.weight_class ?? null;

	const next =
		nextFromAssignments(bundle.matches, favorite.name, favorite.team, weight) ??
		(bracket
			? nextFromBracket(bracket.bouts, favorite.name, favorite.team, weight)
			: null);

	const last = matches.at(-1) ?? null;
	return {
		participant,
		matches,
		wins,
		losses,
		next,
		last,
	};
}

export function opponentLabel(entry: WrestlerMatch): string {
	const opponent = opponentFor(entry.match, entry.outcome);
	if (!opponent) return "Unknown opponent";
	return opponent.team ? `${opponent.name} (${opponent.team})` : opponent.name;
}

export function allMatches(results: WeightResults[]): MatchResult[] {
	return results.flatMap((weight) => weight.matches);
}
