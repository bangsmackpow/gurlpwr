const MONTH_DAY_YEAR = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const MONTH_DAY = /^(\d{1,2})\/(\d{1,2})$/;

function isoDate(year: number, month: number, day: number): string | null {
	const date = new Date(Date.UTC(year, month - 1, day));
	if (
		date.getUTCFullYear() !== year ||
		date.getUTCMonth() !== month - 1 ||
		date.getUTCDate() !== day
	) {
		return null;
	}
	return date.toISOString().slice(0, 10);
}

/**
 * TrackWrestling writes date ranges in two shapes:
 *   03/19/2026 - 03/21/2026
 *   03/19 - 03/21/2026
 * The second borrows the year from the end date.
 */
export function parseDateRange(value: string): {
	start: string | null;
	end: string | null;
} {
	const parts = value
		.split(" - ")
		.map((part) => part.trim())
		.filter(Boolean);

	if (parts.length === 0) return { start: null, end: null };

	let startText = parts[0] ?? null;
	const endText = parts[1] ?? null;

	if (endText) {
		const endYear = endText.split("/").at(-1);
		if (startText && MONTH_DAY.test(startText) && endYear) {
			startText = `${startText}/${endYear}`;
		}
	}

	const parse = (text: string | null): string | null => {
		if (!text) return null;
		const match = MONTH_DAY_YEAR.exec(text);
		if (!match) return null;
		return isoDate(Number(match[3]), Number(match[1]), Number(match[2]));
	};

	let start = parse(startText);
	const end = parse(endText);

	if (start && end && start > end) {
		const year = Number(start.slice(0, 4)) - 1;
		start = isoDate(
			year,
			Number(start.slice(5, 7)),
			Number(start.slice(8, 10)),
		);
	}

	return { start, end };
}

export interface VenueAddress {
	name: string | null;
	street: string | null;
	city: string | null;
	state: string | null;
	zip: string | null;
}

/**
 * Address blocks are:
 *   Venue name
 *   123 Main St
 *   City, ST 12345
 * Any line may be missing.
 */
export function parseVenueAddress(value: string): VenueAddress {
	const lines = value
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);

	const name = lines.shift() ?? null;
	let city: string | null = null;
	let state: string | null = null;
	let zip: string | null = null;
	let street: string | null = null;

	const last = lines.at(-1);
	if (last?.includes(",")) {
		const comma = last.lastIndexOf(",");
		city = last.slice(0, comma).trim() || null;
		const stateZip = last
			.slice(comma + 1)
			.trim()
			.split(/\s+/);
		state = stateZip[0] || null;
		zip = stateZip[1] || null;
		lines.pop();
	}

	street = lines.join(", ") || null;
	return { name, street, city, state, zip };
}

export function todayIso(): string {
	return new Date().toISOString().slice(0, 10);
}

export function addDaysIso(days: number): string {
	const date = new Date();
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}

export function formatShortDate(value: string | null): string {
	if (!value) return "";
	const date = new Date(`${value}T12:00:00Z`);
	if (Number.isNaN(date.getTime())) return value;
	return new Intl.DateTimeFormat("en-US", {
		month: "short",
		day: "numeric",
		year: "numeric",
	}).format(date);
}

export function formatDateRange(
	start: string | null,
	end: string | null,
): string {
	if (!start && !end) return "Date TBA";
	if (!start) return formatShortDate(end);
	if (!end || start === end) return formatShortDate(start);
	return `${formatShortDate(start)} – ${formatShortDate(end)}`;
}
