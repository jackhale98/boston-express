// Stand Clear's Dispatcher: HTTP front door. Every route forwards to the single Dispatcher
// Durable Object, so the live feed, player saves and the server-side game never race each other.
import './shim';
import type { Env } from './env';
import { sha256Hex } from './codec';
import { mbtaProxy } from './proxy';
import { matches, type LivePart } from './livebody';
import { limitFor, withinLimit } from './limits';

export { Dispatcher } from './dispatcher';

const LIVE_MAX_AGE_S = 5;
/** Per city and answer, per isolate: kept a few seconds, never past the Dispatcher's next look. */
const liveCache = new Map<string, { etag: string; body: string; until: number }>();
/** The most a request may carry. Saves measured December 2026: about 0.7 KB gzipped on average, 19 KB at most (roughly 150 KB as JSON). */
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
		'access-control-allow-headers': 'authorization, content-type, if-none-match',
		'access-control-max-age': '86400',
		// The app reads the server's clock from Date, so the game runs on one clock everywhere; ETag for If-None-Match.
		'access-control-expose-headers': 'date, etag',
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

/**
 * A /live answer (livebody.ts) from the isolate's copy while it is current, else from the Dispatcher, which
 * sends the body only if it changed. An If-None-Match naming the current ETag gets a 304.
 */
async function liveAnswer(env: Env, req: Request, h: Record<string, string>, city: string, part: LivePart): Promise<Response> {
	const now = Date.now();
	const key = `${city}:${part}`;
	let hit = liveCache.get(key);
	if (!hit || hit.until < now) {
		const r = await dispatcher(env).liveBody(city, part, hit?.etag);
		hit = { etag: r.etag, body: r.body ?? hit?.body ?? '', until: Math.max(now + 1000, Math.min(now + LIVE_MAX_AGE_S * 1000, r.next)) };
		liveCache.set(key, hit);
	}
	const extra = { 'cache-control': `public, max-age=${LIVE_MAX_AGE_S}`, etag: hit.etag };
	if (matches(req.headers.get('if-none-match'), hit.etag)) return new Response(null, { status: 304, headers: { ...h, ...extra } });
	return json(hit.body, 200, h, extra);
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

		const limit = limitFor(req.method, url.pathname);
		if (limit && !(await withinLimit(limit === 'account' ? env.ACCOUNT_LIMIT : env.API_LIMIT, req, limit)))
			return json({ error: 'Too many requests from here; wait a minute.' }, 429, h, { 'retry-after': '60' });

		try {
			switch (`${req.method} ${url.pathname}`) {
				case 'GET /live': {
					// ?v=3: the trains without the alerts (src/lib/livewire.ts); anything else, the v2 shape with them.
					const city = url.searchParams.get('city') === 'nyc' ? 'nyc' : 'boston';
					return liveAnswer(env, req, h, city, url.searchParams.get('v') === '3' ? 'v3' : 'v2');
				}
				case 'GET /alerts': {
					// A city's alerts on their own, for /live?v=3.
					const city = url.searchParams.get('city') === 'nyc' ? 'nyc' : 'boston';
					return liveAnswer(env, req, h, city, 'alerts');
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
				case 'DELETE /account':
					return rpc('deleteAccount');
				case 'POST /devices/sign-out':
					return rpc('signOutOthers');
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
