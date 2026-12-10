import { Badge } from "#/components/ui/badge";
import type { EventStatus } from "#/lib/format";
import type { MatchStatus } from "#/lib/opentw/types";
import { cn } from "#/lib/utils";

const eventStyles: Record<EventStatus, string> = {
	upcoming: "border-sky-400/30 bg-sky-400/10 text-sky-300",
	live: "border-primary/40 bg-primary/15 text-primary",
	completed: "border-border bg-muted/50 text-muted-foreground",
};

export function EventStatusBadge({
	status,
	label,
}: {
	status: EventStatus;
	label: string;
}) {
	return (
		<Badge
			variant="outline"
			className={cn("uppercase tracking-wider", eventStyles[status])}
		>
			{status === "live" ? (
				<span className="mr-1 inline-block size-1.5 animate-pulse rounded-full bg-primary" />
			) : null}
			{label}
		</Badge>
	);
}

const matchStyles: Record<MatchStatus, string> = {
	in_progress: "border-primary/40 bg-primary/15 text-primary",
	on_deck: "border-amber-400/40 bg-amber-400/10 text-amber-300",
	in_hole: "border-border bg-muted/50 text-muted-foreground",
};

const matchLabels: Record<MatchStatus, string> = {
	in_progress: "On the mat",
	on_deck: "On deck",
	in_hole: "In the hole",
};

export function MatchStatusBadge({ status }: { status: MatchStatus }) {
	return (
		<Badge
			variant="outline"
			className={cn("uppercase tracking-wider", matchStyles[status])}
		>
			{status === "in_progress" ? (
				<span className="mr-1 inline-block size-1.5 animate-pulse rounded-full bg-primary" />
			) : null}
			{matchLabels[status]}
		</Badge>
	);
}
