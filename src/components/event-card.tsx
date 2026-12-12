import { Link } from "@tanstack/react-router";
import { CalendarDays, MapPin } from "lucide-react";
import { Badge } from "#/components/ui/badge";
import { Card, CardContent } from "#/components/ui/card";
import { divisionLabel, eventDateLabel, eventTypeLabel } from "#/lib/format";
import type { Tournament } from "#/lib/opentw/types";

export function EventCard({ tournament }: { tournament: Tournament }) {
	const division = divisionLabel(tournament);

	return (
		<Link
			to="/tournaments/$type/$id"
			params={{ type: tournament.event_type, id: String(tournament.id) }}
			className="block"
		>
			<Card className="overflow-hidden border-border/80 bg-card/80 transition hover:border-primary/40 hover:bg-card">
				<CardContent className="flex gap-4 p-4">
					<div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-background">
						{tournament.logo_url ? (
							<img
								src={tournament.logo_url}
								alt=""
								className="size-full object-contain p-1"
								loading="lazy"
							/>
						) : (
							<CalendarDays className="size-5 text-muted-foreground" />
						)}
					</div>
					<div className="min-w-0 flex-1">
						<div className="flex items-start justify-between gap-2">
							<h3 className="font-display text-base font-extrabold leading-tight">
								{tournament.name}
							</h3>
							<Badge
								variant="secondary"
								className="shrink-0 text-[10px] uppercase tracking-wider"
							>
								{eventTypeLabel(tournament.event_type)}
							</Badge>
						</div>
						{division ? (
							<p className="mt-1 text-xs font-medium capitalize text-primary/80">
								{division}
							</p>
						) : null}
						<p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
							<CalendarDays className="size-3.5" />
							{eventDateLabel(tournament)}
						</p>
						{tournament.venue_name || tournament.venue_city ? (
							<p className="mt-1 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
								<MapPin className="size-3.5 shrink-0" />
								<span className="truncate">
									{[
										tournament.venue_name,
										tournament.venue_city,
										tournament.venue_state,
									]
										.filter(Boolean)
										.join(" · ")}
								</span>
							</p>
						) : null}
					</div>
				</CardContent>
			</Card>
		</Link>
	);
}
