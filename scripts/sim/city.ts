// A synthetic city shaped like Boston's network, for balance simulation: four subway lines crossing
// downtown, two streetcar branches, a Commuter Rail line reaching 40 km out, two frequent buses from
// terminals no train reaches, and two ferries (a long one down the harbor, a short hop across it).
import type { Network, Pattern, Route, Station } from '../../src/lib/network.svelte';

const LAT0 = 42.36,
	LON0 = -71.06;
const KM_LAT = 1 / 111,
	KM_LON = 1 / 82;

export function cityNet(): Network {
	const stations: Record<string, Station> = {};
	const patterns: Pattern[] = [];
	const routes: Route[] = [];
	const add = (id: string, x: number, y: number, route: string) => {
		const s = (stations[id] ??= { id, name: id, lat: +(LAT0 + y * KM_LAT).toFixed(5), lon: +(LON0 + x * KM_LON).toFixed(5), routes: [] });
		if (!s.routes.includes(route)) s.routes.push(route);
		return id;
	};
	const TYPE = { subway: 1, light: 0, commuter: 2, bus: 3, ferry: 4 } as const;
	const line = (id: string, mode: keyof typeof TYPE, pts: [string, number, number][]) => {
		routes.push({ id, name: mode === 'bus' ? `Route ${id}` : `${id} line`, short: id, color: '#333', textColor: '#fff', type: TYPE[mode], mode, directionNames: ['Out', 'In'], directionDestinations: [pts[pts.length - 1][0], pts[0][0]], sort: routes.length });
		const stops = pts.map(([n, x, y]) => add(n, x, y, id));
		// Buses wind along streets: a quarter longer than the straight line between hubs.
		const hopKm = mode === 'bus' ? pts.slice(1).map(([, x, y], i) => +(Math.hypot(x - pts[i][1], y - pts[i][2]) * 1.25).toFixed(2)) : undefined;
		patterns.push({ id: `${id}-0`, routeId: id, direction: 0, headsign: pts[pts.length - 1][0], stops, ...(hopKm ? { hopKm } : {}) });
		patterns.push({ id: `${id}-1`, routeId: id, direction: 1, headsign: pts[0][0], stops: [...stops].reverse(), ...(hopKm ? { hopKm: [...hopKm].reverse() } : {}) });
	};
	const radial = (prefix: string, dx: number, dy: number, n: number, spacing = 1.1): [string, number, number][] =>
		Array.from({ length: n }, (_, i) => [`${prefix}${i + 1}`, dx * spacing * (i + 1), dy * spacing * (i + 1)] as [string, number, number]);
	// Downtown core shared by lines.
	const PARK: [string, number, number] = ['Park', 0, 0];
	const DTX: [string, number, number] = ['Dtx', 0.5, -0.2];
	const GOV: [string, number, number] = ['Gov', 0.3, 0.6];
	line('Red', 'subway', [...radial('RedN', -0.7, 0.7, 6).reverse(), PARK, DTX, ...radial('RedS', 0.2, -1, 7)]);
	line('Orange', 'subway', [...radial('OrN', 0.1, 1, 6).reverse(), GOV, DTX, ...radial('OrS', -0.4, -1, 8)]);
	line('Blue', 'subway', [GOV, ...radial('Bl', 1, 0.5, 7)]);
	line('Green', 'light', [GOV, PARK, ...radial('GrW', -1, -0.15, 6)]);
	line('GreenE', 'light', [PARK, ...radial('GrE', -0.6, -0.7, 6)]);
	line('CR-West', 'commuter', [DTX, ['OrS2', -0.8, -2.2], ...radial('Far', -1, -0.4, 6, 6)]);
	add('OrS2', -0.8, -2.2, 'CR-West');
	line('28', 'bus', [['BusT', -2.5, -5], ['OrS4', -1.76, -4.4], ['RedS2', 0.44, -2.2], DTX]);
	line('741', 'bus', [['Air', 3, 1.5], ['Bl2', 2.2, 1.1], DTX]);
	line('Boat-F1', 'ferry', [['Hing', 10, -12], GOV]);
	line('Boat-F4', 'ferry', [['Navy', 0.8, 2.2], GOV]);
	return { version: 5, fetchedAt: 1, routes, stations, patterns, childToParent: {}, shapes: {} };
}
