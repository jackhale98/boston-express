// A synthetic city shaped like Boston's network, for balance simulation: four subway lines crossing
// downtown, two streetcar branches, and a Commuter Rail line reaching 40 km out.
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
	const line = (id: string, mode: 'subway' | 'light' | 'commuter', pts: [string, number, number][]) => {
		routes.push({ id, name: `${id} line`, short: id, color: '#333', textColor: '#fff', type: mode === 'commuter' ? 2 : mode === 'light' ? 0 : 1, mode, directionNames: ['Out', 'In'], directionDestinations: [pts[pts.length - 1][0], pts[0][0]], sort: routes.length });
		const stops = pts.map(([n, x, y]) => add(n, x, y, id));
		patterns.push({ id: `${id}-0`, routeId: id, direction: 0, headsign: pts[pts.length - 1][0], stops });
		patterns.push({ id: `${id}-1`, routeId: id, direction: 1, headsign: pts[0][0], stops: [...stops].reverse() });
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
	return { version: 4, fetchedAt: 1, routes, stations, patterns, childToParent: {}, shapes: {} };
}
