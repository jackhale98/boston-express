import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanMbtaQuery, mbtaProxy, PAGE_LIMIT_MAX } from '../src/proxy';
import type { Env } from '../src/env';

const qs = (o: Record<string, string>) => new URLSearchParams(o);
const ok = (path: string, o: Record<string, string>) => {
	const r = cleanMbtaQuery(path, qs(o));
	if ('error' in r) throw new Error(r.error);
	return r.query;
};
const refused = (path: string, search: string) => {
	const r = cleanMbtaQuery(path, new URLSearchParams(search));
	return 'error' in r ? r.error : null;
};

describe('pass-through query allowlist', () => {
	it('takes every query the app sends', () => {
		// Telegraph estimates (store.svelte.ts).
		ok('/predictions', { 'filter[trip]': '60392455', 'filter[stop]': 'place-pktrm', 'fields[prediction]': 'arrival_time,departure_time' });
		// Station page departures, live and timetabled, and the day's timetable by hour (station/[id]/+page.svelte).
		ok('/predictions', {
			'filter[stop]': 'place-pktrm,70075,70076',
			'filter[route]': 'Red,Green-B,CR-Providence',
			include: 'trip',
			'fields[prediction]': 'departure_time,direction_id,status',
			'fields[trip]': 'headsign',
			'page[limit]': '150'
		});
		ok('/schedules', {
			'filter[stop]': 'place-sstat',
			'filter[route]': 'Red,CR-Worcester',
			'filter[date]': '2026-12-19',
			'filter[min_time]': '25:05',
			'filter[max_time]': '28:05',
			include: 'trip',
			'fields[schedule]': 'departure_time,direction_id',
			sort: 'departure_time',
			'fields[trip]': 'headsign',
			'page[limit]': '200'
		});
		ok('/schedules', { 'filter[stop]': 'place-sstat', 'filter[date]': '2026-12-19', 'filter[direction_id]': '0', 'fields[schedule]': 'departure_time' });
	});

	it('takes the stops and lines of every station on Boston’s map', () => {
		// As the station page asks (stopsOf): the station and the stops folded into it. Some platforms' ids have a space.
		const net = JSON.parse(readFileSync('../static/data/cities/boston/network.json').toString()) as {
			stations: Record<string, { routes: string[] }>;
			childToParent: Record<string, string>;
		};
		const kerb = new Map<string, string[]>();
		for (const [c, p] of Object.entries(net.childToParent)) if (c !== p && !c.startsWith('place-')) kerb.set(p, [...(kerb.get(p) ?? []), c]);
		const refused = Object.entries(net.stations).filter(
			([id, st]) => 'error' in cleanMbtaQuery('/predictions', qs({ 'filter[stop]': [id, ...(kerb.get(id) ?? []).slice(0, 40)].join(','), 'filter[route]': st.routes.join(',') }))
		);
		expect(Object.keys(net.stations).length).toBeGreaterThan(200);
		expect(refused.map(([id]) => id)).toEqual([]);
	});

	it('refuses parameters the app never sends, and repeats', () => {
		expect(refused('/predictions', 'filter[stop]=a&junk=1')).toMatch(/Unsupported query parameter: junk/);
		expect(refused('/predictions', 'page[offset]=100')).toMatch(/Unsupported/);
		expect(refused('/predictions', 'include=trip,stop,route')).toMatch(/Bad value for include/);
		expect(refused('/schedules', 'sort=-arrival_time')).toMatch(/Bad value/);
		expect(refused('/schedules', 'filter[date]=tomorrow')).toMatch(/Bad value/);
		expect(refused('/predictions', 'filter[stop]=a&filter[stop]=b')).toMatch(/Repeated/);
		expect(refused('/predictions', `filter[stop]=${encodeURIComponent('a&b')}`)).toMatch(/Bad value/);
		expect(refused('/predictions', `filter[stop]=${encodeURIComponent('a, b')}`)).toMatch(/Bad value/);
		expect(refused('/predictions', 'page[limit]=lots')).toMatch(/Bad value/);
		// Paths the app doesn't ask with parameters take none.
		expect(refused('/vehicles', 'filter[route]=Red')).toMatch(/Unsupported/);
		expect(refused('/stops/place-pktrm', 'include=child_stops')).toMatch(/Unsupported/);
		expect(refused('/routes', '')).toBeNull();
	});

	it('clamps page[limit]', () => {
		expect(ok('/predictions', { 'page[limit]': '5000' }).get('page[limit]')).toBe(String(PAGE_LIMIT_MAX));
		expect(ok('/predictions', { 'page[limit]': '0' }).get('page[limit]')).toBe('1');
		expect(ok('/predictions', { 'page[limit]': '150' }).get('page[limit]')).toBe('150');
	});

	it('puts the same question in one form: sorted names, sorted and de-duplicated lists, no api_key', () => {
		const a = ok('/predictions', { 'filter[stop]': 'b,a,b', include: 'trip', 'fields[prediction]': 'status,departure_time', api_key: 'x' });
		const b = ok('/predictions', { 'fields[prediction]': 'departure_time,status', 'filter[stop]': 'a,b', include: 'trip' });
		expect(a.toString()).toBe(b.toString());
		expect(a.toString()).toBe('fields%5Bprediction%5D=departure_time%2Cstatus&filter%5Bstop%5D=a%2Cb&include=trip');
	});
});

describe('pass-through', () => {
	let upstream: string[];
	const ctx = { waitUntil: () => {} } as unknown as ExecutionContext;
	const env = (over: Partial<Env> = {}) => ({ MBTA_API_KEY: 'KEY', ...over }) as Env;
	const h = { 'access-control-allow-origin': 'https://standclear.org' };
	const call = (path: string, e = env(), ip = '1.2.3.4') => {
		const url = new URL(`https://dispatcher.example${path}`);
		return mbtaProxy(new Request(url, { headers: { 'cf-connecting-ip': ip } }), url, e, ctx, h);
	};

	beforeEach(() => {
		upstream = [];
		vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
		vi.stubGlobal('fetch', async (u: URL) => {
			upstream.push(String(u));
			return new Response('{"data":[]}', { status: 200 });
		});
	});
	afterEach(() => vi.unstubAllGlobals());

	it('asks the MBTA in canonical form with the server key, and answers the same question from memory', async () => {
		const r1 = await call('/mbta/predictions?filter[stop]=s2,s1&filter[trip]=t1&page[limit]=999');
		expect(r1.status).toBe(200);
		const r2 = await call('/mbta/predictions?page[limit]=200&filter[trip]=t1&filter[stop]=s1,s2');
		expect(r2.status).toBe(200);
		expect(upstream).toHaveLength(1);
		const u = new URL(upstream[0]);
		expect(u.pathname).toBe('/predictions');
		expect(u.searchParams.get('filter[stop]')).toBe('s1,s2');
		expect(u.searchParams.get('page[limit]')).toBe('200');
		expect(u.searchParams.get('api_key')).toBe('KEY');
	});

	it('refuses an unlisted parameter before reaching the MBTA, with CORS headers', async () => {
		const r = await call('/mbta/predictions?filter[stop]=s1&cachebuster=123');
		expect(r.status).toBe(400);
		expect(r.headers.get('access-control-allow-origin')).toBe('https://standclear.org');
		expect(upstream).toHaveLength(0);
	});

	it('limits each address when the rate limit binding is there', async () => {
		const seen: string[] = [];
		const limiter = { limit: async ({ key }: { key: string }) => (seen.push(key), { success: !key.endsWith('6.6.6.6') }) };
		const e = env({ MBTA_PROXY_LIMIT: limiter as unknown as RateLimit });
		expect((await call('/mbta/predictions?filter[stop]=rl1', e, '6.6.6.6')).status).toBe(429);
		expect((await call('/mbta/predictions?filter[stop]=rl1', e, '7.7.7.7')).status).toBe(200);
		expect(seen).toEqual(['mbta|6.6.6.6', 'mbta|7.7.7.7']);
		// A limiter that fails lets requests through rather than taking the pages down.
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const broken = env({ MBTA_PROXY_LIMIT: { limit: async () => Promise.reject(new Error('down')) } as unknown as RateLimit });
		expect((await call('/mbta/predictions?filter[stop]=rl2', broken)).status).toBe(200);
	});

	it('answers 504 when the MBTA takes too long', async () => {
		vi.stubGlobal('fetch', async (_u: URL, init: RequestInit) => {
			expect(init.signal).toBeInstanceOf(AbortSignal);
			throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
		});
		const r = await call('/mbta/predictions?filter[stop]=slow');
		expect(r.status).toBe(504);
		expect(r.headers.get('access-control-allow-origin')).toBe('https://standclear.org');
	});
});
