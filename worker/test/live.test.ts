// /live from bodies packed once per snapshot, with strong ETags and 304s, and the alerts apart (/alerts) for
// apps that ask with ?v=3. Apps still on ?v=2 get the shape they always had.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeDispatcher } from './support/harness';
import { unpackLive, unpackTrains, type PackedAlerts, type PackedLive, type PackedTrains } from '../../src/lib/livewire';
import type { Alert, LiveSnapshot, Vehicle } from '../../src/lib/feed';
import type { Env } from '../src/env';
import { matches } from '../src/livebody';

const T0 = Date.parse('2026-12-14T17:00:00Z'); // noon in Boston: the tick is every 15 s
const ORIGIN = 'https://standclear.org';

const vehicle = (id: string, lat: number): Vehicle => ({
	id,
	label: id,
	routeId: 'Red',
	direction: 0,
	lat,
	lon: -71.06,
	bearing: 0,
	status: 'IN_TRANSIT_TO',
	stop: 'place-pktrm',
	prevStop: null,
	headsign: 'Ashmont',
	tripId: `t-${id}`,
	updatedAt: T0 - 5000,
	carriages: [],
	occupancy: null
});
const alert = (id: string, header: string): Alert => ({
	id,
	header,
	short: header,
	effect: 'DELAY',
	severity: 3,
	cause: 'UNKNOWN_CAUSE',
	lifecycle: 'NEW',
	routes: ['Red'],
	stops: [],
	facility: false,
	updatedAt: T0 - 60_000
});
const snap = (at: number, vehicles: Vehicle[], alerts: Alert[]): LiveSnapshot => ({ at, alertsAt: at, vehicles, alerts, ferries: null, offers: { live: [], rescues: [] } });

let priv: any;
let env: Env;
/** A fresh Worker module each test: its per-isolate copies of /live start empty. */
let worker: typeof import('../src/index').default;
const get = (path: string, headers: Record<string, string> = {}) =>
	worker.fetch(new Request(`https://dispatcher.example${path}`, { headers: { origin: ORIGIN, ...headers } }), env, { waitUntil: () => {} } as unknown as ExecutionContext);

beforeEach(async () => {
	vi.resetModules();
	worker = (await import('../src/index')).default;
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(T0);
	const made = makeDispatcher();
	priv = made.priv;
	env = { ALLOWED_ORIGINS: ORIGIN, DISPATCHER: { idFromName: () => 'main', get: () => made.d } } as unknown as Env;
	priv.liveJson = JSON.stringify(snap(T0, [vehicle('a', 42.35), vehicle('b', 42.36)], [alert('x', 'Red Line delays'), alert('y', 'Elevator out')]));
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

/** Move on to a new snapshot, past the isolate's copy. */
function tick(dt: number, s: LiveSnapshot) {
	vi.setSystemTime(T0 + dt);
	priv.liveJson = JSON.stringify(s);
}

describe('/live', () => {
	it('?v=2 (and no version) answers the old shape, alerts in it, with an ETag', async () => {
		const r = await get('/live?v=2');
		expect(r.status).toBe(200);
		const w = (await r.json()) as PackedLive;
		expect(w.v).toBe(2);
		expect(unpackLive(w).alerts.map((a) => a.id)).toEqual(['x', 'y']);
		expect(unpackLive(w).vehicles.map((v) => v.id)).toEqual(['a', 'b']);
		expect(r.headers.get('etag')).toMatch(/^"l[0-9a-f]+"$/);
		const plain = await get('/live');
		expect(((await plain.json()) as PackedLive).v).toBe(2);
		expect(plain.headers.get('etag')).toBe(r.headers.get('etag'));
	});

	it('?v=3 leaves the alerts out and names their tag; /alerts has them under that tag', async () => {
		const r = await get('/live?v=3');
		const w = (await r.json()) as PackedTrains;
		expect(w.v).toBe(3);
		expect('alerts' in w).toBe(false);
		// The server looks again at the next tick: the app asks just after it.
		expect(w.next).toBe(T0 + 15_000);
		const a = await get('/alerts');
		expect(a.status).toBe(200);
		expect(a.headers.get('etag')).toBe(w.alertsTag);
		const alerts = ((await a.json()) as PackedAlerts).alerts;
		expect(unpackTrains(w, alerts)).toEqual(unpackLive(JSON.parse(JSON.stringify((await (await get('/live?v=2')).json()) as PackedLive))));
	});

	it('answers 304 to an If-None-Match naming the current ETag, with CORS and the ETag', async () => {
		for (const path of ['/live?v=3', '/live?v=2', '/alerts']) {
			const first = await get(path);
			const tag = first.headers.get('etag')!;
			const again = await get(path, { 'if-none-match': tag });
			expect(again.status).toBe(304);
			expect(await again.text()).toBe('');
			expect(again.headers.get('etag')).toBe(tag);
			expect(again.headers.get('access-control-allow-origin')).toBe(ORIGIN);
			expect((await get(path, { 'if-none-match': '"stale"' })).status).toBe(200);
		}
	});

	it('a new snapshot has new trains and a new ETag, but the same alerts tag until the alerts change', async () => {
		const r1 = await get('/live?v=3');
		const w1 = (await r1.json()) as PackedTrains;
		tick(15_000, snap(T0 + 15_000, [vehicle('a', 42.351), vehicle('b', 42.36)], [alert('x', 'Red Line delays'), alert('y', 'Elevator out')]));
		const r2 = await get('/live?v=3', { 'if-none-match': r1.headers.get('etag')! });
		expect(r2.status).toBe(200);
		const w2 = (await r2.json()) as PackedTrains;
		expect(w2.at).toBe(T0 + 15_000);
		expect(w2.alertsTag).toBe(w1.alertsTag);
		expect((await get('/alerts', { 'if-none-match': w1.alertsTag })).status).toBe(304);
		tick(30_000, snap(T0 + 30_000, [vehicle('a', 42.352)], [alert('x', 'Red Line delays clearing')]));
		const w3 = (await (await get('/live?v=3')).json()) as PackedTrains;
		expect(w3.alertsTag).not.toBe(w1.alertsTag);
		const a3 = await get('/alerts', { 'if-none-match': w1.alertsTag });
		expect(a3.status).toBe(200);
		expect(((await a3.json()) as PackedAlerts).alerts[0].header).toBe('Red Line delays clearing');
	});

	it('packs once per snapshot, and the Dispatcher leaves the body out when the asker holds it', async () => {
		const spy = vi.spyOn(priv, 'liveBody');
		await get('/live?v=3');
		const packed = priv.bodies.get('boston');
		for (let i = 0; i < 5; i++) await get('/live?v=3');
		// The isolate's copy answers within the tick: the Dispatcher was asked once.
		expect(spy).toHaveBeenCalledTimes(1);
		vi.setSystemTime(T0 + 16_000);
		await get('/live?v=3');
		expect(priv.bodies.get('boston')).toBe(packed);
		const r = await priv.liveBody('boston', 'v3', packed.parts.v3.etag);
		expect(r.body).toBeUndefined();
		expect(r.etag).toBe(packed.parts.v3.etag);
	});

	it('lets the app send If-None-Match and read the ETag across origins', async () => {
		const r = await worker.fetch(new Request('https://dispatcher.example/live?v=3', { method: 'OPTIONS', headers: { origin: ORIGIN } }), env, {} as ExecutionContext);
		expect(r.headers.get('access-control-allow-headers')).toContain('if-none-match');
		expect((await get('/live?v=3')).headers.get('access-control-expose-headers')).toContain('etag');
	});

	it('reads If-None-Match lists and weak forms', () => {
		expect(matches('"a1", W/"t2"', '"t2"')).toBe(true);
		expect(matches('*', '"t2"')).toBe(true);
		expect(matches('"t3"', '"t2"')).toBe(false);
		expect(matches(null, '"t2"')).toBe(false);
	});
});
