// A line some of whose trains go on down the local track (New York's 4 late in the evening): the cargo waits for
// one of those, so the planner changes trains where that is quicker.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { clearSchedules, useSchedule, type Schedule } from '../schedule';
import { buildGraph, plan } from './routing';

const st = (id: string, lat: number, routes: string[]) => ({ id, name: id.toUpperCase(), lat, lon: -71, routes });
const net = {
	stations: { a: st('a', 42.3, ['Exp']), b: st('b', 42.34, ['Exp', 'Loc']), c: st('c', 42.36, ['Exp', 'Loc']), d: st('d', 42.4, ['Exp', 'Loc']) },
	routes: [
		{ id: 'Exp', name: 'Express', mode: 'subway' },
		{ id: 'Loc', name: 'Local', mode: 'subway' }
	],
	patterns: [
		{ id: 'e1', routeId: 'Exp', direction: 0, headsign: 'D', stops: ['a', 'b', 'd'] },
		{ id: 'e2', routeId: 'Exp', direction: 0, headsign: 'D', stops: ['a', 'b', 'c', 'd'] },
		{ id: 'l1', routeId: 'Loc', direction: 0, headsign: 'D', stops: ['b', 'c', 'd'] }
	],
	childToParent: {}
} as unknown as Network;
const every = (m: number) => Array(10).fill(m);
/** `local`: of forty express trains, how many call at c. */
const timetable = (local: number) =>
	useSchedule({
		v: 1, city: 'boston', dates: {}, bands: [],
		r: {
			Exp: {
				pace: every(1),
				d: { '0': { c: [
					{ s: ['a', 'b', 'd'], t: [0, 300, 600], w: 40 - local },
					{ s: ['a', 'b', 'c', 'd'], t: [0, 300, 480, 700], w: local }
				], h: { a: every(5), b: every(5), c: every((5 * 40) / local), d: every(0) }, e: {} } }
			},
			Loc: { pace: every(1), d: { '0': { c: [{ s: ['b', 'c', 'd'], t: [0, 180, 400], w: 40 }], h: { b: every(5), c: every(5), d: every(0) }, e: {} } } }
		}
	} as unknown as Schedule);
const way = () => plan(net, buildGraph(net), 'a', 'c', { handlingMinutes: 3 })!.map((l) => `${l.routeId} ${l.from}-${l.to}`);

describe('a stretch only a few of a line’s trains go on to', () => {
	beforeAll(() => clearSchedules());
	afterAll(() => clearSchedules());
	it('is left for the line that serves it often', () => {
		timetable(1); // one in forty: 200 minutes apart
		expect(way()).toEqual(['Exp a-b', 'Loc b-c']);
	});
	it('is ridden through when most of its trains go there', () => {
		timetable(36);
		expect(way()).toEqual(['Exp a-c']);
	});
});
