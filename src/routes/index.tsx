import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarDays, Plus, Radar } from "lucide-react";
import { EmptyState, PageTitle } from "#/components/app-shell";
import { FollowedWrestlerCard } from "#/components/followed-wrestler-card";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { useDiscoveredEvents } from "#/hooks/use-event-data";
import type { FollowedWrestler } from "#/lib/app-store";
import { useAppState } from "#/lib/app-store";
import { eventTypeLabel } from "#/lib/format";
import { formatDateRange } from "#/lib/opentw/dates";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
	const favorites = useAppState((state) => state.favorites);
	const discovered = useDiscoveredEvents();
	const groups = new Map<string, FollowedWrestler[]>();
	for (const favorite of favorites) {
		const group = groups.get(favorite.personKey) ?? [];
		group.push(favorite);
		groups.set(favorite.personKey, group);
	}

	return (
		<div>
			<PageTitle
				eyebrow="My guys"
				title="Match day, handled."
				description="Follow a wrestler once. See the next opponent, mat, bout, and every result without digging through brackets."
				action={
					<Button
						asChild
						size="sm"
						className="h-9 gap-1.5 font-bold uppercase tracking-wider"
					>
						<Link to="/search">
							<Plus className="size-4" />
							Add
						</Link>
					</Button>
				}
			/>

			{favorites.length === 0 ? (
				<EmptyState
					title="No wrestlers followed yet"
					description="Find a tournament, open its entry list, and tap Follow next to your wrestler."
					action={
						<Button asChild>
							<Link to="/search">Find a tournament</Link>
						</Button>
					}
				/>
			) : (
				<div className="space-y-4">
					{[...groups.entries()].map(([personKey, group]) => (
						<FollowedWrestlerCard
							key={personKey}
							personKey={personKey}
							favorites={group}
						/>
					))}
				</div>
			)}

			{discovered.data && discovered.data.length > 0 ? (
				<section className="mt-8">
					<div className="mb-3 flex items-center gap-2">
						<Radar className="size-4 text-primary" />
						<h2 className="font-display text-sm font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
							Found by watch teams
						</h2>
						<span className="ml-auto text-xs text-muted-foreground">
							{discovered.data.length}
						</span>
					</div>
					<div className="space-y-2">
						{discovered.data.slice(0, 8).map((event) => (
							<Link
								key={event.eventKey}
								to="/tournaments/$type/$id"
								params={{
									type: event.tournamentType,
									id: event.tournamentId,
								}}
								className="block"
							>
								<Card className="border-border/70 bg-card/50 p-3 transition hover:border-primary/40">
									<div className="flex items-start justify-between gap-2">
										<div className="min-w-0">
											<p className="truncate text-sm font-bold">{event.name}</p>
											<p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
												<CalendarDays className="size-3.5" />
												{formatDateRange(event.startDate, event.endDate)}
											</p>
										</div>
										<Badge
											variant="secondary"
											className="shrink-0 text-[10px] uppercase tracking-wider"
										>
											{eventTypeLabel(event.tournamentType)}
										</Badge>
									</div>
								</Card>
							</Link>
						))}
					</div>
				</section>
			) : null}
		</div>
	);
}
