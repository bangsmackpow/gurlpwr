import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Search, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { ErrorState, PageTitle, SectionHeading } from "#/components/app-shell";
import { EventCard } from "#/components/event-card";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { apiGetWithMeta } from "#/lib/api-client";
import type { Tournament, TournamentSearchMeta } from "#/lib/opentw/types";

export const Route = createFileRoute("/search")({ component: SearchPage });

interface SearchState {
	query: string;
	team: string;
	state: string;
	start: string;
	end: string;
}

const emptySearch: SearchState = {
	query: "",
	team: "",
	state: "",
	start: "",
	end: "",
};

function SearchPage() {
	const [form, setForm] = useState<SearchState>(emptySearch);
	const [filters, setFilters] = useState<SearchState>(emptySearch);
	const [showFilters, setShowFilters] = useState(false);

	const results = useInfiniteQuery({
		queryKey: ["search", filters],
		initialPageParam: 0,
		queryFn: ({ pageParam }) =>
			apiGetWithMeta<Tournament[], TournamentSearchMeta>("/api/tournaments", {
				query: filters.query || undefined,
				team: filters.team || undefined,
				state: filters.state || undefined,
				start: filters.start || undefined,
				end: filters.end || undefined,
				page: pageParam,
			}),
		// TrackWrestling repeats one row between pages, so merge by identity.
		getNextPageParam: (lastPage) =>
			lastPage.meta?.hasMore ? (lastPage.meta.page ?? 0) + 1 : undefined,
		staleTime: 60_000,
	});

	const events = useMemo(() => {
		const seen = new Set<string>();
		const merged: Tournament[] = [];
		for (const page of results.data?.pages ?? []) {
			for (const tournament of page.data) {
				const key = `${tournament.event_type}:${tournament.id}`;
				if (seen.has(key)) continue;
				seen.add(key);
				merged.push(tournament);
			}
		}
		return merged;
	}, [results.data]);

	const total = results.data?.pages[0]?.meta?.total ?? null;

	const update = (key: keyof SearchState, value: string) => {
		setForm((current) => ({ ...current, [key]: value }));
	};

	const submit = (event: React.FormEvent) => {
		event.preventDefault();
		setFilters(form);
	};

	return (
		<div>
			<PageTitle
				eyebrow="Find events"
				title="Search the schedule"
				description="Search by tournament name, team, city, or state. Open an event to see entries, results, and brackets."
			/>

			<form onSubmit={submit} className="space-y-3">
				<div className="flex gap-2">
					<div className="relative flex-1">
						<Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
						<Input
							value={form.query}
							onChange={(event) => update("query", event.target.value)}
							placeholder="Tournament, team, or city"
							className="h-11 pl-9"
							autoComplete="off"
						/>
					</div>
					<Button
						type="button"
						variant="outline"
						size="icon"
						className="size-11 shrink-0"
						onClick={() => setShowFilters((value) => !value)}
						aria-label="Toggle filters"
					>
						<SlidersHorizontal className="size-4" />
					</Button>
					<Button
						type="submit"
						className="h-11 shrink-0 font-bold uppercase tracking-wider"
					>
						Search
					</Button>
				</div>

				{showFilters ? (
					<div className="grid grid-cols-2 gap-3 rounded-2xl border border-border/80 bg-card/60 p-4">
						<div className="space-y-1.5">
							<Label htmlFor="team">Team</Label>
							<Input
								id="team"
								value={form.team}
								onChange={(event) => update("team", event.target.value)}
								placeholder="East Valley"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="state">State</Label>
							<Input
								id="state"
								value={form.state}
								onChange={(event) => update("state", event.target.value)}
								placeholder="WA"
								maxLength={2}
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="start">From</Label>
							<Input
								id="start"
								type="date"
								value={form.start}
								onChange={(event) => update("start", event.target.value)}
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="end">To</Label>
							<Input
								id="end"
								type="date"
								value={form.end}
								onChange={(event) => update("end", event.target.value)}
							/>
						</div>
						<div className="col-span-2 flex justify-end">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => {
									setForm(emptySearch);
									setFilters(emptySearch);
								}}
							>
								Clear
							</Button>
						</div>
					</div>
				) : null}
			</form>

			<div className="mt-6">
				<SectionHeading
					title={
						filters.query || filters.team || filters.state
							? "Search results"
							: "Recent and upcoming events"
					}
					meta={
						events.length === 0
							? undefined
							: total && total > events.length
								? `${events.length} of ${total} events`
								: `${events.length} events`
					}
				/>

				{results.isPending ? (
					<div className="space-y-3">
						{Array.from({ length: 4 }, (_, index) => `event-${index}`).map(
							(key) => (
								<div
									key={key}
									className="h-24 animate-pulse rounded-2xl bg-muted"
								/>
							),
						)}
					</div>
				) : results.isError ? (
					<ErrorState
						message={
							results.error instanceof Error
								? results.error.message
								: "Could not search tournaments"
						}
						retry={() => void results.refetch()}
					/>
				) : events.length === 0 ? (
					<div className="rounded-2xl border border-dashed border-border p-8 text-center">
						<p className="font-display text-lg font-extrabold">
							No events found
						</p>
						<p className="mt-1 text-sm text-muted-foreground">
							Try the team name, a nearby city, or a state abbreviation.
						</p>
					</div>
				) : (
					<div className="space-y-3">
						{events.map((tournament) => (
							<EventCard
								key={`${tournament.event_type}:${tournament.id}`}
								tournament={tournament}
							/>
						))}

						{results.hasNextPage ? (
							<div className="pt-2">
								<Button
									type="button"
									variant="outline"
									className="w-full font-bold uppercase tracking-wider"
									disabled={results.isFetchingNextPage}
									onClick={() => void results.fetchNextPage()}
								>
									{results.isFetchingNextPage
										? "Loading more events…"
										: total
											? `Load 30 more of ${total}`
											: "Load 30 more events"}
								</Button>
							</div>
						) : null}
					</div>
				)}
			</div>
		</div>
	);
}
