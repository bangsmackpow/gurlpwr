import { useQueries } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, BellOff, CalendarDays } from "lucide-react";
import { useMemo } from "react";
import { EmptyState, LoadingBlock } from "#/components/app-shell";
import { MatchCard } from "#/components/match-card";
import { EventStatusBadge } from "#/components/status-badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { fetchEventBundle } from "#/hooks/use-event-data";
import { apiGet } from "#/lib/api-client";
import {
	type FollowedWrestler,
	unfollowWrestler,
	useAppState,
} from "#/lib/app-store";
import {
	eventDateLabel,
	eventStatus,
	eventStatusLabel,
	formatRecord,
} from "#/lib/format";
import type { BracketResponse } from "#/lib/opentw/service";
import { summarizeWrestler } from "#/lib/summary";

export const Route = createFileRoute("/wrestlers/$key")({
	component: WrestlerPage,
});

function WrestlerPage() {
	const { key } = Route.useParams();
	const allFavorites = useAppState((state) => state.favorites);
	const favorites = useMemo(
		() => allFavorites.filter((favorite) => favorite.personKey === key),
		[allFavorites, key],
	);

	if (favorites.length === 0) {
		return (
			<div className="pt-8">
				<EmptyState
					title="Wrestler not found"
					description="This wrestler is no longer on your list. Find them in a tournament entry list to follow them again."
					action={
						<Button asChild>
							<Link to="/search">Find a tournament</Link>
						</Button>
					}
				/>
			</div>
		);
	}

	return <WrestlerDetail favorites={favorites} />;
}

function WrestlerDetail({ favorites }: { favorites: FollowedWrestler[] }) {
	const events = useMemo(() => {
		const map = new Map<
			string,
			{ type: FollowedWrestler["tournamentType"]; id: number }
		>();
		for (const favorite of favorites) {
			map.set(`${favorite.tournamentType}:${favorite.tournamentId}`, {
				type: favorite.tournamentType,
				id: favorite.tournamentId,
			});
		}
		return [...map.values()];
	}, [favorites]);

	const bundles = useQueries({
		queries: events.map((event) => ({
			queryKey: ["event-bundle", event.type, event.id],
			queryFn: () => fetchEventBundle(event.type, event.id),
			staleTime: 60_000,
		})),
	});

	const bundleByKey = new Map(
		events.map((event, index) => [`${event.type}:${event.id}`, bundles[index]]),
	);

	const bracketQueries = useQueries({
		queries: favorites.map((favorite) => {
			const bundle = bundleByKey.get(
				`${favorite.tournamentType}:${favorite.tournamentId}`,
			);
			const weight = bundle?.data?.brackets.weights.find(
				(entry) =>
					entry.weight_name === favorite.weightClass ||
					String(entry.weight_id) === favorite.weightClass,
			);
			return {
				queryKey: [
					"bracket",
					favorite.tournamentType,
					favorite.tournamentId,
					weight ? String(weight.weight_id) : null,
				],
				queryFn: () =>
					apiGet<BracketResponse>(
						`/api/tournaments/${favorite.tournamentType}/${favorite.tournamentId}/brackets/${weight?.weight_id}`,
					),
				enabled: Boolean(weight),
				staleTime: 60_000,
			};
		}),
	});

	const rows = favorites.map((favorite, index) => {
		const bundle = bundleByKey.get(
			`${favorite.tournamentType}:${favorite.tournamentId}`,
		);
		const bracket = bracketQueries[index]?.data;
		const bracketSheet =
			bracket?.source === "flowrestling" ? bracket.bracket : null;
		const summary = bundle?.data
			? summarizeWrestler(favorite, bundle.data, bracketSheet, null)
			: null;
		return { favorite, bundle: bundle?.data, summary };
	});

	const wins = rows.reduce((total, row) => total + (row.summary?.wins ?? 0), 0);
	const losses = rows.reduce(
		(total, row) => total + (row.summary?.losses ?? 0),
		0,
	);

	const ordered = [...rows].sort((a, b) => {
		const aDate = a.favorite.eventStartDate ?? "";
		const bDate = b.favorite.eventStartDate ?? "";
		return bDate.localeCompare(aDate);
	});

	const nextRow = [...rows]
		.filter((row) => row.summary?.next)
		.sort((a, b) => {
			const aStatus = a.bundle
				? eventStatus(a.bundle.info.start_date, a.bundle.info.end_date)
				: "completed";
			const bStatus = b.bundle
				? eventStatus(b.bundle.info.start_date, b.bundle.info.end_date)
				: "completed";
			const rank = (status: string) =>
				status === "live" ? 0 : status === "upcoming" ? 1 : 2;
			return rank(aStatus) - rank(bStatus);
		})[0];

	const next = nextRow?.summary?.next;
	const name = favorites[0].name;
	const team = favorites[0].team;
	const weights = [
		...new Set(
			favorites.map((favorite) => favorite.weightClass).filter(Boolean),
		),
	];

	return (
		<div>
			<Link
				to="/"
				className="mb-4 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground"
			>
				<ArrowLeft className="size-3.5" /> My guys
			</Link>

			<div className="mb-5">
				<p className="mb-1 text-[11px] font-extrabold uppercase tracking-[0.22em] text-primary">
					Wrestler
				</p>
				<div className="flex items-start justify-between gap-3">
					<div>
						<h1 className="font-display text-4xl font-extrabold leading-none">
							{name}
						</h1>
						<p className="mt-1 text-sm text-muted-foreground">
							{[team, weights.length > 0 ? `${weights.join(", ")} lb` : null]
								.filter(Boolean)
								.join(" · ")}
						</p>
					</div>
					<div className="text-right">
						<p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
							Record
						</p>
						<p className="font-display text-2xl font-extrabold leading-none">
							{formatRecord(wins, losses)}
						</p>
					</div>
				</div>
			</div>

			<Card className="mb-5 overflow-hidden border-border/80 bg-card/80 p-0">
				<div className="h-1 w-full bg-gradient-to-r from-primary via-primary/70 to-accent/70" />
				<div className="p-4">
					<p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
						Next match
					</p>
					{next ? (
						<>
							<p className="mt-1 font-display text-2xl font-extrabold leading-tight">
								{next.opponent ? `vs ${next.opponent}` : "Opponent TBD"}
							</p>
							<p className="mt-1 text-sm text-muted-foreground">
								{[
									next.opponentTeam,
									next.round,
									next.mat ? `Mat ${next.mat}` : null,
									next.bout ? `Bout ${next.bout}` : null,
									next.status,
								]
									.filter(Boolean)
									.join(" · ")}
							</p>
							{nextRow?.favorite ? (
								<Link
									to="/tournaments/$type/$id"
									params={{
										type: nextRow.favorite.tournamentType,
										id: String(nextRow.favorite.tournamentId),
									}}
									className="mt-2 inline-block text-xs font-bold uppercase tracking-wider text-primary"
								>
									{nextRow.bundle?.info.name ?? nextRow.favorite.tournamentName}
								</Link>
							) : null}
						</>
					) : (
						<p className="mt-1 text-sm text-muted-foreground">
							No upcoming match is published yet. Brackets and mat assignments
							appear when the event releases them.
						</p>
					)}
				</div>
			</Card>

			<div className="mb-3 flex items-center justify-between gap-2">
				<h2 className="font-display text-sm font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
					Match history
				</h2>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					className="gap-1.5 text-[11px] uppercase tracking-wider text-muted-foreground hover:text-destructive"
					onClick={() => {
						for (const favorite of favorites) {
							unfollowWrestler(
								favorite.personKey,
								favorite.tournamentType,
								favorite.tournamentId,
							);
						}
					}}
				>
					<BellOff className="size-3.5" /> Unfollow all
				</Button>
			</div>

			<div className="space-y-4">
				{ordered.map((row) => {
					const status = row.bundle
						? eventStatus(row.bundle.info.start_date, row.bundle.info.end_date)
						: eventStatus(
								row.favorite.eventStartDate,
								row.favorite.eventStartDate,
							);
					return (
						<Card
							key={`${row.favorite.tournamentType}:${row.favorite.tournamentId}`}
							className="border-border/80 bg-card/60 p-0"
						>
							<div className="flex items-start justify-between gap-3 p-4 pb-2">
								<Link
									to="/tournaments/$type/$id"
									params={{
										type: row.favorite.tournamentType,
										id: String(row.favorite.tournamentId),
									}}
									className="min-w-0 flex-1"
								>
									<p className="truncate font-display text-lg font-extrabold">
										{row.bundle?.info.name ?? row.favorite.tournamentName}
									</p>
									<p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
										<CalendarDays className="size-3.5" />
										{row.bundle
											? eventDateLabel(row.bundle.info)
											: row.favorite.eventStartDate}
										{row.favorite.weightClass
											? ` · ${row.favorite.weightClass} lb`
											: ""}
									</p>
								</Link>
								<EventStatusBadge
									status={status}
									label={eventStatusLabel(status)}
								/>
							</div>

							<div className="px-4 pb-4">
								{!row.bundle ? (
									<LoadingBlock lines={2} />
								) : row.summary && row.summary.matches.length > 0 ? (
									<div className="space-y-2">
										{row.summary.matches
											.slice()
											.reverse()
											.map((entry) => (
												<MatchCard
													key={`${entry.match.id ?? entry.match.text}-${entry.match.round ?? ""}`}
													match={entry.match}
													highlightName={name}
													highlightTeam={team}
												/>
											))}
									</div>
								) : (
									<p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
										No completed matches in this event yet.
										{row.summary?.next
											? ` Next: ${row.summary.next.opponent ?? "opponent TBD"}.`
											: ""}
									</p>
								)}
							</div>
						</Card>
					);
				})}
			</div>
		</div>
	);
}
