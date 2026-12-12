import { UpstreamError } from "./errors";
import { EVENT_TYPES } from "./event-types";
import type { EventTypeAlias } from "./types";

const TW_BASE = "https://www.trackwrestling.com";
const FLO_API = "https://www.flowrestling.org/api/flowrestling";
const FLO_EVENT = "https://www.flowrestling.org/events";

export const USER_AGENT =
	"gurlpwr/0.1 (+https://github.com/bangsmackpow/gurlpwr)";

const TW_MIN_INTERVAL = 500;
const FLO_MIN_INTERVAL = 150;
const SESSION_TTL = 15 * 60 * 1000;
const REQUEST_TIMEOUT = 20_000;

interface TwSession {
	cookie: string;
	expires: number;
	floEventId: string | null;
}

const sessions = new Map<string, TwSession>();
let twNextAt = 0;
let floNextAt = 0;

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function throttle(kind: "tw" | "flo"): Promise<void> {
	const now = Date.now();
	const next = kind === "tw" ? twNextAt : floNextAt;
	const interval = kind === "tw" ? TW_MIN_INTERVAL : FLO_MIN_INTERVAL;
	const wait = Math.max(0, next - now);
	if (kind === "tw") twNextAt = Math.max(now, next) + interval;
	else floNextAt = Math.max(now, next) + interval;
	if (wait > 0) await sleep(wait);
}

function setCookieHeaders(headers: Headers): string[] {
	const withGetter = headers as Headers & { getSetCookie?: () => string[] };
	if (typeof withGetter.getSetCookie === "function") {
		return withGetter.getSetCookie();
	}
	const raw = headers.get("set-cookie");
	if (!raw) return [];
	return raw.split(/,(?=\s*[^;=,\s]+=)/g);
}

function cookieHeader(headers: Headers): string {
	return setCookieHeaders(headers)
		.map((value) => value.split(";", 1)[0]?.trim())
		.filter(Boolean)
		.join("; ");
}

export function trackWrestlingUrl(path: string): string {
	return `${TW_BASE}/${path.replace(/^\/+/, "")}`;
}

export function flowrestlingEventUrl(eventId: string): string {
	return `${FLO_EVENT}/${eventId}`;
}

function withCommonParams(params: Record<string, string | number | undefined>) {
	const url = new URLSearchParams();
	url.set("TIM", Date.now().toString());
	url.set("twSessionId", "zyxwvutsrq");
	for (const [key, value] of Object.entries(params)) {
		if (value !== undefined && value !== null && value !== "") {
			url.set(key, String(value));
		}
	}
	return url;
}

function sessionKey(
	type: EventTypeAlias,
	tournamentId: number | string,
): string {
	return `${type}:${tournamentId}`;
}

/**
 * TrackWrestling tournament pages require a viewer "login" that sets a cookie.
 * The same request tells us whether the tournament has been handed to FloWrestling.
 */
async function openSession(
	type: EventTypeAlias,
	tournamentId: number | string,
): Promise<TwSession> {
	const key = sessionKey(type, tournamentId);
	const existing = sessions.get(key);
	if (existing && existing.expires > Date.now()) return existing;

	await throttle("tw");
	const params = withCommonParams({
		tournamentId,
		userType: "viewer",
		userName: "",
		password: "",
	});
	const url = `${TW_BASE}/${EVENT_TYPES[type].path}/VerifyPassword.jsp?${params}`;

	let response: Response;
	try {
		response = await fetch(url, {
			redirect: "manual",
			headers: { "user-agent": USER_AGENT },
			signal: AbortSignal.timeout(REQUEST_TIMEOUT),
		});
	} catch (error) {
		throw new UpstreamError(
			`Could not reach TrackWrestling (${error instanceof Error ? error.name : "network error"})`,
			502,
		);
	}

	if (response.status >= 400) {
		throw new UpstreamError(
			`TrackWrestling returned HTTP ${response.status} for VerifyPassword.jsp`,
			response.status === 404 ? 404 : response.status >= 500 ? 502 : 503,
		);
	}

	const location = response.headers.get("location") ?? "";
	let floEventId: string | null = null;
	if (location.includes("flowrestling.org")) {
		const match = location.match(/\/events\/(\d+)/);
		if (!match) {
			throw new UpstreamError(
				"TrackWrestling now sends this tournament to FloWrestling, which has no page for it",
				404,
			);
		}
		floEventId = match[1];
	}

	const session: TwSession = {
		cookie: cookieHeader(response.headers),
		expires: Date.now() + SESSION_TTL,
		floEventId,
	};
	sessions.set(key, session);
	return session;
}

export async function flowrestlingEventId(
	type: EventTypeAlias,
	tournamentId: number | string,
): Promise<string | null> {
	const session = await openSession(type, tournamentId);
	return session.floEventId;
}

export async function fetchTrackWrestling(
	path: string,
	params: Record<string, string | number | undefined> = {},
	session?: { type: EventTypeAlias; tournamentId: number | string },
): Promise<string> {
	let cookie = "";
	if (session) {
		cookie = (await openSession(session.type, session.tournamentId)).cookie;
	}

	const request = async (sessionCookie: string): Promise<Response> => {
		await throttle("tw");
		const query = withCommonParams(params);
		const headers: Record<string, string> = { "user-agent": USER_AGENT };
		if (sessionCookie) headers.cookie = sessionCookie;
		return fetch(`${TW_BASE}/${path.replace(/^\/+/, "")}?${query}`, {
			headers,
			redirect: "manual",
			signal: AbortSignal.timeout(REQUEST_TIMEOUT),
		});
	};

	let response: Response;
	try {
		response = await request(cookie);
		if (
			session &&
			[301, 302, 303, 307, 308].includes(response.status) &&
			cookie
		) {
			sessions.delete(sessionKey(session.type, session.tournamentId));
			cookie = (await openSession(session.type, session.tournamentId)).cookie;
			response = await request(cookie);
		}
	} catch (error) {
		if (error instanceof UpstreamError) throw error;
		throw new UpstreamError(
			`Could not reach TrackWrestling (${error instanceof Error ? error.name : "network error"})`,
			502,
		);
	}

	if (response.status !== 200) {
		if (response.status === 404) {
			throw new UpstreamError(`TrackWrestling page not found: ${path}`, 404);
		}
		if ([403, 406, 429].includes(response.status)) {
			throw new UpstreamError(
				"TrackWrestling is refusing requests (rate limited); back off and retry later",
				503,
			);
		}
		throw new UpstreamError(
			`TrackWrestling returned HTTP ${response.status} for ${path}`,
			502,
		);
	}

	return response.text();
}

async function fetchFloPage(
	path: string,
	headers: Record<string, string>,
): Promise<string> {
	await throttle("flo");
	const url = `https://www.flowrestling.org/${path.replace(/^\/+/, "")}`;
	let response: Response;
	try {
		response = await fetch(url, {
			headers: { ...headers, "user-agent": USER_AGENT },
			signal: AbortSignal.timeout(REQUEST_TIMEOUT),
		});
	} catch (error) {
		throw new UpstreamError(
			`Could not reach FloWrestling (${error instanceof Error ? error.name : "network error"})`,
			502,
		);
	}

	if (response.status !== 200) {
		throw new UpstreamError(
			`FloWrestling returned HTTP ${response.status} for ${path}`,
			response.status === 404
				? 404
				: [403, 406, 429].includes(response.status)
					? 503
					: 502,
		);
	}
	return response.text();
}

export function fetchFloHtml(path: string): Promise<string> {
	return fetchFloPage(path, {
		accept: "text/html,application/xhtml+xml",
	});
}

/**
 * Flo's Next.js pages stream a React Server Component payload. Requesting it
 * directly returns plain flight text whose embedded JSON is easier to parse
 * than the escaped copy inside the HTML document.
 */
export function fetchFloRsc(path: string): Promise<string> {
	return fetchFloPage(path, {
		accept: "text/x-component",
		rsc: "1",
	});
}

const FLO_EXPERIENCES = "https://api.flowrestling.org/api/experiences/web";

/**
 * Flo's page-layout API. Its `event-hub/<id>/results` response carries the dual
 * meet cards that never appear in the brackets payload.
 */
export async function fetchFloExperiences<T>(
	path: string,
	params: Record<string, string | number | undefined> = {},
): Promise<T> {
	await throttle("flo");
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value !== undefined && value !== null && value !== "") {
			query.set(key, String(value));
		}
	}
	const suffix = query.size > 0 ? `?${query}` : "";
	const url = `${FLO_EXPERIENCES}/${path.replace(/^\/+/, "")}${suffix}`;

	let response: Response;
	try {
		response = await fetch(url, {
			headers: {
				accept: "application/json",
				"user-agent": USER_AGENT,
				origin: "https://www.flowrestling.org",
				referer: "https://www.flowrestling.org/",
			},
			signal: AbortSignal.timeout(REQUEST_TIMEOUT),
		});
	} catch (error) {
		throw new UpstreamError(
			`Could not reach FloWrestling (${error instanceof Error ? error.name : "network error"})`,
			502,
		);
	}

	if (response.status !== 200) {
		throw new UpstreamError(
			`FloWrestling returned HTTP ${response.status} for ${path}`,
			response.status === 404 ? 404 : response.status === 429 ? 503 : 502,
		);
	}

	try {
		return (await response.json()) as T;
	} catch {
		throw new UpstreamError(
			`FloWrestling returned something other than JSON for ${path}`,
			502,
		);
	}
}

export async function fetchFloJson<T>(
	path: string,
	params: Record<string, string | number | undefined> = {},
	body?: unknown,
): Promise<T> {
	await throttle("flo");
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value !== undefined && value !== null && value !== "") {
			query.set(key, String(value));
		}
	}
	const suffix = query.size > 0 ? `?${query}` : "";
	const url = `${FLO_API}/${path.replace(/^\/+/, "")}${suffix}`;

	let response: Response;
	try {
		response = await fetch(url, {
			method: body === undefined ? "GET" : "POST",
			headers: {
				accept: "application/json",
				"content-type": "application/json",
				"user-agent": USER_AGENT,
				origin: "https://www.flowrestling.org",
				referer: "https://www.flowrestling.org/",
			},
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(REQUEST_TIMEOUT),
		});
	} catch (error) {
		throw new UpstreamError(
			`Could not reach FloWrestling (${error instanceof Error ? error.name : "network error"})`,
			502,
		);
	}

	if (response.status !== 200) {
		throw new UpstreamError(
			`FloWrestling returned HTTP ${response.status} for ${path}`,
			response.status === 400
				? 400
				: response.status === 404
					? 404
					: response.status === 429
						? 503
						: 502,
		);
	}

	try {
		return (await response.json()) as T;
	} catch {
		throw new UpstreamError(
			`FloWrestling returned something other than JSON for ${path}`,
			502,
		);
	}
}
