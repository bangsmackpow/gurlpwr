import type { EventTypeAlias } from "./types";

export interface EventTypeDefinition {
	id: number;
	path: string;
	alias: EventTypeAlias;
	label: string;
}

export const EVENT_TYPES: Record<EventTypeAlias, EventTypeDefinition> = {
	predefined: {
		id: 1,
		path: "predefinedtournaments",
		alias: "predefined",
		label: "Predefined",
	},
	open: {
		id: 2,
		path: "opentournaments",
		alias: "open",
		label: "Open",
	},
	team: {
		id: 3,
		path: "teamtournaments",
		alias: "team",
		label: "Team",
	},
	freestyle: {
		id: 4,
		path: "freestyletournaments",
		alias: "freestyle",
		label: "Freestyle",
	},
	season: {
		id: 5,
		path: "seasontournaments",
		alias: "season",
		label: "Season",
	},
	/**
	 * Not a TrackWrestling tournament type: FloWrestling-hosted events that never
	 * had a TrackWrestling id. `resolveFloEvent` short-circuits before any
	 * TrackWrestling request, so `path` is never used.
	 */
	flo: {
		id: 0,
		path: "",
		alias: "flo",
		label: "Flo",
	},
};

export const EVENT_TYPE_LIST = Object.values(EVENT_TYPES);

export function isEventTypeAlias(value: string): value is EventTypeAlias {
	return value in EVENT_TYPES;
}

export function eventTypeFromId(id: number): EventTypeDefinition | null {
	return EVENT_TYPE_LIST.find((type) => type.id === id) ?? null;
}

export function eventTypeFromAlias(alias: string): EventTypeDefinition | null {
	return isEventTypeAlias(alias) ? EVENT_TYPES[alias] : null;
}

export const CLASS_TYPES: EventTypeAlias[] = ["open", "freestyle"];
