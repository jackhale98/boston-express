// A feed of trains that answers with the same old news, or not at all: its lines have no live data, and the rest go on.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FROZEN_MS, feedOfLine, NYC_FEEDS } from '../../src/lib/gtfsrt';
import { silentLines, type Vehicle } from '../../src/lib/feed';
import { packLive, packTrains, unpackLive, unpackTrains } from '../../src/lib/livewire';
import { NewYork } from '../src/nyc';
import { makeDispatcher } from './support/harness';

const file = (city: string) => readFileSync(new URL(`../../static/data/cities/${city}/network.json`, import.meta.url).pathname, 'utf8');
const nycText = file('nyc');
const T0 = Date.parse('2026-12-15T17:00:00Z');
const MIN = 60_000;

const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...varint(Math.floor(n / 128))]);
const num = (f: number, n: number) => [...varint(f * 8), ...varint(n)];
const len = (f: number, x: string | number[]) => {
	const b = typeof x === 'string' ? [...new TextEncoder().encode(x)] : x;
	return [...varint(f * 8 + 2), ...varint(b.length), ...b];
};
/** One feed: made at `at`, with a train standing at each stop named. */
const feed = (at: number, trains: [trip: string, line: string, stop: string][]) =>
	new Uint8Array([
		...len(1, [...len(1, '2.0'), ...num(3, Math.floor(at / 1000))]),
		...trains.flatMap(([trip, line, stop]) => len(2, [...len(1, trip), ...len(4, [...len(1, [...len(1, trip), ...len(5, line)]), ...num(4, 1), ...num(5, Math.floor(at / 1000) - 5), ...len(7, stop)])]))
	]);

/** The MTA: each subway feed made afresh, but for those in `frozen` (still as they were then) and in `down`. */
function mta() {
	const s = { frozen: {} as Record<string, number>, down: new Set<string>(), now: T0 };
	const trains: Record<string, [string, string, string][]> = { 'gtfs-ace': [['1_A..N', 'A', 'A31N']], gtfs: [['1_1..N', '1', '127N']], 'gtfs-l': [['1_L..N', 'L', 'L03N']] };
	vi.stubGlobal('fetch', async (u: string | URL) => {
		const name = NYC_FEEDS.find((f) => String(u).endsWith(`%2F${f}`));
		// The buses, the railroads and the alerts answer with nothing in them.
		if (name && s.down.has(name)) return new Response('', { status: 503 });
		return new Response(feed(s.frozen[name ?? ''] ?? s.now, trains[name ?? ''] ?? []) as BodyInit, { status: 200 });
	});
	return s;
}
/** No network files fetched here; the buses' stops as if they had been. */
const quietFiles = (ny: NewYork) => Object.assign(ny as any, { netCheckedAt: T0 + 3600_000, busStops: {} });
function newYork() {
	const kept = new Map([['network:nyc', nycText]]);
	const ny = new NewYork({ get: (k) => kept.get(k), put: (k, v) => void kept.set(k, v) });
	quietFiles(ny);
	return { ny, kept };
}
const lines = (ny: NewYork) => Object.values(ny.vehicles).map((v) => v.routeId).sort();

beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('New York’s feeds', () => {
	it('names the feed of every line but the boats', () => {
		const routes = (JSON.parse(nycText) as { routes: { id: string }[] }).routes.map((r) => r.id);
		expect(routes.filter((r) => !feedOfLine(r)).every((r) => /^nyc:(NF|SF)-/.test(r))).toBe(true);
	});

	for (const how of ['frozen', 'down'] as const)
		it(`drops one feed’s trains a couple of minutes after it is ${how}, keeps the rest, and takes it back`, async () => {
			const s = mta();
			const { ny, kept } = newYork();
			const look = (t: number) => ((s.now = t), ny.refresh(t));
			await look(T0);
			expect(lines(ny)).toEqual(['nyc:1', 'nyc:A', 'nyc:L']);
			if (how === 'frozen') s.frozen['gtfs-ace'] = T0;
			else s.down.add('gtfs-ace');
			// A moment without news is nothing to go by: the last trains stand.
			await look(T0 + MIN);
			expect(lines(ny)).toEqual(['nyc:1', 'nyc:A', 'nyc:L']);
			expect(ny.silent).toEqual([]);
			for (let t = 90; t <= 240; t += 30) await look(T0 + t * 1000);
			expect(lines(ny)).toEqual(['nyc:1', 'nyc:L']);
			expect([...ny.silent].sort()).toEqual(['nyc:A', 'nyc:C', 'nyc:E', 'nyc:H']);
			expect(ny.at).toBe(T0 + 4 * MIN);
			expect(ny.status()).toMatchObject({ silentSince: expect.any(Number), lastError: expect.stringMatching(how === 'frozen' ? /gtfs-ace feed frozen/ : /503/) });
			// The app hears of it, in either shape, and so does this object after a restart.
			const snap = JSON.parse(ny.liveJson);
			expect(unpackLive(JSON.parse(JSON.stringify(packLive(snap)))).silent).toEqual(ny.silent);
			expect(unpackTrains(JSON.parse(JSON.stringify(packTrains(snap, '"a"'))), []).silent).toEqual(ny.silent);
			const again = new NewYork({ get: (k) => (k === 'snapshot:nyc' ? ny.liveJson : kept.get(k)), put: () => {} });
			expect(again.silent).toEqual(ny.silent);
			quietFiles(again);
			await again.refresh((s.now = T0 + 270_000));
			expect(again.silent).toEqual(ny.silent);
			s.frozen = {};
			s.down.clear();
			await look(T0 + 5 * MIN);
			expect(lines(ny)).toEqual(['nyc:1', 'nyc:A', 'nyc:L']);
			expect(ny.silent).toEqual([]);
			expect(JSON.parse(ny.liveJson).silent).toBeUndefined();
		});

	it('stands still as a whole when every feed freezes, so the app and the companies wait', async () => {
		const s = mta();
		const { ny } = newYork();
		await ny.refresh(T0);
		s.frozen = Object.fromEntries(['', ...NYC_FEEDS].map((f) => [f, T0]));
		for (let t = 30; t <= 300; t += 30) await ny.refresh((s.now = T0 + t * 1000));
		expect(ny.at).toBeLessThanOrEqual(T0 + FROZEN_MS);
	});
});

describe('Boston’s one feed', () => {
	const routes = [
		{ id: 'Red', mode: 'subway' },
		{ id: 'Orange', mode: 'subway' },
		{ id: 'CR-Lowell', mode: 'commuter' },
		{ id: 'Boat-F1', mode: 'ferry' }
	];
	const out = (routeId: string, n: number, ago: number): Vehicle[] => Array.from({ length: n }, (_, i) => ({ id: `${routeId}${i}`, routeId, updatedAt: T0 - ago - i * 1000 }) as Vehicle);

	it('is judged kind by kind, by when its vehicles last reported', () => {
		expect(silentLines([...out('Red', 6, 5000), ...out('CR-Lowell', 6, 20_000)], routes, T0)).toEqual([]);
		expect(silentLines([...out('Red', 6, 5000), ...out('CR-Lowell', 6, 4 * MIN)], routes, T0)).toEqual(['CR-Lowell']);
		// Still frozen when its old trains have dropped out of the feed, until one reports.
		expect(silentLines(out('Red', 6, 5000), routes, T0, ['CR-Lowell'])).toEqual(['CR-Lowell']);
		expect(silentLines([...out('Red', 6, 5000), ...out('CR-Lowell', 1, 5000)], routes, T0, ['CR-Lowell'])).toEqual([]);
		// One train heard from is enough for its kind; a few boats gone quiet say nothing.
		expect(silentLines([...out('Red', 6, 9 * MIN), ...out('Orange', 1, 5000), ...out('Boat-F1', 3, 9 * MIN)], routes, T0)).toEqual([]);
	});

	it('takes frozen trains off the map and settles their cargo as unheard from, but not in the small hours', async () => {
		const at = async (now: number) => {
			const vehicle = (route: string, i: number, ago: number) => ({
				id: `${route}-${i}`,
				type: 'vehicle',
				attributes: { label: `${i}`, latitude: 42.35, longitude: -71.06, bearing: 0, current_status: 'STOPPED_AT', direction_id: 0, updated_at: new Date(now - ago).toISOString(), carriages: [], occupancy_status: null },
				relationships: { route: { data: { id: route } }, stop: { data: { id: 'place-north' } }, trip: { data: { id: `t${i}` } } }
			});
			const data = Array.from({ length: 6 }, (_, i) => [vehicle('Orange', i, 5000), vehicle('CR-Lowell', i, 6 * MIN)]).flat();
			vi.stubGlobal('fetch', async (u: string | URL) => new Response(JSON.stringify({ data: new URL(String(u)).pathname === '/vehicles' ? data : [] }), { status: 200 }));
			vi.setSystemTime(now);
			const { priv } = makeDispatcher();
			priv.net = JSON.parse(file('boston'));
			priv.dataCheckedAt = now;
			await priv.refresh(now);
			return priv;
		};
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			const day = await at(T0);
			expect(day.silent).toContain('CR-Lowell');
			expect(day.silent).not.toContain('Orange');
			expect(day.feedOf('boston').silent).toEqual(day.silent);
			expect(new Set(Object.values(day.vehicles as Record<string, Vehicle>).filter((v) => !v.source).map((v) => v.routeId))).toEqual(new Set(['Orange']));
			expect(JSON.parse(day.liveJson).silent).toEqual(day.silent);
			expect((await at(Date.parse('2026-12-15T08:00:00Z'))).silent).toEqual([]);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('the day’s upkeep', () => {
	const setup = () => {
		const { priv, db } = makeDispatcher();
		const real = db.prepare.bind(db);
		const asked: string[] = [];
		const bad = { sql: /save_backups/ as RegExp | null };
		db.prepare = ((sql: string) => {
			asked.push(sql);
			if (bad.sql?.test(sql)) throw new Error('D1_ERROR: storage timed out');
			return real(sql);
		}) as typeof db.prepare;
		const goes = () => asked.filter((x) => /INSERT OR REPLACE INTO save_backups/.test(x)).length;
		return { priv, db, bad, asked, goes };
	};

	it('tries the backup again when it fails, less and less often, and leaves the rest of the day’s jobs done', async () => {
		const { priv, bad, asked, goes } = setup();
		await priv.sweep(T0);
		expect(goes()).toBe(1);
		expect(priv.upkeep).toMatchObject({ done: { trips: '2026-12-15', companies: '2026-12-15' }, failing: { backups: { tries: 1, error: expect.stringMatching(/timed out/) } } });
		await priv.sweep(T0 + 5 * MIN);
		expect(goes()).toBe(1);
		await priv.sweep(T0 + 10 * MIN);
		await priv.sweep(T0 + 25 * MIN);
		expect(goes()).toBe(2);
		bad.sql = null;
		await priv.sweep(T0 + 30 * MIN);
		expect(goes()).toBe(3);
		expect(priv.upkeep.failing).toEqual({});
		expect(priv.upkeep.done.backups).toBe('2026-12-15');
		expect((await priv.status()).swept).toMatchObject({ day: '2026-12-15', backups: 0 });
		// Done: nothing more until tomorrow, for any of them.
		const n = asked.length;
		await priv.sweep(T0 + 60 * MIN);
		expect(asked.length).toBe(n);
		await priv.sweep(T0 + 24 * 60 * MIN);
		expect(goes()).toBe(4);
	});

	it('notes a try before it starts, so one that brings the server down isn’t run again at once', async () => {
		const { priv } = setup();
		let noted = '';
		await priv.daily('backups', '2026-12-15', T0, async () => {
			noted = priv.kv('upkeep');
			return 0;
		});
		expect(JSON.parse(noted).failing.backups).toMatchObject({ tries: 1, next: T0 + 10 * MIN });
		expect(JSON.parse(priv.kv('upkeep'))).toEqual({ done: { backups: '2026-12-15' }, failing: {} });
	});
});
