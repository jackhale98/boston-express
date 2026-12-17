// Thin client for the MBTA V3 API (JSON:API).
// The key goes in the query string (api_key) rather than a header so browsers skip the CORS preflight.

export const API_ROOT = 'https://api-v3.mbta.com';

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

const KEY_STORAGE = 'bx.apiKey';

export function apiKey(): string {
	try {
		const own = localStorage.getItem(KEY_STORAGE);
		if (own) return own;
	} catch {
		/* storage unavailable */
	}
	return (import.meta.env.VITE_MBTA_API_KEY as string | undefined) ?? '';
}
export function setOwnKey(k: string) {
	try {
		if (k) localStorage.setItem(KEY_STORAGE, k.trim());
		else localStorage.removeItem(KEY_STORAGE);
	} catch {
		/* ignore */
	}
}
export function hasSharedKey() {
	return Boolean(import.meta.env.VITE_MBTA_API_KEY);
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
	const url = new URL(API_ROOT + path);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	const key = apiKey();
	if (key) url.searchParams.set('api_key', key);

	const now = Date.now();
	usage.recent = [...usage.recent.filter((t) => now - t < 60_000), now];
	usage.last = now;

	// 'no-cache' lets the browser revalidate with If-Modified-Since; MBTA does not count 304s.
	const res = await fetch(url, { cache: 'no-cache' });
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
