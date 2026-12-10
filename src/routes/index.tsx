import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { EmptyState, PageTitle } from "#/components/app-shell";
import { FollowedWrestlerCard } from "#/components/followed-wrestler-card";
import { Button } from "#/components/ui/button";
import type { FollowedWrestler } from "#/lib/app-store";
import { useAppState } from "#/lib/app-store";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
	const favorites = useAppState((state) => state.favorites);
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
		</div>
	);
}
