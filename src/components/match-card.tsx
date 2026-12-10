import { Badge } from "#/components/ui/badge";
import { Card } from "#/components/ui/card";
import { matchOutcome, matchResultLabel, matchRoundLabel } from "#/lib/format";
import type { MatchResult } from "#/lib/opentw/types";
import { cn } from "#/lib/utils";

export function MatchCard({
	match,
	highlightName,
	highlightTeam,
}: {
	match: MatchResult;
	highlightName?: string;
	highlightTeam?: string | null;
}) {
	const outcome = highlightName
		? matchOutcome(match, highlightName, highlightTeam)
		: null;
	const winner = match.winner;
	const loser = match.loser;

	return (
		<Card
			className={cn(
				"border-border/70 bg-card/60 p-0",
				outcome === "W" && "border-emerald-500/25",
				outcome === "L" && "border-rose-500/25",
			)}
		>
			<div className="flex items-start gap-3 p-3">
				{outcome ? (
					<div
						className={cn(
							"grid size-8 shrink-0 place-items-center rounded-lg text-xs font-extrabold",
							outcome === "W"
								? "bg-emerald-500/15 text-emerald-400"
								: "bg-rose-500/15 text-rose-400",
						)}
					>
						{outcome}
					</div>
				) : null}
				<div className="min-w-0 flex-1">
					<div className="flex items-start justify-between gap-2">
						<p className="text-sm font-bold leading-tight">
							{winner?.name ?? "Unknown"}{" "}
							<span className="font-normal text-muted-foreground">over</span>{" "}
							{loser?.name ?? "Unknown"}
						</p>
						<Badge
							variant="outline"
							className="shrink-0 text-[10px] uppercase tracking-wider"
						>
							{matchResultLabel(match) || match.win_type || "Result"}
						</Badge>
					</div>
					<p className="mt-1 text-xs text-muted-foreground">
						{[matchRoundLabel(match), winner?.team, loser?.team]
							.filter(Boolean)
							.join(" · ")}
					</p>
					{match.text &&
					match.text !== `${winner?.name} over ${loser?.name}` ? (
						<p className="mt-1 line-clamp-1 text-[11px] text-muted-foreground/70">
							{match.text}
						</p>
					) : null}
				</div>
			</div>
		</Card>
	);
}
