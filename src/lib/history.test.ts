import { describe, expect, it } from 'vitest';
import type { Network } from './network.svelte';
import { lineSummary, pathBetween, stationsOf, tripTime, type Segments } from './history';

const net = {
	version: 4,
	fetchedAt: 0,
	routes: [
		{ id: 'Red', name: 'Red Line', short: 'RL', color: '#f00', textColor: '#fff', type: 1, mode: 'subway', directionNames: ['S', 'N'], directionDestinations: ['South', 'North'], sort: 1 },
		{ id: 'Green-B', name: 'Green Line B', short: 'B', color: '#0f0', textColor: '#fff', type: 0, mode: 'light', directionNames: ['W', 'E'], directionDestinations: ['West', 'East'], sort: 2 }
	],
	stations: {
		a: { id: 'a', name: 'A', lat: 0, lon: 0, routes: ['Red'] },
		b: { id: 'b', name: 'B', lat: 0, lon: 0, routes: ['Red'] },
		c: { id: 'c', name: 'C', lat: 0, lon: 0, routes: ['Red'] },
		d: { id: 'd', name: 'D', lat: 0, lon: 0, routes: ['Red'] },
		g: { id: 'g', name: 'G', lat: 0, lon: 0, routes: ['Green-B'] }
	},
	patterns: [
		{ id: 'R0', routeId: 'Red', direction: 0, headsign: 'C', stops: ['a', 'b', 'c'] },
		{ id: 'R0b', routeId: 'Red', direction: 0, headsign: 'D', stops: ['a', 'b', 'd'] },
		{ id: 'R1', routeId: 'Red', direction: 1, headsign: 'A', stops: ['c', 'b', 'a'] },
		{ id: 'G0', routeId: 'Green-B', direction: 0, headsign: 'G', stops: ['g'] }
	],
	childToParent: {},
	shapes: {}
} as unknown as Network;

const seg: Segments = {
	'0': {
		'a>b': Array.from({ length: 24 }, () => [100, 120, 160] as [number, number, number]),
		'b>c': Array.from({ length: 24 }, (_, h) => (h === 3 ? null : ([200, 230, 260] as [number, number, number])))
	}
};

describe('history helpers', () => {
	it('finds direction and stops between two stations', () => {
		expect(pathBetween(net, 'Red', 'a', 'c')).toEqual({ dir: 0, stops: ['a', 'b', 'c'] });
		expect(pathBetween(net, 'Red', 'c', 'a')).toEqual({ dir: 1, stops: ['c', 'b', 'a'] });
		expect(pathBetween(net, 'Red', 'c', 'd')).toBeNull();
	});

	it('lists a line’s stations once, main line first', () => {
		expect(stationsOf(net, 'Red')).toEqual(['a', 'b', 'c', 'd']);
	});

	it('sums medians and combines spreads', () => {
		const r = tripTime(seg, 0, ['a', 'b', 'c'], 8)!;
		expect(r.mid).toBe(350);
		expect(r.hi).toBeCloseTo(350 + Math.sqrt(40 ** 2 + 30 ** 2));
		expect(r.lo).toBeCloseTo(350 - Math.sqrt(20 ** 2 + 30 ** 2));
	});

	it('borrows a neighbouring hour for a gap and gives up on unknown segments', () => {
		expect(tripTime(seg, 0, ['a', 'b', 'c'], 3)?.mid).toBe(350);
		expect(tripTime(seg, 0, ['a', 'b', 'd'], 8)).toBeNull();
	});

	it('summarises a line', () => {
		const s = lineSummary({ dirs: { '0': { from: 'a', to: 'c', days: [['2026-01-01', 600, 900]] } }, regularity: [['2026-01-01', 0.8]] });
		expect(s).toEqual({ trip: 600, spread: 1.5, regularity: 0.8 });
	});
});
