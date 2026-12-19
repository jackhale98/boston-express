// Stand Clear's Dispatcher: HTTP front door. Every route forwards to the single Dispatcher
// Durable Object, so the live feed, player saves and the server-side game never race each other.
import './shim';
import type { Env } from './env';
import { packLive } from '../../src/lib/livewire';
import { sha256Hex } from './codec';

export { Dispatcher } from './dispatcher';

const LIVE_MAX_AGE_S = 5;
const liveCache = new Map<string, { body: string; until: number }>(); // per city, per isolate, a few seconds
/** The most a request may carry: a save is about 150 KB. */
const MAX_BODY = 1_000_000;
const redeems = new Map<string, { n: number; reset: number }>();

/** Allow `max` requests per address per hour (per isolate). */
function brake(map: Map<string, { n: number; reset: number }>, req: Request, max: number): boolean {
	const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
	const now = Date.now();
	const s = map.get(ip);
	if (s && s.reset > now && s.n >= max) return false;
	map.set(ip, s && s.reset > now ? { n: s.n + 1, reset: s.reset } : { n: 1, reset: now + 3600_000 });
	return true;
}

function cors(req: Request, env: Env): Record<string, string> {
	const origin = req.headers.get('origin') ?? '';
	const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
	return {
		'access-control-allow-origin': allowed.includes(origin) ? origin : allowed[0],
		'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
		'access-control-allow-headers': 'authorization, content-type',
		'access-control-max-age': '86400',
		// The app reads the server's clock from Date, so the game runs on one clock everywhere.
		'access-control-expose-headers': 'date',
		vary: 'origin'
	};
}

function json(body: unknown, status: number, headers: Record<string, string>, extra: Record<string, string> = {}) {
	return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers, ...extra }
	});
}

function dispatcher(env: Env) {
	return env.DISPATCHER.get(env.DISPATCHER.idFromName('main'));
}

const proxyMemo = new Map<string, { body: string; until: number }>();
/** The longest the pass-through waits for the MBTA before telling the app it timed out. */
const UPSTREAM_TIMEOUT_MS = 10_000;
const MBTA_PATHS = /^\/(vehicles|alerts|predictions|schedules|routes|route_patterns|stops|trips|shapes|lines|facilities)(\/[\w.-]+)?$/;

async function mbtaProxy(req: Request, url: URL, env: Env, ctx: ExecutionContext, h: Record<string, string>): Promise<Response> {
	const path = url.pathname.slice('/mbta'.length);
	if (!MBTA_PATHS.test(path)) return json({ error: 'Not found' }, 404, h);
	const q = new URLSearchParams(url.search);
	q.delete('api_key');
	q.sort();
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
	let res: Response;
	try {
		res = await fetch(upstream, { headers: { accept: 'application/vnd.api+json' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
	} catch (e) {
		const timedOut = (e as Error)?.name === 'TimeoutError';
		return json({ error: timedOut ? 'MBTA timed out' : 'MBTA unreachable' }, timedOut ? 504 : 502, h);
	}
	if (!res.ok) return json({ error: `MBTA ${res.status}` }, res.status === 429 ? 429 : 502, h);
	const body = await res.text();
	if (proxyMemo.size > 300) proxyMemo.clear();
	proxyMemo.set(memKey, { body, until: Date.now() + ttl * 1000 });
	const out = new Response(body, { status: 200, headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } });
	ctx.waitUntil(cache.put(cacheKey, out.clone()).catch(() => {}));
	return withHeaders(out, h, ttl);
}

function withHeaders(res: Response, h: Record<string, string>, ttl: number): Response {
	const out = new Response(res.body, res);
	for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
	out.headers.set('cache-control', `public, max-age=${ttl}`);
	return out;
}

export default {
	async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const h = cors(req, env);
		if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
		const url = new URL(req.url);
		const auth = req.headers.get('authorization');
		// A company's save is about 150 KB; nothing a player sends comes near this.
		const tooBig = Number(req.headers.get('content-length') ?? 0) > MAX_BODY;
		const body = async () => {
			try {
				const text = await req.text();
				if (text.length > MAX_BODY) return {};
				return JSON.parse(text);
			} catch {
				return {};
			}
		};
		if (tooBig) return json({ error: 'Too much to send at once' }, 413, h);

		const origin = req.headers.get('origin');
		const rpc = async (op: Parameters<ReturnType<typeof dispatcher>['handle']>[0]) => {
			const r = await dispatcher(env).handle(op, auth, req.method === 'GET' ? undefined : await body(), origin);
			return json(r.json, r.status, h);
		};

		// Read-only pass-through to the MBTA with the server's key, so the public site carries no key.
		if (req.method === 'GET' && url.pathname.startsWith('/mbta/')) return mbtaProxy(req, url, env, ctx, h);

		try {
			switch (`${req.method} ${url.pathname}`) {
				case 'GET /live': {
					const now = Date.now();
					const city = url.searchParams.get('city') === 'nyc' ? 'nyc' : 'boston';
					// Always the slim shape (src/lib/livewire.ts).
					const hit = liveCache.get(city);
					let body = hit && hit.until >= now ? hit.body : '';
					if (!body) {
						body = JSON.stringify(packLive(JSON.parse(await dispatcher(env).live(city))));
						liveCache.set(city, { body, until: now + LIVE_MAX_AGE_S * 1000 });
					}
					return json(body, 200, h, { 'cache-control': `public, max-age=${LIVE_MAX_AGE_S}` });
				}
				case 'GET /departures': {
					const city = url.searchParams.get('city') === 'nyc' ? 'nyc' : 'boston';
					const stop = (url.searchParams.get('stop') ?? '').slice(0, 40);
					return json(await dispatcher(env).departures(city, stop), 200, h, { 'cache-control': 'public, max-age=20' });
				}
				case 'GET /stats': {
					// How the trains really ran (measured from recorded trips), refolded once a day.
					const city = url.searchParams.get('city') === 'nyc' ? 'nyc' : 'boston';
					return json(await dispatcher(env).statsOf(city), 200, h, { 'cache-control': 'public, max-age=3600' });
				}
				case 'GET /health':
					return json(await dispatcher(env).status(), 200, h);
				case 'GET /push/key':
					return json({ key: env.VAPID_PUBLIC_KEY ?? '' }, 200, h, { 'cache-control': 'public, max-age=3600' });
				case 'POST /players': {
					// New companies are counted where there's one count for everyone (the Dispatcher), by a hash of
					// where they come from, never the address itself.
					const who = await sha256Hex(`signup|${req.headers.get('cf-connecting-ip') ?? 'unknown'}`);
					const r = await dispatcher(env).handle('players', null, { who: who.slice(0, 16) });
					return json(r.json, r.status, h);
				}
				case 'GET /save': {
					const since = url.searchParams.get('since');
					const r = await dispatcher(env).handle('getSave', auth, since !== null && /^\d+$/.test(since) ? { since: Number(since) } : undefined);
					return json(r.json, r.status, h);
				}
				case 'PUT /save': {
					const r = await dispatcher(env).handle('putSave', auth, await body());
					return json(r.json, r.status, h);
				}
				case 'POST /events': {
					const r = await dispatcher(env).handle('events', auth, await body());
					return json(r.json, r.status, h);
				}
				case 'POST /push/subscribe': {
					const r = await dispatcher(env).handle('subscribe', auth, await body());
					return json(r.json, r.status, h);
				}
				case 'POST /push/test': {
					const r = await dispatcher(env).handle('pushTest', auth);
					return json(r.json, r.status, h);
				}
				case 'DELETE /push/subscribe': {
					const r = await dispatcher(env).handle('unsubscribe', auth, await body());
					return json(r.json, r.status, h);
				}
				case 'GET /account':
					return rpc('account');
				case 'POST /passkeys/register/options':
					return rpc('passkeyRegisterOptions');
				case 'POST /passkeys/register/verify':
					return rpc('passkeyRegisterVerify');
				case 'POST /passkeys/login/options':
					return rpc('passkeyLoginOptions');
				case 'POST /passkeys/login/verify':
					return rpc('passkeyLoginVerify');
				case 'POST /link':
					return rpc('linkCode');
				case 'POST /link/redeem': {
					// Codes are guessable only by brute force; cap tries per address.
					if (!brake(redeems, req, 20)) return json({ error: 'Too many tries from here; wait an hour.' }, 429, h);
					return rpc('linkRedeem');
				}
				default:
					return json({ error: 'Not found' }, 404, h);
			}
		} catch (e) {
			console.error(e);
			return json({ error: 'Dispatcher unavailable' }, 503, h);
		}
	},

	/** Watchdog: make sure the Dispatcher's alarm loop is running even if nobody has opened the app. */
	async scheduled(_ev: ScheduledController, env: Env, ctx: ExecutionContext) {
		ctx.waitUntil(dispatcher(env).ensureAlarm());
	}
} satisfies ExportedHandler<Env>;
