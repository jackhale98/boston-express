// The trip's story: the engine records what happened to each shipment on its way, beat by beat.
import { describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { BOSTON } from './city/boston';
import { capacity, ENGINE_VERSION, handlingMinutes, migrate, newGame, settle, STORY_CAP, storyLegs, storyLines, trainOn, type AlertView, type Contract, type Ctx, type GameEvent, type GameState, type VehicleView } from './engine';
import { buildGraph, options } from './routing';

// Line A runs s1-s2-s3-s4, line B s3-s5-s6, and line C s1-s7-s5: another way round when A is down.
function storyNet(): Network {
	const st = (id: string, lat: number, lon: number, routes: string[]) => ({ id, name: id.toUpperCase(), lat, lon, routes });
	const route = (id: string, sort: number) => ({ id, name: `${id} Line`, short: id, color: '#333', textColor: '#fff', type: 1, mode: 'subway' as const, directionNames: ['S', 'N'], directionDestinations: ['out', 'in'], sort });
	return {
		version: 3,
		fetchedAt: 0,
		routes: [route('A', 1), route('B', 2), route('C', 3)],
		stations: {
			s1: st('s1', 42.36, -71.1, ['A', 'C']),
			s2: st('s2', 42.36, -71.08, ['A']),
			s3: st('s3', 42.36, -71.06, ['A', 'B']),
			s4: st('s4', 42.36, -71.04, ['A']),
			s5: st('s5', 42.34, -71.06, ['B', 'C']),
			s6: st('s6', 42.32, -71.06, ['B']),
			s7: st('s7', 42.33, -71.1, ['C'])
		},
		patterns: [
			{ id: 'A0', routeId: 'A', direction: 0, headsign: 'S4', stops: ['s1', 's2', 's3', 's4'] },
			{ id: 'A1', routeId: 'A', direction: 1, headsign: 'S1', stops: ['s4', 's3', 's2', 's1'] },
			{ id: 'B0', routeId: 'B', direction: 0, headsign: 'S6', stops: ['s3', 's5', 's6'] },
			{ id: 'B1', routeId: 'B', direction: 1, headsign: 'S3', stops: ['s6', 's5', 's3'] },
			{ id: 'C0', routeId: 'C', direction: 0, headsign: 'S5', stops: ['s1', 's7', 's5'] },
			{ id: 'C1', routeId: 'C', direction: 1, headsign: 'S1', stops: ['s5', 's7', 's1'] }
		],
		childToParent: {},
		shapes: {}
	};
}

const net = storyNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-17T16:00:00Z'); // 11 am in Boston, a Thursday
const MIN = 60_000;
const ctx = (now: number): Ctx => ({ city: BOSTON, net, graph, now });
const veh = (id: string, routeId: string, stop: string, extra: Partial<VehicleView> = {}): VehicleView => ({
	id,
	label: id,
	routeId,
	direction: 0,
	status: 'STOPPED_AT',
	stop,
	prevStop: null,
	headsign: '',
	carriages: [],
	tripId: `trip-${id}`,
	...extra
});
const job = (crates = 4): Contract => ({ id: 'd#1', day: '2026-12-17', kind: 'parcels', goods: 'parcels', crates, from: 's1', to: 's6', km: 4, bestMin: 25, windowMin: 60, rate: 1.6 });
/** The standard way by A then B. */
const viaA = () => options(net, graph, 's1', 's6').find((o) => o.service === 'standard' && o.legs[0].routeId === 'A' && o.legs.length === 2)!;
const codes = (s: GameState) => (s.shipments[0].story ?? []).map((b) => b[1]).join('');
const tick = (vehicles: VehicleView[], alerts: AlertView[] = []): GameEvent => ({ type: 'tick', vehicles, alerts });

function taken(crates = 4): GameState {
	let s = newGame(T0);
	s.cash = 1000;
	s = settle(s, { type: 'accept', contract: job(crates), option: viaA() }, ctx(T0));
	return s;
}

describe('the trip’s story', () => {
	it('records a ride with a change: boarded, off to change, a train missed while the porters had it, boarded again, delivered', () => {
		let s = taken();
		s = settle(s, tick([veh('a1', 'A', 's1', { carriages: [{ pct: 70 }, { pct: 50 }] })]), ctx(T0 + MIN));
		s = settle(s, tick([veh('a1', 'A', 's3')]), ctx(T0 + 6 * MIN));
		// A B train pulls out a minute after the cargo got off: the porters weren't done.
		s = settle(s, tick([veh('b1', 'B', 's5', { status: 'IN_TRANSIT_TO', prevStop: 's3', leftAt: T0 + 7 * MIN })]), ctx(T0 + 7.5 * MIN));
		// Seen again further on: the same missed train is not noted twice.
		s = settle(s, tick([veh('b1', 'B', 's5', { status: 'IN_TRANSIT_TO', prevStop: 's3', leftAt: T0 + 7 * MIN })]), ctx(T0 + 7.7 * MIN));
		const after = T0 + (6 + handlingMinutes(0) + 1) * MIN;
		s = settle(s, tick([veh('b2', 'B', 's3')]), ctx(after));
		s = settle(s, tick([veh('b2', 'B', 's6')]), ctx(after + 5 * MIN));
		const sh = s.shipments[0];
		expect(sh.status).toBe('delivered');
		expect(codes(s)).toBe('bxmbd');
		const [b1, x, m, b2, d] = sh.story!;
		expect(b1).toEqual([1, 'b', 's1', 'A', 'a1', 4, 60]);
		expect(x).toEqual([6, 'x', 's3']);
		expect(m.slice(0, 4)).toEqual([8, 'm', 's3', 'b1']);
		expect(b2.slice(0, 5)).toEqual([Math.round((after - T0) / MIN), 'b', 's3', 'B', 'b2']);
		expect(d[1]).toBe('d');
		expect(d[2]).toBe('s6');
		expect(d[3]).toBe(sh.onTime ? (d[0] <= sh.window * 0.75 ? 'e' : 'o') : 'l');
		// In words, starting with the job taken in.
		const lines = storyLines(net, sh);
		expect(lines.map((l) => l.code).join('')).toBe('kbxmbd');
		expect(lines[0].text).toBe('Taken in');
		expect(lines[0].station).toBe('s1');
		expect(lines[1].text).toMatch(/Boarded A Line a1 \(busy, 60% full\)/);
		expect(lines[3].text).toMatch(/Just missed train b1/);
		expect(lines.at(-1)!.tone).toBe(sh.onTime ? 'good' : 'warn');
		// The labels on the route: the line it changed to, and the delivery against its window.
		expect(lines[1].short).toBe('Boarded, 60% full');
		expect(lines[2].short).toBe('Changed to B Line');
		expect(lines.at(-1)!.short).toMatch(new RegExp(`^Delivered (early|on time|late), ${d[0]} of ${sh.window} min$`));
		// The way it went: A to the change, then B to the door.
		expect(storyLegs(net, sh).map((g) => [g.routeId, g.stops.join(' ')])).toEqual([
			['A', 's1 s2 s3'],
			['B', 's3 s5 s6']
		]);
	});

	it('records a split: the part that didn’t fit, each part boarding its own train, and the first part arriving', () => {
		const crates = capacity(0) + 3;
		let s = taken(crates);
		s = settle(s, tick([veh('a1', 'A', 's1')]), ctx(T0 + MIN));
		expect(s.shipments[0].lots).toHaveLength(2);
		// The full train still standing there leaves the rest behind: that's the split, not more news.
		s = settle(s, tick([veh('a1', 'A', 's1')]), ctx(T0 + 1.5 * MIN));
		expect(codes(s)).toBe('sb');
		expect(s.shipments[0].story![0]).toEqual([1, 's', 's1', 3]);
		// The next A train takes the rest while the first part changes at S3.
		s = settle(s, tick([veh('a2', 'A', 's1'), veh('a1', 'A', 's3')]), ctx(T0 + 4 * MIN));
		expect(codes(s)).toBe('sbxb');
		s = settle(s, tick([veh('b1', 'B', 's3'), veh('a2', 'A', 's3')]), ctx(T0 + 12 * MIN));
		s = settle(s, tick([veh('b1', 'B', 's6'), veh('b2', 'B', 's3')]), ctx(T0 + 18 * MIN));
		s = settle(s, tick([veh('b2', 'B', 's6')]), ctx(T0 + 30 * MIN));
		expect(s.shipments[0].status).toBe('delivered');
		expect(codes(s)).toBe('sbxbbabd');
		const story = s.shipments[0].story!;
		expect(story.find((b) => b[1] === 'a')).toEqual([18, 'a', 's6', capacity(0)]);
		expect(storyLines(net, s.shipments[0]).find((l) => l.code === 's')!.text).toBe('Split: 3 crates didn’t fit and waited for later trains');
	});

	it('records a train that came and left it behind for want of room, counting the trains', () => {
		let s = taken(capacity(0));
		// Another job fills train a1 first.
		s = settle(s, { type: 'accept', contract: { ...job(capacity(0)), id: 'd#2' }, option: viaA() }, ctx(T0));
		s = settle(s, tick([veh('a1', 'A', 's1')]), ctx(T0 + MIN));
		const behind = s.shipments.find((x) => x.lots[0].state === 'waiting')!;
		s = settle(s, tick([veh('a1', 'A', 's1')]), ctx(T0 + 1.5 * MIN));
		s = settle(s, tick([veh('a9', 'A', 's1', { carriages: [{ pct: 20 }] }), veh('a1', 'A', 's2')]), ctx(T0 + 2 * MIN));
		const sh = s.shipments.find((x) => x.id === behind.id)!;
		// a9 had room: it boarded. Before it, a1 came and went full.
		expect(sh.story!.map((b) => b[1]).join('')).toBe('lb');
		expect(sh.story![0]).toEqual([1, 'l', 's1', 'f', 'a1', 1]);
		expect(storyLines(net, sh)[1].text).toBe('Left behind 1 min: no room on a train (a1)');
	});

	it('records a hold by an alert once, a reroute, and the ride the other way', () => {
		let s = taken();
		const down: AlertView = { id: 'al1', effect: 'SUSPENSION', severity: 7, routes: ['A'], stops: [], short: 'No A trains: signal problem', lifecycle: 'NEW' };
		for (let k = 1; k <= 4; k++) s = settle(s, tick([veh('c1', 'C', 's7')], [down]), ctx(T0 + k * MIN));
		expect(s.shipments[0].stranded).toMatch(/No A trains/);
		expect(codes(s)).toBe('h');
		expect(s.shipments[0].story![0]).toEqual([1, 'h', 's1', 'A', 'No A trains: signal problem']);
		s = settle(s, { type: 'reroute', shipmentId: s.shipments[0].id, avoidRoutes: ['A'] }, ctx(T0 + 5 * MIN));
		expect(codes(s)).toBe('hr');
		const r = s.shipments[0].story![1];
		expect(r.slice(0, 4)).toEqual([5, 'r', 's1', 0]);
		expect(r[4]).toBe(s.shipments[0].tariff - viaA().tariff);
		s = settle(s, tick([veh('c2', 'C', 's1')], [down]), ctx(T0 + 6 * MIN));
		s = settle(s, tick([veh('c2', 'C', 's5')], [down]), ctx(T0 + 12 * MIN));
		s = settle(s, tick([veh('b5', 'B', 's5')], [down]), ctx(T0 + 20 * MIN));
		s = settle(s, tick([veh('b5', 'B', 's6')], [down]), ctx(T0 + 24 * MIN));
		expect(s.shipments[0].status).toBe('delivered');
		expect(codes(s)).toBe('hrbxbd');
		const lines = storyLines(net, s.shipments[0]);
		expect(lines[1].text).toBe('Held 4 min: A Line, No A trains: signal problem');
		expect(lines[1].short).toBe('Held 4 min: A Line alert');
		expect(lines[2].text).toMatch(/^You rerouted it/);
		// The way it really went, not the A Line it was planned on.
		expect(storyLegs(net, s.shipments[0]).map((g) => [g.routeId, g.from, g.to])).toEqual([
			['C', 's1', 's5'],
			['B', 's5', 's6']
		]);
	});

	it('records a hold when trains run past the platform without calling', () => {
		let s = newGame(T0);
		s.cash = 1000;
		const o = options(net, graph, 's2', 's4').find((x) => x.service === 'standard' && x.legs.length === 1)!;
		s = settle(s, { type: 'accept', contract: { ...job(), from: 's2', to: 's4' }, option: o }, ctx(T0));
		const by = (id: string) => veh(id, 'A', 's3', { status: 'IN_TRANSIT_TO', prevStop: 's1' });
		s = settle(s, tick([by('a1')]), ctx(T0 + 2 * MIN));
		s = settle(s, tick([by('a2')]), ctx(T0 + 4 * MIN));
		s = settle(s, tick([by('a2')]), ctx(T0 + 5 * MIN));
		expect(codes(s)).toBe('p');
		expect(s.shipments[0].story![0]).toEqual([4, 'p', 's2', 'A']);
	});

	it('records cargo put off a train that turned back short', () => {
		let s = taken();
		s = settle(s, tick([veh('a1', 'A', 's1')]), ctx(T0 + MIN));
		s = settle(s, tick([veh('a1', 'A', 's2', { direction: 1, tripId: 'other' })]), ctx(T0 + 3 * MIN));
		expect(codes(s)).toBe('bo');
		expect(s.shipments[0].story![1]).toEqual([3, 'o', 's2', 't', 's3']);
		expect(storyLines(net, s.shipments[0])[2].text).toBe('Put off here: its train turned back short of S3');
		expect(storyLines(net, s.shipments[0])[2].short).toBe('Put off: train turned back');
		// The ride it had, s1 to where it was put off.
		expect(storyLegs(net, s.shipments[0]).map((g) => g.stops.join(' '))).toEqual(['s1 s2']);
	});

	it('marks what was estimated while no one watched', () => {
		let s = taken();
		s = settle(s, { type: 'catchup' }, ctx(T0 + 3 * 3600_000));
		const sh = s.shipments[0];
		expect(sh.status).toBe('delivered');
		expect(codes(s)).toBe('xd');
		expect(sh.story![0].at(-1)).toBe(1);
		expect(sh.story![1].at(-1)).toBe(1);
		expect(storyLines(net, sh).at(-1)!.text).toMatch(/dispatcher’s estimate/);
	});

	it('is the same from the same inputs, however the save travels between them (phone and server)', () => {
		const events: [GameEvent, number][] = [
			[{ type: 'accept', contract: job(capacity(0) + 2), option: viaA() }, T0],
			[tick([veh('a1', 'A', 's1', { carriages: [{ pct: 40 }] })]), T0 + MIN],
			[tick([veh('a1', 'A', 's1')]), T0 + 1.5 * MIN],
			[tick([veh('a2', 'A', 's1'), veh('a1', 'A', 's3')]), T0 + 6 * MIN],
			[tick([veh('b1', 'B', 's5', { status: 'IN_TRANSIT_TO', prevStop: 's3', leftAt: T0 + 6.5 * MIN }), veh('a2', 'A', 's3')]), T0 + 7 * MIN],
			[{ type: 'catchup' }, T0 + 3 * 3600_000]
		];
		const run = (wire: boolean) => {
			let s = newGame(T0);
			s.cash = 1000;
			for (const [ev, t] of events) {
				s = settle(s, ev, ctx(t));
				// The server stores and sends the save as JSON.
				if (wire) s = JSON.parse(JSON.stringify(s));
			}
			return s.shipments[0].story;
		};
		const phone = run(false);
		const server = run(true);
		expect(phone!.length).toBeGreaterThan(4);
		expect(server).toEqual(phone);
		expect(run(false)).toEqual(phone);
	});

	it('keeps room for the delivery however much happens', () => {
		let s = taken();
		const sh = s.shipments[0];
		sh.story = Array.from({ length: STORY_CAP - 1 }, (_, i) => [i, 'h', `s${i}`, 'A', 'x'] as never);
		s = settle(s, { type: 'catchup' }, ctx(T0 + 3 * 3600_000));
		expect(s.shipments[0].story).toHaveLength(STORY_CAP);
		expect(s.shipments[0].story!.at(-1)![1]).toBe('d');
	});

	it('leaves shipments from before stories without one, and brings saves up to date untouched', () => {
		const old = taken();
		delete old.shipments[0].story;
		const s = migrate({ ...old, v: 14 }, T0 + MIN);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(s.shipments[0].story).toBeUndefined();
		expect(storyLines(net, s.shipments[0])).toEqual([]);
	});

	it('names a train by its number, or by when it set out', () => {
		expect(trainOn('Red Line', '1854')).toBe('Red Line 1854');
		expect(trainOn('4 train', '3:48 pm')).toBe('the 3:48 pm 4 train');
		expect(trainOn('4 train')).toBe('4 train');
		let s = taken();
		s = settle(s, tick([veh('a1', 'A', 's1', { label: '3:48 pm' })]), ctx(T0 + MIN));
		const sh = s.shipments[0];
		expect(s.log.find((l) => l.code === 'loaded')!.text).toMatch(/crates loaded on the 3:48 pm A Line at S1\.$/);
		expect(storyLines(net, sh)[1].text).toMatch(/^Boarded the 3:48 pm A Line/);
		sh.story!.push([2, 'l', 's3', 'f', '4:02 pm', 1], [3, 'm', 's3', '4:10 pm', 2]);
		expect(storyLines(net, sh).slice(2).map((l) => l.text)).toEqual([expect.stringMatching(/no room on the 4:02 pm$/), expect.stringMatching(/^Just missed the 4:10 pm: /)]);
	});
});
