// A small made-up network for tests and the balance simulator: two subway lines that cross,
// a light-rail line a short cart ride from the second, and a Commuter Rail line with a downtown hub.
import type { Network, Pattern } from '../network.svelte';

const st = (id: string, lat: number, lon: number, routes: string[]) => ({ id, name: id.toUpperCase(), lat, lon, routes });

function both(id: string, routeId: string, stops: string[], a: string, b: string): Pattern[] {
	return [
		{ id: `${id}0`, routeId, direction: 0, headsign: b, stops },
		{ id: `${id}1`, routeId, direction: 1, headsign: a, stops: [...stops].reverse() }
	];
}

export function fixtureNet(): Network {
	const route = (id: string, mode: 'subway' | 'light' | 'commuter', sort: number) => ({
		id,
		name: `${id} Line`,
		short: id.slice(0, 2),
		color: '#336',
		textColor: '#fff',
		type: mode === 'commuter' ? 2 : mode === 'light' ? 0 : 1,
		mode,
		directionNames: ['Out', 'In'],
		directionDestinations: ['out', 'in'],
		sort
	});
	return {
		version: 4,
		fetchedAt: 1,
		routes: [route('A', 'subway', 1), route('B', 'subway', 2), route('D', 'light', 3), route('E', 'light', 4), route('CR-C', 'commuter', 5)],
		stations: {
			a1: st('a1', 42.36, -71.1, ['A', 'CR-C', 'E']),
			a2: st('a2', 42.36, -71.09, ['A']),
			a3: st('a3', 42.36, -71.08, ['A', 'B']),
			a4: st('a4', 42.36, -71.07, ['A']),
			a5: st('a5', 42.36, -71.06, ['A', 'CR-C']),
			b1: st('b1', 42.39, -71.08, ['B']),
			b2: st('b2', 42.375, -71.08, ['B']),
			b4: st('b4', 42.345, -71.08, ['B']),
			b5: st('b5', 42.33, -71.08, ['B']),
			w: st('w', 42.3455, -71.0775, ['D']),
			d2: st('d2', 42.34, -71.06, ['D']),
			d3: st('d3', 42.335, -71.04, ['D']),
			f1: st('f1', 42.36, -71.25, ['CR-C', 'E']),
			f2: st('f2', 42.36, -71.4, ['CR-C', 'E'])
		},
		patterns: [
			...both('A', 'A', ['a1', 'a2', 'a3', 'a4', 'a5'], 'A1', 'A5'),
			...both('B', 'B', ['b1', 'b2', 'a3', 'b4', 'b5'], 'B1', 'B5'),
			...both('D', 'D', ['w', 'd2', 'd3'], 'W', 'D3'),
			...both('C', 'CR-C', ['a5', 'a1', 'f1', 'f2'], 'A5', 'F2'),
			// A slow streetcar out to the far suburbs: the cheap alternative to the Commuter Rail.
			...both('E', 'E', ['a1', 'f1', 'f2'], 'A1', 'F2')
		],
		childToParent: {},
		shapes: {}
	};
}

/**
 * The same made-up network with boats and buses: a frequent bus from a terminal no train reaches
 * (with kerbside stops folded into its hops), a Silver Line run, a year-round ferry from a far landing
 * to the downtown wharf station, and a seasonal ferry.
 */
export function fixtureNetModes(): Network {
	const net = fixtureNet();
	const extra = (id: string, mode: 'bus' | 'ferry', sort: number, seasonal = false) => ({
		id,
		name: mode === 'bus' ? (id === '741' ? 'SL1' : `Route ${id}`) : `${id} ferry`,
		short: id,
		color: mode === 'ferry' ? '#008eaa' : '#ffc72c',
		textColor: '#000',
		type: mode === 'ferry' ? 4 : 3,
		mode,
		directionNames: ['Out', 'In'],
		directionDestinations: ['out', 'in'],
		sort,
		...(seasonal ? { seasonal: true } : {})
	});
	net.version = 5;
	net.routes.push(extra('28', 'bus', 10), extra('741', 'bus', 11), extra('Boat-F1', 'ferry', 20), extra('Boat-F6', 'ferry', 21, true));
	const add = (id: string, lat: number, lon: number, routes: string[]) => {
		net.stations[id] ??= st(id, lat, lon, []);
		for (const r of routes) if (!net.stations[id].routes.includes(r)) net.stations[id].routes.push(r);
	};
	add('nub', 42.322, -71.095, ['28']);
	add('b5', 0, 0, ['28']);
	add('a3', 0, 0, ['28']);
	add('d3', 0, 0, ['741']);
	add('a5', 0, 0, ['741', 'Boat-F1', 'Boat-F6']);
	add('hing', 42.25, -70.92, ['Boat-F1']);
	add('win', 42.37, -70.97, ['Boat-F6']);
	const busBoth = (id: string, routeId: string, stops: string[], hopKm: number[]): Pattern[] => [
		{ id: `${id}0`, routeId, direction: 0, headsign: stops[stops.length - 1].toUpperCase(), stops, hopKm },
		{ id: `${id}1`, routeId, direction: 1, headsign: stops[0].toUpperCase(), stops: [...stops].reverse(), hopKm: [...hopKm].reverse() }
	];
	net.patterns.push(
		...busBoth('R28', '28', ['nub', 'b5', 'a3'], [1.6, 3.6]),
		...busBoth('SL1', '741', ['d3', 'a5'], [2.8]),
		...both('F1', 'Boat-F1', ['hing', 'a5'], 'HING', 'A5'),
		...both('F6', 'Boat-F6', ['win', 'a5'], 'WIN', 'A5')
	);
	net.passThrough = { '28|kerb-1': 'b5', '28|kerb-2': 'a3' };
	return net;
}
