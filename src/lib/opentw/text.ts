export function collapseWhitespace(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

export function splitName(value: string): {
	first: string | null;
	last: string | null;
} {
	const trimmed = value.trim();
	if (!trimmed) return { first: null, last: null };
	const comma = trimmed.indexOf(",");
	if (comma === -1) return { first: null, last: trimmed };
	const last = trimmed.slice(0, comma).trim() || null;
	const first = trimmed.slice(comma + 1).trim() || null;
	return { first, last };
}

export function intOrNull(value: string | undefined | null): number | null {
	if (value === undefined || value === null || value === "") return null;
	const parsed = Number.parseInt(value, 10);
	return Number.isNaN(parsed) ? null : parsed;
}

export function floatOrNull(value: string | undefined | null): number | null {
	if (value === undefined || value === null || value === "") return null;
	const parsed = Number.parseFloat(value);
	return Number.isNaN(parsed) ? null : parsed;
}

export function boolOrNull(value: string | undefined | null): boolean | null {
	if (!value) return null;
	return ["yes", "y", "true", "1"].includes(value.trim().toLowerCase());
}

export function stripScripts(html: string): string {
	return html
		.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
		.replace(/\son\w+\s*=\s*(".*?"|'.*?'|[^\s>]+)/gi, "")
		.replace(/javascript:/gi, "");
}

export function teamsMatch(
	a: string | null | undefined,
	b: string | null | undefined,
): boolean {
	const left = normalizePerson(a ?? "");
	const right = normalizePerson(b ?? "");
	if (!left || !right) return true;
	return left === right || left.includes(right) || right.includes(left);
}

export function normalizePerson(value: string): string {
	return value
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

export function personKey(
	name: string,
	team?: string | null,
	first?: string | null,
	last?: string | null,
): string {
	const namePart = first && last ? `${first} ${last}` : name;
	return `${normalizePerson(namePart)}|${normalizePerson(team ?? "")}`;
}
