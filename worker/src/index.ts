// Boston Express Co. Dispatcher: HTTP front door. Every route forwards to the single Dispatcher
// Durable Object, so the live feed, player saves and the server-side game never race each other.
import './shim';
import type { Env } from './env';

export { Dispatcher } from './dispatcher';

const LIVE_MAX_AGE_S = 5;
let liveCache: { body: string; until: number } | null = null; // per-isolate, a few seconds
const signups = new Map<string, { n: number; reset: number }>(); // per-isolate abuse brake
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

export default {
	async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const h = cors(req, env);
		if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
		const url = new URL(req.url);
		const auth = req.headers.get('authorization');
		const body = async () => {
			try {
				return await req.json();
			} catch {
				return {};
			}
		};

		const origin = req.headers.get('origin');
		const rpc = async (op: Parameters<ReturnType<typeof dispatcher>['handle']>[0]) => {
			const r = await dispatcher(env).handle(op, auth, req.method === 'GET' ? undefined : await body(), origin);
			return json(r.json, r.status, h);
		};

		try {
			switch (`${req.method} ${url.pathname}`) {
				case 'GET /live': {
					const now = Date.now();
					if (!liveCache || liveCache.until < now) {
						liveCache = { body: await dispatcher(env).live(), until: now + LIVE_MAX_AGE_S * 1000 };
					}
					return json(liveCache.body, 200, h, { 'cache-control': `public, max-age=${LIVE_MAX_AGE_S}` });
				}
				case 'GET /health':
					return json(await dispatcher(env).status(), 200, h);
				case 'GET /push/key':
					return json({ key: env.VAPID_PUBLIC_KEY ?? '' }, 200, h, { 'cache-control': 'public, max-age=3600' });
				case 'POST /players': {
					const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
					const now = Date.now();
					const s = signups.get(ip);
					if (s && s.reset > now && s.n >= 10) return json({ error: 'Too many new companies from here; try later' }, 429, h);
					signups.set(ip, s && s.reset > now ? { n: s.n + 1, reset: s.reset } : { n: 1, reset: now + 3600_000 });
					const r = await dispatcher(env).handle('players', null);
					return json(r.json, r.status, h);
				}
				case 'GET /save': {
					const r = await dispatcher(env).handle('getSave', auth);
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
