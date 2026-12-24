// Trains that can't be read for a while: a whole city's, or one line's. Cargo there waits, and what it did meanwhile is
// worked out once they are back, whatever the company's other city or other lines were doing.
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { NEW_YORK } from './city/nyc';
import { newGame, projection, settle, type AlertView, type Contract, type Ctx, type GameState, type VehicleView } from './engine';
import { fixtureNet } from './fixtures';
import { buildGraph, options } from './routing';
import { reroute } from './engine/movement';

const net = fixtureNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-15T17:00:00Z'); // a Tuesday, noon in Boston
const MIN = 60_000;
const boston = (now: number): Ctx => ({ city: BOSTON, net, graph, now });
const newYork = (now: number): Ctx => ({ city: NEW_YORK, net, graph, now });
const job: Contract = { id: '2026-12-15#1', day: '2026-12-15', kind: 'parcels', goods: 'parcels', crates: 4, from: 'a1', to: 'a5', km: 3, bestMin: 12, windowMin: 30, rate: 1.6 };
const veh = (id: string, stop: string, status = 'STOPPED_AT', prevStop: string | null = null): VehicleView => ({ id, label: id, routeId: 'A', direction: 0, status, stop, prevStop, headsign: 'A5', carriages: [], tripId: `trip-${id}` });
const tick = (s: GameState, x: Ctx, vehicles: VehicleView[], silent?: string[], alerts: AlertView[] = []) => settle(s, { type: 'tick', vehicles, alerts, ...(silent ? { silent } : {}) }, x);
const other = [veh('T9', 'a2')];

/** A job from a1 to a5 on line A, just taken; `on` its train T1, seen at a2 a minute later. */
function taken(on: boolean): GameState {
	const o = options(net, graph, 'a1', 'a5', { handlingMinutes: 5 }).find((x) => x.service === 'standard' && x.legs.length === 1)!;
	let s = settle({ ...newGame(T0, 'boston'), cash: 1000 }, { type: 'accept', contract: job, option: o }, boston(T0));
	s = tick(s, boston(T0 + 10_000), on ? [veh('T1', 'a1')] : []);
	s = tick(s, boston(T0 + MIN), on ? [veh('T1', 'a2', 'STOPPED_AT', 'a1')] : []);
	expect(s.shipments[0].lots[0].state).toBe(on ? 'riding' : 'waiting');
	return s;
}
const strip = (s: GameState) => JSON.stringify({ ...s, lastTick: 0 });
function deliveredOnTime(s: GameState) {
	expect(s.shipments[0].status).toBe('delivered');
	expect(s.shipments[0].lots[0].deliveredAt! - T0).toBeLessThan(30 * MIN);
	expect(s.ledger[0].onTime).toBe(true);
}

describe('a city whose trains can’t be read, while the company’s other city runs on', () => {
	for (const on of [true, false])
		it(`catches up cargo ${on ? 'aboard a train' : 'on a platform'} there from when that city was last seen`, () => {
			let s = taken(on);
			for (let t = T0 + MIN; t < T0 + 40 * MIN; t += 30_000) s = tick(s, newYork(t), []);
			s = tick(s, boston(T0 + 40 * MIN), other);
			deliveredOnTime(s);
		});

	it('catches up both after a gap, whichever is ticked first', () => {
		let s = taken(false);
		s = tick(s, newYork(T0 + 40 * MIN), []);
		s = tick(s, boston(T0 + 40 * MIN), other);
		deliveredOnTime(s);
	});

	it('notes the time that city had got to once, and forgets it when it is back', () => {
		let s = taken(true);
		s = tick(s, newYork(T0 + 2 * MIN), []);
		expect(s.ticks).toEqual({ boston: T0 + MIN });
		const was = strip(s);
		s = tick(s, newYork(T0 + 3 * MIN), []);
		// Nothing but the clock moves, so nothing is sent or saved for it.
		expect(strip(s)).toBe(was);
		s = tick(s, boston(T0 + 3 * MIN + 15_000), [veh('T1', 'a3', 'STOPPED_AT', 'a2')]);
		s = tick(s, newYork(T0 + 3 * MIN + 15_000), []);
		expect(s.ticks).toBeUndefined();
	});

	it('keeps the home city’s time for its mail routes too', () => {
		const s = newGame(T0, 'boston');
		s.mail = [{ id: 'm', from: 'a1', to: 'a5', crates: 3, everyMin: 240, rate: 1, nextAt: T0 + 60 * MIN, runs: 0 }] as GameState['mail'];
		expect(tick(s, newYork(T0 + 5 * MIN), []).ticks).toEqual({ boston: T0 });
	});
});

describe('a line with no live data, while others have it', () => {
	const quiet = (s: GameState, from: number, to: number, alerts: AlertView[] = []) => {
		for (let t = from; t < to; t += 30_000) s = tick(s, boston(t), [], ['A'], alerts);
		return s;
	};

	for (const on of [true, false])
		it(`leaves cargo ${on ? 'aboard its train' : 'on its platform'} as it was, then catches it up`, () => {
			let s = quiet(taken(on), T0 + 2 * MIN, T0 + 40 * MIN);
			const sh = s.shipments[0];
			expect(sh.status).toBe('active');
			expect(sh.lots[0]).toMatchObject({ state: on ? 'riding' : 'waiting', silent: T0 + 2 * MIN });
			expect(sh.stranded).toBeUndefined();
			expect(s.log.some((e) => ['late', 'held', 'behind'].includes(e.code ?? ''))).toBe(false);
			// The card doesn't call it late for want of news.
			expect(projection(s, sh, T0 + 20 * MIN).status).not.toBe('late');
			s = tick(s, boston(T0 + 40 * MIN), other);
			deliveredOnTime(s);
			expect(s.shipments[0].lots[0].silent).toBeUndefined();
		});

	it('goes on following a train still running when the line is back', () => {
		let s = quiet(taken(true), T0 + 2 * MIN, T0 + 9 * MIN);
		s = tick(s, boston(T0 + 9 * MIN), [veh('T1', 'a4', 'STOPPED_AT', 'a3')]);
		expect(s.shipments[0].lots[0]).toMatchObject({ state: 'riding', vehicleId: 'T1' });
		s = tick(s, boston(T0 + 11 * MIN), [veh('T1', 'a5', 'STOPPED_AT', 'a4')]);
		deliveredOnTime(s);
	});

	it('rides on through a couple of minutes without news', () => {
		let s = quiet(taken(true), T0 + 2 * MIN, T0 + 4 * MIN);
		s = tick(s, boston(T0 + 4 * MIN), [veh('T1', 'a3', 'STOPPED_AT', 'a2')]);
		expect(s.shipments[0].lots[0]).toMatchObject({ state: 'riding', vehicleId: 'T1' });
		expect(s.shipments[0].lots[0].silent).toBeUndefined();
	});

	it('still holds cargo for an alert: those come by themselves', () => {
		const alert: AlertView = { id: 'x', effect: 'SUSPENSION', severity: 7, routes: ['A'], stops: [], short: 'Suspended', lifecycle: 'NEW' };
		const s = quiet(taken(false), T0 + 2 * MIN, T0 + 5 * MIN, [alert]);
		expect(s.shipments[0].stranded).toMatch(/Suspended/);
	});

	it('credits a way chosen meanwhile only from when it was chosen, whether the line or the whole city is out', () => {
		const chosen = T0 + 38 * MIN;
		for (const out of ['line', 'city']) {
			let s = taken(false);
			if (out === 'line') s = quiet(s, T0 + 2 * MIN, chosen);
			else for (let t = T0 + 2 * MIN; t < chosen; t += 30_000) s = tick(s, newYork(t), []);
			s = structuredClone(s);
			expect(reroute(s, boston(chosen), s.shipments[0], new Set(), new Set())).toBe(true);
			if (out === 'line') s = quiet(s, chosen + 30_000, chosen + 2 * MIN);
			s = tick(s, boston(chosen + 2 * MIN), other);
			expect(s.shipments[0].lots[0].state, out).toBe('waiting');
			expect(s.shipments[0].status, out).toBe('active');
			expect(s.shipments[0].lots[0].silent, out).toBeUndefined();
		}
	});

	it('stops at a silent line when caught up after time away, change of trains done or not', () => {
		const s = structuredClone(taken(false));
		Object.assign(s.shipments[0].lots[0], { state: 'handling', readyAt: T0 + 2 * MIN });
		const after = tick(s, boston(T0 + 40 * MIN), [], ['A']);
		expect(after.shipments[0].lots[0]).toMatchObject({ state: 'waiting', at: 'a1', silent: T0 + 2 * MIN });
	});

	it('changes nothing in the save from one tick to the next', () => {
		let s = quiet(taken(true), T0 + 2 * MIN, T0 + 5 * MIN);
		const was = strip(s);
		s = quiet(s, T0 + 5 * MIN, T0 + 10 * MIN);
		expect(strip(s)).toBe(was);
	});
});
