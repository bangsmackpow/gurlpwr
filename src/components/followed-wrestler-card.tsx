import { Link } from "@tanstack/react-router";
import { ArrowRight, BellOff, CalendarDays, Swords } from "lucide-react";
import { EventStatusBadge } from "#/components/status-badge";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { useBracket, useEventBundle } from "#/hooks/use-event-data";
import { type FollowedWrestler, unfollowWrestler } from "#/lib/app-store";
import {
	eventDateLabel,
	eventStatus,
	eventStatusLabel,
	formatRecord,
	matchResultLabel,
	shortName,
} from "#/lib/format";
import { opponentLabel, summarizeWrestler } from "#/lib/summary";
import { cn } from "#/lib/utils";

export function primaryFavorite(
	favorites: FollowedWrestler[],
): FollowedWrestler {
	const rank = (favorite: FollowedWrestler) => {
		const status = eventStatus(
			favorite.eventStartDate,
			favorite.eventStartDate,
		);
		if (status === "live") return 0;
		if (status === "upcoming") return 1;
		return 2;
	};
	return [...favorites].sort((a, b) => {
		const rankDiff = rank(a) - rank(b);
		if (rankDiff !== 0) return rankDiff;
		const aDate = a.eventStartDate ?? "";
		const bDate = b.eventStartDate ?? "";
		return rank(a) === 2
			? bDate.localeCompare(aDate)
			: aDate.localeCompare(bDate);
	})[0];
}

export function FollowedWrestlerCard({
	personKey,
	favorites,
}: {
	personKey: string;
	favorites: FollowedWrestler[];
}) {
	const favorite = primaryFavorite(favorites);
	const bundle = useEventBundle(favorite.tournamentType, favorite.tournamentId);
	const tournament = bundle.data?.info;
	const status = eventStatus(
		tournament?.start_date ?? favorite.eventStartDate,
		tournament?.end_date ?? favorite.eventStartDate,
	);

	const weight = bundle.data?.brackets.weights.find(
		(entry) =>
			entry.weight_name === favorite.weightClass ||
			String(entry.weight_id) === favorite.weightClass,
	);
	const bracket = useBracket(
		favorite.tournamentType,
		favorite.tournamentId,
		weight ? String(weight.weight_id) : null,
	);

	const flowBracket =
		bracket.data?.source === "flowrestling" ? bracket.data.bracket : null;
	const summary = bundle.data
		? summarizeWrestler(favorite, bundle.data, flowBracket, null)
		: null;

	const next = summary?.next;
	const last = summary?.last;
	const hasLiveNext = Boolean(
		next && ["in_progress", "on_deck", "in_hole"].includes(next.status ?? ""),
	);

	return (
		<Card className="overflow-hidden border-border/80 bg-card/80 p-0">
			<div className="h-1 w-full bg-gradient-to-r from-primary via-primary/70 to-accent/70" />
			<div className="p-4">
				<div className="flex items-start justify-between gap-3">
					<Link
						to="/wrestlers/$key"
						params={{ key: personKey }}
						className="min-w-0 flex-1"
					>
						<div className="flex items-center gap-2">
							<h3 className="truncate font-display text-2xl font-extrabold leading-none">
								{favorite.name}
							</h3>
							{favorites.length > 1 ? (
								<Badge
									variant="secondary"
									className="text-[10px] uppercase tracking-wider"
								>
									{favorites.length} events
								</Badge>
							) : null}
						</div>
						<p className="mt-1 truncate text-xs text-muted-foreground">
							{[
								favorite.team,
								favorite.weightClass ? `${favorite.weightClass} lb` : null,
							]
								.filter(Boolean)
								.join(" · ")}
						</p>
					</Link>
					<EventStatusBadge status={status} label={eventStatusLabel(status)} />
				</div>

				<Link
					to="/tournaments/$type/$id"
					params={{
						type: favorite.tournamentType,
						id: String(favorite.tournamentId),
					}}
					className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
				>
					<CalendarDays className="size-3.5" />
					<span className="truncate">
						{tournament?.name ?? favorite.tournamentName}
					</span>
					<span className="shrink-0 text-muted-foreground/60">
						{tournament ? eventDateLabel(tournament) : favorite.eventStartDate}
					</span>
				</Link>

				{bundle.isPending ? (
					<div className="mt-4 space-y-2">
						<div className="h-12 animate-pulse rounded-xl bg-muted" />
						<div className="h-10 animate-pulse rounded-xl bg-muted" />
					</div>
				) : bundle.isError ? (
					<p className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
						Could not load this event right now.
					</p>
				) : (
					<>
						<div
							className={cn(
								"mt-4 rounded-xl border p-3",
								hasLiveNext
									? "border-primary/40 bg-primary/10"
									: "border-border/70 bg-background/40",
							)}
						>
							<div className="flex items-center justify-between gap-2">
								<p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
									{hasLiveNext ? "On the mat now" : "Next up"}
								</p>
								{next?.status ? (
									<Badge
										variant="outline"
										className="text-[10px] uppercase tracking-wider"
									>
										{next.status.replace("_", " ")}
									</Badge>
								) : null}
							</div>
							{next ? (
								<>
									<p className="mt-1 font-display text-lg font-extrabold leading-tight">
										{next.opponent ? `vs ${next.opponent}` : "Opponent TBD"}
									</p>
									<p className="mt-0.5 text-xs text-muted-foreground">
										{[
											next.opponentTeam,
											next.round,
											next.mat ? `Mat ${next.mat}` : null,
											next.bout ? `Bout ${next.bout}` : null,
										]
											.filter(Boolean)
											.join(" · ")}
									</p>
								</>
							) : (
								<p className="mt-1 text-sm text-muted-foreground">
									{status === "completed"
										? "Event complete."
										: "Bracket and mat assignment have not been published yet."}
								</p>
							)}
						</div>

						<div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/40 p-3">
							<div className="flex min-w-0 items-center gap-2">
								<Swords className="size-4 shrink-0 text-muted-foreground" />
								<div className="min-w-0">
									<p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
										Last match
									</p>
									{last ? (
										<p className="truncate text-sm">
											<span
												className={cn(
													"mr-1 font-extrabold",
													last.outcome === "W"
														? "text-emerald-400"
														: "text-rose-400",
												)}
											>
												{last.outcome}
											</span>{" "}
											vs {shortName(opponentLabel(last))} ·{" "}
											{matchResultLabel(last.match)}
										</p>
									) : (
										<p className="text-sm text-muted-foreground">
											No completed matches yet.
										</p>
									)}
								</div>
							</div>
							<div className="shrink-0 text-right">
								<p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
									Record
								</p>
								<p className="font-display text-lg font-extrabold leading-none">
									{summary ? formatRecord(summary.wins, summary.losses) : "—"}
								</p>
							</div>
						</div>
					</>
				)}

				<div className="mt-3 flex items-center justify-between gap-2">
					<Link
						to="/wrestlers/$key"
						params={{ key: personKey }}
						className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-primary"
					>
						Full match history <ArrowRight className="size-3.5" />
					</Link>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						className="h-8 gap-1.5 px-2 text-[11px] uppercase tracking-wider text-muted-foreground hover:text-destructive"
						onClick={() =>
							unfollowWrestler(
								favorite.personKey,
								favorite.tournamentType,
								favorite.tournamentId,
							)
						}
					>
						<BellOff className="size-3.5" />
						Unfollow
					</Button>
				</div>
			</div>
		</Card>
	);
}
