import { BellPlus, BellRing } from "lucide-react";
import { Button } from "#/components/ui/button";
import {
	followWrestler,
	isFollowing,
	unfollowWrestler,
	useAppState,
} from "#/lib/app-store";
import { personKey } from "#/lib/opentw/text";
import type { Participant, Tournament } from "#/lib/opentw/types";

export function FollowButton({
	tournament,
	participant,
}: {
	tournament: Tournament;
	participant: Participant;
}) {
	const favorites = useAppState((state) => state.favorites);
	const key = personKey(
		participant.name,
		participant.team,
		participant.first_name,
		participant.last_name,
	);
	const following = favorites.some(
		(favorite) =>
			favorite.personKey === key &&
			favorite.tournamentType === tournament.event_type &&
			favorite.tournamentId === tournament.id,
	);

	const toggle = () => {
		if (following) {
			unfollowWrestler(key, tournament.event_type, tournament.id);
			return;
		}
		followWrestler({
			personKey: key,
			name: participant.name,
			team: participant.team,
			tournamentType: tournament.event_type,
			tournamentId: tournament.id,
			tournamentName: tournament.name,
			eventStartDate: tournament.start_date,
			wrestlerId: participant.id === null ? null : String(participant.id),
			weightClass: participant.weight_class,
			division: participant.division,
		});
	};

	return (
		<Button
			type="button"
			size="sm"
			variant={following ? "secondary" : "outline"}
			className="h-8 shrink-0 gap-1.5 px-2.5 text-[11px] font-bold uppercase tracking-wider"
			onClick={(event) => {
				event.preventDefault();
				event.stopPropagation();
				toggle();
			}}
		>
			{following ? (
				<BellRing className="size-3.5 text-primary" />
			) : (
				<BellPlus className="size-3.5" />
			)}
			{following ? "Following" : "Follow"}
		</Button>
	);
}

export function FollowButtonForEvent({
	tournament,
	name,
	team,
	wrestlerId,
	weightClass,
	division,
}: {
	tournament: Tournament;
	name: string;
	team: string | null;
	wrestlerId: string | null;
	weightClass: string | null;
	division: string | null;
}) {
	const favorites = useAppState((state) => state.favorites);
	const key = personKey(name, team);
	const following = favorites.some(
		(favorite) =>
			favorite.personKey === key &&
			favorite.tournamentType === tournament.event_type &&
			favorite.tournamentId === tournament.id,
	);

	return (
		<Button
			type="button"
			size="sm"
			variant={following ? "secondary" : "outline"}
			className="h-8 shrink-0 gap-1.5 px-2.5 text-[11px] font-bold uppercase tracking-wider"
			onClick={() => {
				if (following) {
					unfollowWrestler(key, tournament.event_type, tournament.id);
					return;
				}
				followWrestler({
					personKey: key,
					name,
					team,
					tournamentType: tournament.event_type,
					tournamentId: tournament.id,
					tournamentName: tournament.name,
					eventStartDate: tournament.start_date,
					wrestlerId,
					weightClass,
					division,
				});
			}}
		>
			{following ? (
				<BellRing className="size-3.5 text-primary" />
			) : (
				<BellPlus className="size-3.5" />
			)}
			{following ? "Following" : "Follow"}
		</Button>
	);
}

export function isPersonFollowing(
	name: string,
	team: string | null,
	type: string,
	id: number,
): boolean {
	return isFollowing(personKey(name, team), type as never, id);
}
