// New York on the real network: the pack hangs together, the board fills, routes plan through linked
// stations, and a job is taken and delivered on New York's ladder.
import { describe, expect, it } from 'vitest';
import nycNet from '../../../../static/data/cities/nyc/network.json';
import { dailyBoard } from '../contracts';
import { CARGO, LOGBOOK, newGame, optionsForContract, routeOptionsFor, settle, UPGRADES, type Ctx, type VehicleView } from '../engine';
import type { CargoKind, UpgradeKey } from '../meta';
import { cityPack, kindTier, tierIn } from '../meta';
import type { Network } from '../../netbuild';
import { buildGraph, WALK } from '../routing';
import { NEW_YORK } from './nyc';
import { checkPack } from './pack';

const net = nycNet as unknown as Network;
const graph = buildGraph(net);
// A Tuesday at 11:00 in New York.
const T0 = Date.parse('2026-12-15T16:00:00Z');
const ctx = (now = T0): Ctx => ({ city: NEW_YORK, net, graph, now });
const all = { kinds: Object.keys(CARGO) as CargoKind[], upgrades: Object.keys(UPGRADES) as UpgradeKey[], logbook: Object.keys(LOGBOOK) };

describe('New York', () => {
	it('is registered and hangs together', () => {
		expect(cityPack('nyc')).toBe(NEW_YORK);
		expect(net.city).toBe('nyc');
		expect(checkPack(NEW_YORK, all)).toEqual([]);
	});

	it('names only stations that exist in its places', () => {
		for (const id of [...(NEW_YORK.places?.presses ?? []), ...(NEW_YORK.places?.theatres ?? [])]) expect(net.stations[id], id).toBeTruthy();
	});

	it('posts a full board of New York jobs', () => {
		const board = dailyBoard(net, graph, '2026-12-15');
		expect(board.length).toBeGreaterThanOrEqual(8);
		for (const c of board) {
			expect(net.stations[c.from], c.from).toBeTruthy();
			expect(net.stations[c.to], c.to).toBeTruthy();
			if (c.client) expect(NEW_YORK.clients.some((x) => x.id === c.client)).toBe(true);
		}
		expect(board.some((c) => c.kind === 'newspapers' && NEW_YORK.places!.presses!.includes(c.from))).toBe(true);
	});

	it('walks between linked stations: Times Sq on the 7 to 42 St-Port Authority on the A', () => {
		const opts = routeOptionsFor(newGame(T0, 'nyc'), ctx(), 'nyc:701', 'nyc:A41');
		expect(opts.length).toBeGreaterThan(0);
		expect(graph['nyc:725']?.some((e) => e.routeId === WALK)).toBe(true);
	});

	it('takes a job and delivers it on trains that never stop for the night', () => {
		let s = newGame(T0, 'nyc');
		expect(tierIn(s, NEW_YORK)).toBe(0);
		const night = Date.parse('2026-12-16T08:00:00Z'); // 3 am in New York
		// A parcels job up the 1 line, Chambers St to Times Sq.
		const base = dailyBoard(net, graph, '2026-12-15').find((x) => x.kind === 'parcels')!;
		const c = { ...base, id: 'test-1', from: 'nyc:137', to: 'nyc:127', via: undefined, hours: undefined };
		const opt = optionsForContract(s, ctx(night), c).find((o) => o.legs.length === 1)!;
		expect(opt.lastCall).toBeUndefined(); // no last trains in New York
		s = settle({ ...s, cash: 500 }, { type: 'accept', contract: c, option: opt }, ctx(night));
		const leg = opt.legs[0];
		const v = (id: string, stop: string, status = 'STOPPED_AT'): VehicleView => ({
			id,
			label: id,
			routeId: leg.routeId,
			direction: 0,
			status,
			stop,
			prevStop: null,
			headsign: '',
			carriages: []
		});
		const dir = net.patterns.find((p) => p.routeId === leg.routeId && p.stops.indexOf(leg.from) >= 0 && p.stops.indexOf(leg.to) > p.stops.indexOf(leg.from))!;
		const train = { ...v('t1', leg.from), direction: dir.direction, headsign: dir.headsign };
		let t = night + 10 * 60_000;
		s = settle(s, { type: 'tick', vehicles: [train], alerts: [] }, ctx(t));
		t += 30 * 60_000;
		s = settle(s, { type: 'tick', vehicles: [{ ...train, stop: leg.to }], alerts: [] }, ctx(t));
		expect(s.shipments[0].status).toBe('delivered');
		expect(s.ledger[0].city).toBeUndefined(); // home-city work carries no city
		expect(s.log.some((e) => e.code === 'night')).toBe(false);
	});
});
