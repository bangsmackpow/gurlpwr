import { createFileRoute, Link } from "@tanstack/react-router";
import {
	ArrowLeft,
	CalendarDays,
	ExternalLink,
	MapPin,
	Radio,
	Search,
	Trophy,
	Users,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ErrorState, LoadingBlock } from "#/components/app-shell";
import { FollowButton } from "#/components/follow-button";
import { MatchCard } from "#/components/match-card";
import { ShareSheet } from "#/components/share-sheet";
import { EventStatusBadge, MatchStatusBadge } from "#/components/status-badge";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import {
	useBracket,
	useBrackets,
	useEntries,
	useMatches,
	useResults,
	useTournament,
} from "#/hooks/use-event-data";
import {
	eventDateLabel,
	eventStatus,
	eventStatusLabel,
	eventTypeLabel,
	shortName,
	sourceLabel,
} from "#/lib/format";
import { isEventTypeAlias } from "#/lib/opentw/event-types";
import type {
	BracketBout,
	BracketSide,
	EventTypeAlias,
	Participant,
} from "#/lib/opentw/types";

export const Route = createFileRoute("/tournaments/$type/$id")({
	component: TournamentPage,
});

function TournamentPage() {
	const { type, id } = Route.useParams();
	const numericId = Number(id);
	const valid = isEventTypeAlias(type) && Number.isFinite(numericId);

	if (!valid) {
		return (
			<div className="pt-10">
				<ErrorState message="That tournament link is not valid." />
			</div>
		);
	}

	return <TournamentView type={type as EventTypeAlias} id={numericId} />;
}

function TournamentView({ type, id }: { type: EventTypeAlias; id: number }) {
	const tournament = useTournament(type, id);
	const status = tournament.data
		? eventStatus(tournament.data.start_date, tournament.data.end_date)
		: "upcoming";

	const externalUrl =
		tournament.data?.source === "flowrestling" &&
		tournament.data.flowrestling_event_id
			? `https://www.flowrestling.org/events/${tournament.data.flowrestling_event_id}`
			: tournament.data
				? `https://www.trackwrestling.com/${type === "predefined" ? "predefinedtournaments" : type === "open" ? "opentournaments" : type === "team" ? "teamtournaments" : type === "freestyle" ? "freestyletournaments" : "seasontournaments"}/TournamentHub.jsp?tournamentId=${id}`
				: "#";

	return (
		<div>
			<Link
				to="/search"
				className="mb-4 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground"
			>
				<ArrowLeft className="size-3.5" /> Back
			</Link>

			{tournament.isPending ? (
				<LoadingBlock lines={4} />
			) : tournament.isError ? (
				<ErrorState
					message={
						tournament.error instanceof Error
							? tournament.error.message
							: "Could not load this tournament"
					}
					retry={() => void tournament.refetch()}
				/>
			) : (
				<>
					<Card className="mb-5 overflow-hidden border-border/80 bg-card/80 p-0">
						<div className="h-1.5 w-full bg-gradient-to-r from-primary via-primary/70 to-accent/70" />
						<div className="p-4">
							<div className="flex items-start gap-3">
								<div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-background">
									{tournament.data.logo_url ? (
										<img
											src={tournament.data.logo_url}
											alt=""
											className="size-full object-contain p-1.5"
										/>
									) : (
										<Trophy className="size-6 text-muted-foreground" />
									)}
								</div>
								<div className="min-w-0 flex-1">
									<div className="flex flex-wrap items-center gap-2">
										<Badge
											variant="secondary"
											className="text-[10px] uppercase tracking-wider"
										>
											{eventTypeLabel(tournament.data.event_type)}
										</Badge>
										<Badge
											variant="outline"
											className="text-[10px] uppercase tracking-wider"
										>
											{sourceLabel(tournament.data.source)}
										</Badge>
										<EventStatusBadge
											status={status}
											label={eventStatusLabel(status)}
										/>
									</div>
									<h1 className="mt-2 font-display text-3xl font-extrabold leading-none">
										{tournament.data.name}
									</h1>
								</div>
							</div>

							<div className="mt-4 grid gap-1.5 text-xs text-muted-foreground">
								<p className="flex items-center gap-1.5">
									<CalendarDays className="size-3.5" />
									{eventDateLabel(tournament.data)}
								</p>
								{tournament.data.venue_name || tournament.data.venue_city ? (
									<p className="flex items-center gap-1.5">
										<MapPin className="size-3.5 shrink-0" />
										<span>
											{[
												tournament.data.venue_name,
												tournament.data.venue_street,
												[
													tournament.data.venue_city,
													tournament.data.venue_state,
												]
													.filter(Boolean)
													.join(", "),
												tournament.data.venue_zip,
											]
												.filter(Boolean)
												.join(" · ")}
										</span>
									</p>
								) : null}
							</div>

							<div className="mt-4 flex flex-wrap gap-2">
								<Button asChild size="sm" variant="outline" className="gap-1.5">
									<a href={externalUrl} target="_blank" rel="noreferrer">
										Open on {sourceLabel(tournament.data.source)}
										<ExternalLink className="size-3.5" />
									</a>
								</Button>
								<ShareSheet
									path={`/tournaments/${type}/${id}`}
									title={tournament.data.name}
									description="Scan to open this event on another phone, or send the link to another parent."
								/>
							</div>
						</div>
					</Card>

					<Tabs defaultValue="entries">
						<TabsList className="grid w-full grid-cols-4">
							<TabsTrigger value="entries" className="gap-1.5">
								<Users className="size-3.5" /> Entries
							</TabsTrigger>
							<TabsTrigger value="results" className="gap-1.5">
								<Trophy className="size-3.5" /> Results
							</TabsTrigger>
							<TabsTrigger value="brackets" className="gap-1.5">
								<Search className="size-3.5" /> Brackets
							</TabsTrigger>
							<TabsTrigger value="live" className="gap-1.5">
								<Radio className="size-3.5" /> Live
							</TabsTrigger>
						</TabsList>

						<TabsContent value="entries" className="mt-4">
							<EntriesTab type={type} id={id} />
						</TabsContent>
						<TabsContent value="results" className="mt-4">
							<ResultsTab type={type} id={id} tournament={tournament.data} />
						</TabsContent>
						<TabsContent value="brackets" className="mt-4">
							<BracketsTab type={type} id={id} tournament={tournament.data} />
						</TabsContent>
						<TabsContent value="live" className="mt-4">
							<LiveTab type={type} id={id} tournament={tournament.data} />
						</TabsContent>
					</Tabs>
				</>
			)}
		</div>
	);
}

function EntriesTab({ type, id }: { type: EventTypeAlias; id: number }) {
	const tournament = useTournament(type, id);
	const entries = useEntries(type, id);
	const [filter, setFilter] = useState("");
	const [searchTerm, setSearchTerm] = useState("");

	// Flo renders 100 entries and ignores offset parameters, but filters
	// server-side. When the list is truncated, typing runs the search upstream.
	useEffect(() => {
		const trimmed = filter.trim();
		if (trimmed.length < 2) {
			setSearchTerm("");
			return;
		}
		const timer = setTimeout(() => setSearchTerm(trimmed), 300);
		return () => clearTimeout(timer);
	}, [filter]);

	const truncated = entries.data?.truncated ?? false;
	const activeSearch = truncated && searchTerm.length >= 2 ? searchTerm : "";
	const search = useEntries(type, id, activeSearch);
	const source = activeSearch ? search.data : entries.data;

	const groups = useMemo(() => {
		const map = new Map<string, Participant[]>();
		for (const participant of source?.participants ?? []) {
			if (!participant.name) continue;
			const weight = participant.weight_class ?? "Unassigned";
			const division = participant.division ?? "";
			const key = `${division}|${weight}`;
			const group = map.get(key) ?? [];
			group.push(participant);
			map.set(key, group);
		}
		return [...map.entries()]
			.map(([key, participants]) => {
				const [division, weight] = key.split("|");
				return { division, weight, participants };
			})
			.sort((a, b) => {
				const divisionDiff = a.division.localeCompare(b.division);
				if (divisionDiff !== 0) return divisionDiff;
				const aWeight = Number.parseFloat(a.weight.replace(/[^\d.]/g, ""));
				const bWeight = Number.parseFloat(b.weight.replace(/[^\d.]/g, ""));
				if (Number.isFinite(aWeight) && Number.isFinite(bWeight)) {
					return aWeight - bWeight;
				}
				return a.weight.localeCompare(b.weight);
			});
	}, [source]);

	const filtered = useMemo(() => {
		const needle = filter.trim().toLowerCase();
		if (!needle) return groups;
		return groups
			.map((group) => ({
				...group,
				participants: group.participants.filter(
					(participant) =>
						participant.name.toLowerCase().includes(needle) ||
						(participant.team ?? "").toLowerCase().includes(needle),
				),
			}))
			.filter((group) => group.participants.length > 0);
	}, [filter, groups]);

	if (entries.isPending) return <LoadingBlock lines={5} />;
	if (entries.isError) {
		return (
			<div className="rounded-2xl border border-dashed border-border p-6 text-center">
				<p className="font-display text-lg font-extrabold">
					Entries are not available yet
				</p>
				<p className="mt-1 text-sm text-muted-foreground">
					The organizer has not released the entry list, or this event is on a
					different platform.
				</p>
				<Button asChild size="sm" variant="outline" className="mt-4">
					<Link to="/search">Find another event</Link>
				</Button>
			</div>
		);
	}

	const loadedCount = source?.participants.length ?? 0;
	const hidden =
		truncated && entries.data?.total ? entries.data.total - loadedCount : 0;

	if (loadedCount === 0 && !activeSearch) {
		return (
			<div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
				No entries are published for this event yet.
			</div>
		);
	}

	return (
		<div>
			<div className="relative mb-2">
				<Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input
					value={filter}
					onChange={(event) => setFilter(event.target.value)}
					placeholder={
						truncated
							? "Search all entries by wrestler or team"
							: "Filter by wrestler or team"
					}
					className="h-10 pl-9"
				/>
			</div>

			{truncated && hidden > 0 && !activeSearch ? (
				<p className="mb-4 rounded-lg border border-border/70 bg-muted/40 p-2 text-xs text-muted-foreground">
					Showing the first {loadedCount} of {entries.data?.total} entries — Flo
					only sends the first page. Search a name or team to reach the rest.
				</p>
			) : null}
			{activeSearch && search.isFetching ? (
				<p className="mb-4 text-xs text-muted-foreground">
					Searching all {entries.data?.total ?? ""} entries…
				</p>
			) : null}

			{filtered.length === 0 ? (
				<div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
					No entries match “{filter.trim()}”.
				</div>
			) : (
				<div className="space-y-6">
					{filtered.map((group) => (
						<section key={`${group.division}|${group.weight}`}>
							<div className="mb-2 flex items-baseline justify-between gap-2">
								<h2 className="font-display text-xl font-extrabold">
									{group.weight}
									{group.division ? (
										<span className="ml-2 text-sm font-semibold text-muted-foreground">
											{group.division}
										</span>
									) : null}
								</h2>
								<span className="text-xs text-muted-foreground">
									{group.participants.length} entries
								</span>
							</div>
							<div className="space-y-2">
								{group.participants.map((participant) => (
									<Card
										key={`${participant.id ?? participant.name}-${participant.team ?? ""}-${participant.weight_class ?? ""}`}
										className="border-border/70 bg-card/60 p-0"
									>
										<div className="flex items-center gap-3 p-3">
											<div className="min-w-0 flex-1">
												<p className="truncate text-sm font-bold">
													{participant.name}
												</p>
												<p className="truncate text-xs text-muted-foreground">
													{[
														participant.team,
														participant.record,
														participant.grade,
													]
														.filter(Boolean)
														.join(" · ") || "Team TBA"}
												</p>
											</div>
											{tournament.data ? (
												<FollowButton
													tournament={tournament.data}
													participant={participant}
												/>
											) : null}
										</div>
									</Card>
								))}
							</div>
						</section>
					))}
				</div>
			)}
		</div>
	);
}

function ResultsTab({
	type,
	id,
	tournament,
}: {
	type: EventTypeAlias;
	id: number;
	tournament: Parameters<typeof useResults>[2];
}) {
	const results = useResults(type, id, tournament);

	if (results.isPending) return <LoadingBlock lines={5} />;
	if (results.isError) {
		return (
			<div className="rounded-2xl border border-dashed border-border p-6 text-center">
				<p className="font-display text-lg font-extrabold">No results yet</p>
				<p className="mt-1 text-sm text-muted-foreground">
					Results appear after bouts are wrestled and published.
				</p>
			</div>
		);
	}
	if (results.data.length === 0) {
		return (
			<div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
				No results have been posted for this event.
			</div>
		);
	}

	return (
		<div className="space-y-3">
			{results.data.map((weight) => (
				<details
					key={weight.weight_class}
					className="group rounded-2xl border border-border/80 bg-card/60"
				>
					<summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4">
						<div>
							<p className="font-display text-xl font-extrabold">
								{weight.weight_class}
							</p>
							<p className="text-xs text-muted-foreground">
								{weight.matches.length} matches · {weight.placements.length}{" "}
								placers
							</p>
						</div>
						<span className="text-xs font-bold uppercase tracking-wider text-muted-foreground group-open:text-primary">
							Open
						</span>
					</summary>
					<div className="border-t border-border/70 p-3">
						{weight.placements.length > 0 ? (
							<div className="mb-3 flex flex-wrap gap-1.5">
								{weight.placements.slice(0, 8).map((placement) => (
									<Badge
										key={`${placement.place}-${placement.name}`}
										variant="secondary"
										className="text-[10px]"
									>
										{placement.place}. {shortName(placement.name)}
									</Badge>
								))}
							</div>
						) : null}
						<div className="space-y-2">
							{weight.matches.slice(0, 60).map((match) => (
								<MatchCard
									key={`${match.id ?? match.text}-${match.round ?? ""}-${match.bout_number ?? ""}`}
									match={match}
								/>
							))}
						</div>
						{weight.matches.length > 60 ? (
							<p className="mt-3 text-center text-xs text-muted-foreground">
								Showing the first 60 matches.
							</p>
						) : null}
					</div>
				</details>
			))}
		</div>
	);
}

function BracketsTab({
	type,
	id,
	tournament,
}: {
	type: EventTypeAlias;
	id: number;
	tournament: Parameters<typeof useBrackets>[2];
}) {
	const brackets = useBrackets(type, id, tournament);
	const [selected, setSelected] = useState<string | null>(null);
	const active =
		selected ??
		(brackets.data?.weights[0]?.weight_id
			? String(brackets.data.weights[0].weight_id)
			: null);
	const bracket = useBracket(type, id, active);

	if (brackets.isPending) return <LoadingBlock lines={5} />;
	if (brackets.isError || (brackets.data?.weights.length ?? 0) === 0) {
		return (
			<div className="rounded-2xl border border-dashed border-border p-6 text-center">
				<p className="font-display text-lg font-extrabold">
					Brackets are not published yet
				</p>
				<p className="mt-1 text-sm text-muted-foreground">
					Check back when the tournament builds them.
				</p>
			</div>
		);
	}

	return (
		<div>
			<div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto pb-1">
				{brackets.data.weights.map((weight) => (
					<button
						key={String(weight.weight_id)}
						type="button"
						onClick={() => setSelected(String(weight.weight_id))}
						className={
							active === String(weight.weight_id)
								? "shrink-0 rounded-full bg-primary px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wider text-primary-foreground"
								: "shrink-0 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground"
						}
					>
						{weight.weight_name}
					</button>
				))}
			</div>

			{bracket.isPending ? (
				<LoadingBlock lines={5} />
			) : bracket.isError || !bracket.data ? (
				<ErrorState message="Could not load this bracket." />
			) : bracket.data.source === "trackwrestling" ? (
				<div className="overflow-hidden rounded-2xl border border-border bg-white">
					<iframe
						title="TrackWrestling bracket"
						srcDoc={bracket.data.html}
						sandbox=""
						className="h-[70vh] w-full"
					/>
					<div className="border-t border-border bg-card p-3 text-center">
						<a
							href={bracket.data.url}
							target="_blank"
							rel="noreferrer"
							className="text-xs font-bold uppercase tracking-wider text-primary"
						>
							Open the original bracket
						</a>
					</div>
				</div>
			) : (
				<BracketView bouts={bracket.data.bracket.bouts} />
			)}
		</div>
	);
}

function BracketSideLine({ side }: { side: BracketSide | null }) {
	if (!side) {
		return <p className="text-xs text-muted-foreground">TBD</p>;
	}
	return (
		<p
			className={
				side.winner
					? "flex items-center justify-between gap-2 text-sm font-extrabold"
					: "flex items-center justify-between gap-2 text-sm text-muted-foreground"
			}
		>
			<span className="truncate">
				{side.seed ? (
					<span className="mr-1 text-[10px] text-muted-foreground">
						#{side.seed}
					</span>
				) : null}
				{side.name}
				{side.team ? (
					<span className="ml-1 text-[10px] text-muted-foreground">
						({side.team})
					</span>
				) : null}
			</span>
			<span className={side.winner ? "text-primary" : ""}>
				{side.score ?? ""}
			</span>
		</p>
	);
}

function BracketView({ bouts }: { bouts: BracketBout[] }) {
	const rounds = new Map<string, BracketBout[]>();
	for (const bout of bouts) {
		const round = bout.round ?? "Bracket";
		const group = rounds.get(round) ?? [];
		group.push(bout);
		rounds.set(round, group);
	}

	return (
		<div className="space-y-5">
			{[...rounds.entries()].map(([round, roundBouts]) => (
				<section key={round}>
					<h3 className="mb-2 font-display text-lg font-extrabold uppercase tracking-wide">
						{round}
					</h3>
					<div className="space-y-2">
						{roundBouts.map((bout) => (
							<Card key={bout.id} className="border-border/70 bg-card/60 p-3">
								<div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
									<span>
										{[
											bout.mat,
											bout.bout_number ? `Bout ${bout.bout_number}` : null,
										]
											.filter(Boolean)
											.join(" · ") || "Mat TBA"}
									</span>
									<span>{bout.result ?? bout.state ?? ""}</span>
								</div>
								<BracketSideLine side={bout.top} />
								<div className="my-1 border-t border-border/50" />
								<BracketSideLine side={bout.bottom} />
							</Card>
						))}
					</div>
				</section>
			))}
		</div>
	);
}

function LiveTab({
	type,
	id,
	tournament,
}: {
	type: EventTypeAlias;
	id: number;
	tournament: Parameters<typeof useMatches>[2];
}) {
	const matches = useMatches(type, id, tournament);

	if (matches.isPending) return <LoadingBlock lines={4} />;
	if (matches.isError || matches.data.length === 0) {
		return (
			<div className="rounded-2xl border border-dashed border-border p-6 text-center">
				<p className="font-display text-lg font-extrabold">
					No mat assignments
				</p>
				<p className="mt-1 text-sm text-muted-foreground">
					Mat assignments appear while the tournament is running.
				</p>
			</div>
		);
	}

	const byMat = new Map<number, typeof matches.data>();
	for (const assignment of matches.data) {
		const group = byMat.get(assignment.mat) ?? [];
		group.push(assignment);
		byMat.set(assignment.mat, group);
	}

	return (
		<div className="space-y-4">
			{[...byMat.entries()]
				.sort(([a], [b]) => a - b)
				.map(([mat, assignments]) => (
					<section key={mat}>
						<h3 className="mb-2 font-display text-lg font-extrabold uppercase tracking-wide">
							Mat {mat}
						</h3>
						<div className="space-y-2">
							{assignments.map((assignment) => (
								<Card
									key={`${assignment.mat}-${assignment.bout}-${assignment.wrestler1?.id ?? assignment.wrestler1?.name ?? ""}`}
									className="border-border/70 bg-card/60 p-3"
								>
									<div className="flex items-center justify-between gap-2">
										<p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
											{[assignment.round, assignment.weight_class]
												.filter(Boolean)
												.join(" · ")}
										</p>
										<MatchStatusBadge status={assignment.status} />
									</div>
									<p className="mt-2 text-sm font-bold">
										{assignment.wrestler1?.name ?? "TBD"}{" "}
										<span className="font-normal text-muted-foreground">
											vs
										</span>{" "}
										{assignment.wrestler2?.name ?? "TBD"}
									</p>
									<p className="mt-0.5 text-xs text-muted-foreground">
										{[
											assignment.wrestler1?.team.name,
											assignment.wrestler2?.team.name,
										]
											.filter(Boolean)
											.join(" vs ")}
										{assignment.bout ? ` · Bout ${assignment.bout}` : ""}
									</p>
								</Card>
							))}
						</div>
					</section>
				))}
		</div>
	);
}
