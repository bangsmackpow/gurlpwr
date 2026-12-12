import { ensureHouseholdKey } from "./app-store";

export class ApiClientError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.name = "ApiClientError";
		this.status = status;
	}
}

interface Envelope<T, M = unknown> {
	ok: boolean;
	data: T;
	error?: string;
	meta?: M;
}

export interface ApiResult<T, M = unknown> {
	data: T;
	meta: M | null;
}

function buildUrl(
	path: string,
	params?: Record<string, string | number | undefined | null>,
): string {
	const url = new URL(path, window.location.origin);
	if (params) {
		for (const [key, value] of Object.entries(params)) {
			if (value !== undefined && value !== null && value !== "") {
				url.searchParams.set(key, String(value));
			}
		}
	}
	return `${url.pathname}${url.search}`;
}

async function requestEnvelope<T, M = unknown>(
	path: string,
	init: RequestInit,
	householdKey?: string,
): Promise<ApiResult<T, M>> {
	const response = await fetch(path, {
		...init,
		headers: {
			accept: "application/json",
			"x-household-key": householdKey ?? ensureHouseholdKey(),
			...(init.headers ?? {}),
		},
	});

	let body: Envelope<T, M>;
	try {
		body = (await response.json()) as Envelope<T, M>;
	} catch {
		throw new ApiClientError(
			`The server returned ${response.status} without JSON`,
			response.status,
		);
	}

	if (!response.ok || !body.ok) {
		throw new ApiClientError(
			body.error ?? `Request failed with ${response.status}`,
			response.status,
		);
	}

	return { data: body.data, meta: body.meta ?? null };
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
	return (await requestEnvelope<T>(path, init)).data;
}

export function apiGet<T>(
	path: string,
	params?: Record<string, string | number | undefined | null>,
): Promise<T> {
	return request<T>(buildUrl(path, params), { method: "GET" });
}

export function apiGetWithMeta<T, M = unknown>(
	path: string,
	params?: Record<string, string | number | undefined | null>,
): Promise<ApiResult<T, M>> {
	return requestEnvelope<T, M>(buildUrl(path, params), { method: "GET" });
}

/** Read another household, for example while a device is being paired. */
export function apiGetAs<T>(
	path: string,
	householdKey: string,
	params?: Record<string, string | number | undefined | null>,
): Promise<T> {
	return requestEnvelope<T>(
		buildUrl(path, params),
		{ method: "GET" },
		householdKey,
	).then((result) => result.data);
}

export function apiPost<T>(path: string, body?: unknown): Promise<T> {
	return request<T>(path, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}
