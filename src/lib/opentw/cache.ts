interface MemoryEntry {
	expires: number;
	value: unknown;
}

const memory = new Map<string, MemoryEntry>();
const inflight = new Map<string, Promise<unknown>>();
const MAX_MEMORY_ENTRIES = 500;

function memoryGet<T>(key: string): T | undefined {
	const hit = memory.get(key);
	if (!hit) return undefined;
	if (hit.expires <= Date.now()) {
		memory.delete(key);
		return undefined;
	}
	return hit.value as T;
}

function memorySet(key: string, value: unknown, ttlSeconds: number): void {
	if (memory.size >= MAX_MEMORY_ENTRIES) {
		const oldest = memory.keys().next().value;
		if (oldest !== undefined) memory.delete(oldest);
	}
	memory.set(key, {
		value,
		expires: Date.now() + ttlSeconds * 1000,
	});
}

function edgeCache(): Cache | null {
	const store = (globalThis as { caches?: { default?: Cache } }).caches;
	return store?.default ?? null;
}

async function cacheKey(key: string): Promise<string> {
	const bytes = new TextEncoder().encode(key);
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	const hash = Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
	return `https://cache.gurlpwr.internal/${hash}`;
}

async function edgeGet<T>(key: string): Promise<T | undefined> {
	const cache = edgeCache();
	if (!cache) return undefined;
	try {
		const response = await cache.match(await cacheKey(key));
		if (!response) return undefined;
		return (await response.json()) as T;
	} catch {
		return undefined;
	}
}

async function edgeSet(
	key: string,
	value: unknown,
	ttlSeconds: number,
): Promise<void> {
	const cache = edgeCache();
	if (!cache) return;
	try {
		await cache.put(
			await cacheKey(key),
			new Response(JSON.stringify(value), {
				headers: {
					"content-type": "application/json",
					"cache-control": `public, max-age=${ttlSeconds}`,
				},
			}),
		);
	} catch {
		// Cache API is unavailable in some local/preview runtimes.
	}
}

/**
 * Share one upstream call between concurrent requests and remember the parsed result
 * in both the isolate and the edge cache.
 */
export function cached<T>(
	key: string,
	ttlSeconds: number,
	loader: () => Promise<T>,
): Promise<T> {
	const fresh = memoryGet<T>(key);
	if (fresh !== undefined) return Promise.resolve(fresh);

	const pending = inflight.get(key);
	if (pending) return pending as Promise<T>;

	const task = (async () => {
		const fromEdge = await edgeGet<T>(key);
		if (fromEdge !== undefined) {
			memorySet(key, fromEdge, ttlSeconds);
			return fromEdge;
		}

		const value = await loader();
		memorySet(key, value, ttlSeconds);
		await edgeSet(key, value, ttlSeconds);
		return value;
	})();

	inflight.set(key, task);
	return task.finally(() => {
		inflight.delete(key);
	});
}

export function clearMemoryCache(): void {
	memory.clear();
}
