// The read-only /mbta/* pass-through: the app's station page and Telegraph estimates ask the MBTA through
// here, with the server's key, so the public site carries no key. The key is the one the Dispatcher's own
// vehicle feed uses, so the pass-through is kept narrow: only the paths and query parameters the app sends,
// list values in one canonical order (so the same question always hits the same cache entry), a cap on
// page[limit], a per-address rate limit, and a deadline on the MBTA's answer.
import type { Env } from './env';

const MBTA_PATHS = /^\/(vehicles|alerts|predictions|schedules|routes|route_patterns|stops|trips|shapes|lines|facilities)(\/[\w.-]+)?$/;
/** The longest the pass-through waits for the MBTA before telling the app it timed out. */
export const UPSTREAM_TIMEOUT_MS = 10_000;
/** The most results one request may ask for (the station page asks for 150 predictions and 200 schedules). */
export const PAGE_LIMIT_MAX = 200;

/** Checks one parameter's value; returns it in canonical form, or null when it isn't acceptable. */
type Check = (v: string) => string | null;

/** A comma-separated list of ids (stops, routes, trips): sorted and de-duplicated, so order never splits the cache. */
const ids: Check = (v) => {
	const list = [...new Set(v.split(','))].sort();
	return list.length <= 100 && list.every((x) => /^[\w.:+-]{1,64}$/.test(x)) ? list.join(',') : null;
};
/** A comma-separated list drawn from `allowed`, in canonical order. */
const oneOf =
	(...allowed: string[]): Check =>
	(v) => {
		const list = [...new Set(v.split(','))].sort();
		return list.length && list.every((x) => allowed.includes(x)) ? list.join(',') : null;
	};
const match =
	(re: RegExp): Check =>
	(v) =>
		re.test(v) ? v : null;
/** A whole number of results, clamped to 1..PAGE_LIMIT_MAX. */
const pageLimit: Check = (v) => (/^\d{1,6}$/.test(v) ? String(Math.min(PAGE_LIMIT_MAX, Math.max(1, Number(v)))) : null);

const date = match(/^\d{4}-\d{2}-\d{2}$/);
/** The MBTA's service-day clock: "13:05", or "25:05" after midnight. */
const clock = match(/^\d{1,2}:\d{2}$/);

/**
 * The query parameters each path takes: exactly those the app sends (src/lib/game/store.svelte.ts for Telegraph
 * estimates; src/routes/station/[id]/+page.svelte for departures and the day's timetable). A path not listed
 * takes none. When the app starts sending a new parameter, add it here.
 */
const PARAMS: Record<string, Record<string, Check>> = {
	predictions: {
		'filter[stop]': ids,
		'filter[route]': ids,
		'filter[trip]': ids,
		include: oneOf('trip'),
		'fields[prediction]': oneOf('arrival_time', 'departure_time', 'direction_id', 'status'),
		'fields[trip]': oneOf('headsign'),
		'page[limit]': pageLimit
	},
	schedules: {
		'filter[stop]': ids,
		'filter[route]': ids,
		'filter[date]': date,
		'filter[min_time]': clock,
		'filter[max_time]': clock,
		'filter[direction_id]': match(/^[01]$/),
		include: oneOf('trip'),
		'fields[schedule]': oneOf('departure_time', 'direction_id'),
		'fields[trip]': oneOf('headsign'),
		sort: oneOf('departure_time'),
		'page[limit]': pageLimit
	}
};

/**
 * The query to send upstream for `path` (as "/predictions" or "/stops/place-pktrm"), checked and in canonical
 * order, or the reason it can't be sent. The app's own api_key, should one be sent, is dropped: the server adds its own.
 */
export function cleanMbtaQuery(path: string, search: URLSearchParams): { query: URLSearchParams } | { error: string } {
	const allowed = PARAMS[path.split('/')[1]] ?? {};
	const out: [string, string][] = [];
	const seen = new Set<string>();
	for (const [k, v] of search) {
		if (k === 'api_key') continue;
		if (!Object.hasOwn(allowed, k)) return { error: `Unsupported query parameter: ${k.slice(0, 40)}` };
		if (seen.has(k)) return { error: `Repeated query parameter: ${k}` };
		seen.add(k);
		const clean = v.length <= 4000 ? allowed[k](v) : null;
		if (clean === null) return { error: `Bad value for ${k}` };
		out.push([k, clean]);
	}
	out.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	return { query: new URLSearchParams(out) };
}

/**
 * Whether this address may make another pass-through request now: MBTA_PROXY_LIMIT, wrangler.jsonc's "ratelimits"
 * (120 a minute per address, per Cloudflare location; a station page open makes about 4, each Telegraph lot riding 2).
 * No binding (tests, local dev, an environment that doesn't declare it): always.
 */
async function allowed(req: Request, env: Env): Promise<boolean> {
	if (!env.MBTA_PROXY_LIMIT) return true;
	try {
		const { success } = await env.MBTA_PROXY_LIMIT.limit({ key: `mbta|${req.headers.get('cf-connecting-ip') ?? 'unknown'}` });
		return success;
	} catch (e) {
		// The limiter failing shouldn't take the station pages down with it.
		console.warn('rate limiter failed', e);
		return true;
	}
}

function json(body: unknown, status: number, h: Record<string, string>): Response {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...h } });
}

function withHeaders(res: Response, h: Record<string, string>, ttl: number): Response {
	const out = new Response(res.body, res);
	for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
	out.headers.set('cache-control', `public, max-age=${ttl}`);
	return out;
}

const proxyMemo = new Map<string, { body: string; until: number }>();

export async function mbtaProxy(req: Request, url: URL, env: Env, ctx: ExecutionContext, h: Record<string, string>): Promise<Response> {
	const path = url.pathname.slice('/mbta'.length);
	if (!MBTA_PATHS.test(path)) return json({ error: 'Not found' }, 404, h);
	const checked = cleanMbtaQuery(path, url.searchParams);
	if ('error' in checked) return json({ error: checked.error }, 400, h);
	if (!(await allowed(req, env))) return json({ error: 'Too many requests from here; wait a minute.' }, 429, { ...h, 'retry-after': '60' });
	const q = checked.query;
	// Live feeds change every few seconds; the network itself, much more slowly.
	const ttl = /^\/(routes|route_patterns|stops|lines|shapes|facilities)/.test(path) ? 3600 : /^\/schedules/.test(path) ? 300 : 8;
	// Per-isolate memory first (the edge cache isn't available on workers.dev), then the edge cache.
	const memKey = `${path}?${q}`;
	const mem = proxyMemo.get(memKey);
	if (mem && mem.until > Date.now()) return withHeaders(new Response(mem.body, { headers: { 'content-type': 'application/json' } }), h, ttl);
	const cacheKey = new Request(`https://mbta-cache${path}?${q}`);
	const cache = (caches as unknown as { default: Cache }).default;
	const hit = await cache.match(cacheKey).catch(() => undefined);
	if (hit) return withHeaders(hit, h, ttl);
	const upstream = new URL((env.MBTA_BASE ?? 'https://api-v3.mbta.com') + path);
	upstream.search = q.toString();
	if (env.MBTA_API_KEY) upstream.searchParams.set('api_key', env.MBTA_API_KEY);
	let body: string;
	try {
		// The deadline covers reading the body too.
		const res = await fetch(upstream, { headers: { accept: 'application/vnd.api+json' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
		if (!res.ok) return json({ error: `MBTA ${res.status}` }, res.status === 429 ? 429 : 502, h);
		body = await res.text();
	} catch (e) {
		const timedOut = (e as Error)?.name === 'TimeoutError';
		return json({ error: timedOut ? 'MBTA timed out' : 'MBTA unreachable' }, timedOut ? 504 : 502, h);
	}
	if (proxyMemo.size > 300) proxyMemo.clear();
	proxyMemo.set(memKey, { body, until: Date.now() + ttl * 1000 });
	const out = new Response(body, { status: 200, headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } });
	ctx.waitUntil(cache.put(cacheKey, out.clone()).catch(() => {}));
	return withHeaders(out, h, ttl);
}
