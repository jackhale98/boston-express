// Thin client for the MBTA V3 API (JSON:API).
// With the Dispatcher configured, requests go through its /mbta pass-through, which adds the
// server's key and caches for a few seconds, so the public site carries no key. Without it, or if
// the Dispatcher can't be reached, requests go straight to the MBTA without a key (20 a minute).

export const API_ROOT = 'https://api-v3.mbta.com';
let proxyDownUntil = 0;
// Read here rather than from dispatcher.svelte so the Worker (which shares this file's helpers)
// doesn't pull in browser-only code; import.meta.env doesn't exist there.
const SERVER_URL = (((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SERVER_URL as string | undefined) ?? '').replace(/\/$/, '');

export interface Resource<A = Record<string, any>> {
	id: string;
	type: string;
	attributes: A;
	relationships?: Record<string, { data: { id: string; type: string } | { id: string; type: string }[] | null }>;
}
export interface Doc<A = Record<string, any>> {
	data: Resource<A>[];
	included?: Resource[];
}

/** True when requests can use the Dispatcher's keyed pass-through (and so refresh faster). */
export function apiKey(): string {
	return SERVER_URL && Date.now() > proxyDownUntil ? 'server' : '';
}

export const usage = $state({ last: 0, recent: [] as number[], limited: false, error: '' });

export class RateLimited extends Error {}

const inflight = new Map<string, Promise<Doc<any>>>();

/** GET with in-flight de-duplication: two views asking for the same resource share one request. */
export function get<A = Record<string, any>>(path: string, params: Record<string, string> = {}): Promise<Doc<A>> {
	const k = path + '?' + new URLSearchParams(params).toString();
	const hit = inflight.get(k);
	if (hit) return hit as Promise<Doc<A>>;
	const p = request<A>(path, params).finally(() => inflight.delete(k));
	inflight.set(k, p);
	return p;
}

async function request<A>(path: string, params: Record<string, string>): Promise<Doc<A>> {
	if (apiKey()) {
		try {
			// A Dispatcher that's slow to answer is treated as down: the MBTA itself is quicker than waiting.
			return await fetchDoc<A>(new URL(`${SERVER_URL}/mbta${path}?${new URLSearchParams(params)}`), path, 8000);
		} catch (e) {
			if (e instanceof RateLimited) throw e;
			proxyDownUntil = Date.now() + 5 * 60_000; // go direct for a while
		}
	}
	const url = new URL(API_ROOT + path);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	return fetchDoc<A>(url, path);
}

async function fetchDoc<A>(url: URL, path: string, timeoutMs?: number): Promise<Doc<A>> {
	const now = Date.now();
	usage.recent = [...usage.recent.filter((t) => now - t < 60_000), now];
	usage.last = now;

	// 'no-cache' lets the browser revalidate with If-Modified-Since; MBTA does not count 304s.
	const res = await fetch(url, { cache: 'no-cache', ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}) });
	if (res.status === 429) {
		usage.limited = true;
		throw new RateLimited('MBTA rate limit reached');
	}
	if (!res.ok) {
		usage.error = `${res.status} ${res.statusText}`;
		throw new Error(`MBTA API ${res.status} for ${path}`);
	}
	usage.limited = false;
	usage.error = '';
	return res.json();
}

/** Index a JSON:API `included` array by "type:id". */
export function indexIncluded(doc: Doc): Map<string, Resource> {
	const m = new Map<string, Resource>();
	for (const r of doc.included ?? []) m.set(`${r.type}:${r.id}`, r);
	return m;
}

export function relId(r: Resource, name: string): string | null {
	const d = r.relationships?.[name]?.data;
	if (!d || Array.isArray(d)) return null;
	return d.id;
}
export function relIds(r: Resource, name: string): string[] {
	const d = r.relationships?.[name]?.data;
	if (!d) return [];
	return Array.isArray(d) ? d.map((x) => x.id) : [d.id];
}
