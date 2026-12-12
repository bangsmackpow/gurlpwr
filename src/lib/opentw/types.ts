export type Id = number | string;

export type EventTypeAlias =
	| "predefined"
	| "open"
	| "team"
	| "freestyle"
	| "season"
	/** FloWrestling-native event that has no TrackWrestling tournament id. */
	| "flo";

export type DataSource = "trackwrestling" | "flowrestling";

export type MatchStatus = "in_progress" | "on_deck" | "in_hole";

export interface Tournament {
	id: number;
	name: string;
	event_type: EventTypeAlias;
	start_date: string | null;
	end_date: string | null;
	venue_name: string | null;
	venue_street: string | null;
	venue_city: string | null;
	venue_state: string | null;
	venue_zip: string | null;
	logo_url: string | null;
	event_flyer_url: string | null;
	website_url: string | null;
	registration_url: string | null;
	source: DataSource;
	flowrestling_event_id: string | null;
	flowrestling_url: string | null;
	/**
	 * Division hints. FloWrestling search exposes these directly, which is far
	 * more reliable than guessing from an event name.
	 */
	gender?: "girls" | "boys" | null;
	level?: "high school" | "middle school" | null;
}

/**
 * TrackWrestling pages its search with `tournamentIndex` and 30 events per page.
 * `total` comes from the "1 - 30 of 5650" pager text and can be stale.
 */
export interface TournamentSearchPage {
	tournaments: Tournament[];
	page: number;
	total: number | null;
	hasMore: boolean;
}

export interface TournamentSearchMeta {
	page: number;
	total: number | null;
	hasMore: boolean;
	/** Events contributed by the FloWrestling search on this page. */
	floCount?: number;
	floTerm?: string | null;
}

export interface Team {
	id: string;
	name: string;
	shortName: string;
}

export interface Wrestler {
	id: string;
	first_name: string;
	last_name: string;
	name: string;
	team: Team;
	record: string | null;
	year: string | null;
}

export interface MatAssignment {
	mat: number;
	bout: number;
	status: MatchStatus;
	weight_class: string;
	round: string;
	wrestler1: Wrestler | null;
	wrestler2: Wrestler | null;
}

export interface TournamentTeam {
	id: Id | null;
	name: string;
	abbreviation: string | null;
	season_team: string | null;
	wrestler_count: number | null;
	points: number | null;
}

export interface Participant {
	id: Id | null;
	name: string;
	first_name: string | null;
	last_name: string | null;
	team: string | null;
	team_id: Id | null;
	weight_class: string | null;
	weight_class_id: Id | null;
	division: string | null;
	division_id: Id | null;
	weight: string | null;
	grade: string | null;
	record: string | null;
	scoring: boolean | null;
	qualifying_tournament: string | null;
	qualifying_place: string | null;
	placement: string | null;
}

export interface WeightClass {
	id: Id | null;
	name: string;
	max_weight: string | null;
	wrestler_count: number | null;
	bracket_type: string | null;
	seeds_saved: boolean | null;
	bracket_built: boolean | null;
}

export interface TournamentClass {
	id: Id | null;
	name: string;
	wrestler_count: number | null;
	birth_date_range: string | null;
	style: string | null;
	pre_registration_fee: string | null;
	onsite_fee: string | null;
	registration_limit: string | null;
	match_length: string | null;
}

export interface Competitor {
	name: string;
	team: string | null;
	record: string | null;
	id: string | null;
	team_id: string | null;
	team_abbreviation: string | null;
	seed: number | null;
}

export interface MatchResult {
	round: string | null;
	weight_class: string | null;
	winner: Competitor | null;
	loser: Competitor | null;
	win_type: string | null;
	result: string | null;
	winner_score: number | null;
	loser_score: number | null;
	time: string | null;
	text: string;
	id: string | null;
	bout_number: string | null;
}

export interface Placement {
	place: number;
	name: string;
	team: string | null;
	id: string | null;
}

export interface WeightResults {
	weight_class: string;
	placements: Placement[];
	matches: MatchResult[];
}

export interface Option {
	id: Id;
	name: string;
	group: string | null;
}

export interface RoundOptions {
	rounds: Option[];
	weight_classes: Option[];
}

export interface StatsTable {
	stat: string;
	available_stats: Option[];
	rows: Record<string, string>[];
}

export interface TeamScore {
	rank: number;
	team: string;
	score: number;
	abbreviation: string | null;
	team_id: string | null;
	group: string | null;
}

export interface BracketPage {
	page_index: number;
	page_id: number;
	page_name: string;
	show_page: boolean;
}

export interface BracketTemplate {
	template_index: number;
	bracket_id: number;
	template_id: number;
	template_name: string;
	bracket_width: number;
	bracket_height: number;
	bracket_font: number;
	bracket_rows: number | null;
	pages: BracketPage[];
}

export interface Division {
	division_index: number;
	division_id: Id;
	division_name: string;
}

export interface BracketWeight {
	weight_index: number;
	weight_id: Id;
	weight_name: string;
	bracket_id: Id;
	division_id: Id | null;
}

export interface BracketType {
	bracket_id: number;
	default_template_index: number;
}

export interface BracketData {
	divisions: Division[];
	weights: BracketWeight[];
	templates: BracketTemplate[];
	bracket_types: BracketType[];
}

export interface BracketSide {
	id: string | null;
	name: string;
	team: string | null;
	team_abbreviation: string | null;
	seed: number | null;
	score: number | null;
	winner: boolean;
}

export interface BracketBout {
	id: string;
	bout_number: string | null;
	round: string | null;
	mat: string | null;
	state: string | null;
	result: string | null;
	win_type: string | null;
	time: string | null;
	top: BracketSide | null;
	bottom: BracketSide | null;
	winner_to: string | null;
	loser_to: string | null;
	x: number | null;
	y: number | null;
}

export interface BracketSheet {
	id: string;
	name: string;
	participant_type: string | null;
	wrestler_count: number | null;
	bouts: BracketBout[];
	placements: Placement[];
}

export interface ApiEnvelope<T> {
	ok: boolean;
	data: T;
	error?: string;
}
