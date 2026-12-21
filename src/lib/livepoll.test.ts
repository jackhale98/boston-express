import { describe, expect, it } from 'vitest';
import { LiveClient } from './livepoll';
import { packLive, packTrains } from './livewire';
import type { Alert, LiveSnapshot, Vehicle } from './feed';

const T0 = Date.parse('2026-12-14T17:00:00Z');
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
	tripId: null,
	updatedAt: T0,
	carriages: [],
	occupancy: null
});
const alert = (id: string, header: string): Alert => ({ id, header, short: header, effect: 'DELAY', severity: 3, cause: 'UNKNOWN_CAUSE', lifecycle: 'NEW', routes: ['Red'], stops: [], facility: false, updatedAt: T0 });

/** A Dispatcher as the app sees it: /live?v=3 and /alerts with ETags and 304s, or the old one-shape server. */
function server(old = false) {
	let snap: LiveSnapshot = { at: T0, alertsAt: T0, vehicles: [vehicle('a', 42.35)], alerts: [alert('x', 'Red Line delays')] };
	const log: { path: string; status: number; bytes: number; tag?: string }[] = [];
	const hash = (s: string) => `"${[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16)}"`;
	const fetcher = async (url: string, init?: RequestInit) => {
		const u = new URL(url);
		const tag = (init?.headers as Record<string, string> | undefined)?.['if-none-match'];
		const alertsBody = JSON.stringify({ alerts: snap.alerts });
		let body: string;
		if (old) body = JSON.stringify(packLive(snap));
		else if (u.pathname === '/alerts') body = alertsBody;
		else body = JSON.stringify(packTrains(snap, hash(alertsBody), snap.at + 15_000));
		const etag = hash(body);
		const path = u.pathname + u.search;
		if (!old && tag === etag) {
			log.push({ path, status: 304, bytes: 0, tag });
			return new Response(null, { status: 304, headers: { etag } });
		}
		log.push({ path, status: 200, bytes: body.length, tag });
		return new Response(body, { status: 200, headers: old ? {} : { etag } });
	};
	return {
		fetcher,
		log,
		set: (s: Partial<LiveSnapshot>) => (snap = { ...snap, ...s })
	};
}

describe('reading /live the light way', () => {
	it('fetches the alerts once, then only the trains; an unchanged snapshot is a 304', async () => {
		const s = server();
		const c = new LiveClient('https://d.example', 'boston', s.fetcher);
		const first = await c.get();
		expect(first?.alerts.map((a) => a.header)).toEqual(['Red Line delays']);
		expect(first?.vehicles.map((v) => v.id)).toEqual(['a']);
		expect(c.next).toBe(T0 + 15_000);
		expect(s.log.map((x) => `${x.path} ${x.status}`)).toEqual(['/live?v=3 200', '/alerts 200']);
		// Same snapshot: a 304, nothing new.
		expect(await c.get()).toBeNull();
		expect(s.log.at(-1)).toMatchObject({ path: '/live?v=3', status: 304 });
		// New trains, same alerts: the trains only, and the alerts still shown.
		s.set({ at: T0 + 15_000, vehicles: [vehicle('a', 42.351)] });
		const next = await c.get();
		expect(next?.at).toBe(T0 + 15_000);
		expect(next?.alerts.map((a) => a.header)).toEqual(['Red Line delays']);
		expect(s.log.filter((x) => x.path === '/alerts')).toHaveLength(1);
		// The alerts change: fetched again, asking with the tag held.
		s.set({ at: T0 + 30_000, alertsAt: T0 + 30_000, alerts: [alert('x', 'Red Line delays clearing')] });
		const third = await c.get();
		expect(third?.alerts.map((a) => a.header)).toEqual(['Red Line delays clearing']);
		expect(third?.alertsAt).toBe(T0 + 30_000);
		const asked = s.log.filter((x) => x.path === '/alerts');
		expect(asked).toHaveLength(2);
		expect(asked[1].tag).toBeTruthy();
	});

	it('asks afresh when told to (a city shown again), without the tag', async () => {
		const s = server();
		const c = new LiveClient('https://d.example', 'nyc', s.fetcher);
		await c.get();
		expect(await c.get()).toBeNull();
		expect((await c.get(true))?.vehicles).toHaveLength(1);
		expect(s.log.at(-1)).toMatchObject({ path: '/live?v=3&city=nyc', status: 200, tag: undefined });
		expect(s.log[1].path).toBe('/alerts?city=nyc');
	});

	it('keeps the alerts it has when /alerts fails, and tries again with the next answer', async () => {
		const s = server();
		let down = false;
		const c = new LiveClient('https://d.example', 'boston', async (u, i) => {
			if (down && u.includes('/alerts')) throw new TypeError('offline');
			return s.fetcher(u, i);
		});
		await c.get();
		down = true;
		s.set({ at: T0 + 15_000, alertsAt: T0 + 15_000, alerts: [alert('y', 'Shuttle buses')] });
		const held = await c.get();
		expect(held?.alerts.map((a) => a.id)).toEqual(['x']);
		// Their age is the age of the ones held, not the server's.
		expect(held?.alertsAt).toBe(T0);
		down = false;
		s.set({ at: T0 + 30_000 });
		expect((await c.get())?.alerts.map((a) => a.id)).toEqual(['y']);
	});

	it('reads an older Dispatcher that answers in the old shape, alerts inside', async () => {
		const s = server(true);
		const c = new LiveClient('https://d.example', 'boston', s.fetcher);
		const snap = await c.get();
		expect(snap?.alerts.map((a) => a.id)).toEqual(['x']);
		expect(c.next).toBeNull();
		expect(s.log.map((x) => x.path)).toEqual(['/live?v=3']);
	});

	it('hands every answer to the clock reader, 304s included', async () => {
		const s = server();
		const seen: number[] = [];
		const c = new LiveClient('https://d.example', 'boston', s.fetcher, (res) => seen.push(res.status));
		await c.get();
		await c.get();
		expect(seen).toEqual([200, 200, 304]);
	});

	it('counts the alerts current when Cloudflare marks their tag weak on the way (W/"…")', async () => {
		const s = server();
		// Cloudflare compresses the answers and marks their ETags weak; the Dispatcher matches weak tags (livebody.ts).
		const weak = async (u: string, i?: RequestInit) => {
			const tag = (i?.headers as Record<string, string> | undefined)?.['if-none-match'];
			const res = await s.fetcher(u, tag ? { ...i, headers: { 'if-none-match': tag.replace(/^W\//, '') } } : i);
			const etag = res.headers.get('etag');
			return new Response(res.status === 304 ? null : await res.text(), { status: res.status, headers: etag ? { etag: `W/${etag}` } : {} });
		};
		const c = new LiveClient('https://d.example', 'boston', weak);
		expect((await c.get())?.alertsAt).toBe(T0);
		s.set({ at: T0 + 15_000, alertsAt: T0 + 15_000 });
		expect((await c.get())?.alertsAt).toBe(T0 + 15_000);
		// The alerts were fetched once: the weak tag held matches the one the trains name.
		expect(s.log.filter((x) => x.path === '/alerts')).toHaveLength(1);
	});
});
