// New York's buses: ids, the live feed read through the stop list, and alerts.
import { describe, expect, it } from 'vitest';
import { busWaits, nycBusAlerts, nycBuses, type BusStops, type RtEntity } from './gtfsrt';
import { isBusId, nycBusId, type Network } from './netbuild';
import { isBusRoute, reliability } from './game/routing';
import { routeFamily } from './game/engine/movement';
import { routeName } from './game/engine/text';

const T = Date.parse('2026-12-22T21:00:00Z');
const st = (id: string, lat: number, lon: number) => ({ id, name: id.slice(4), lat, lon, routes: ['nyc:B-M15-SBS'] });
const net = {
	routes: [
		{ id: 'nyc:B-M15-SBS', name: 'M15 Select Bus', short: 'M15', mode: 'bus', directionNames: ['Northbound', 'Southbound'], directionDestinations: ['Uptown', 'South Ferry'] },
		{ id: 'nyc:B-M42', name: 'M42 bus', short: 'M42', mode: 'bus', directionNames: ['', ''], directionDestinations: ['', ''] }
	],
	stations: { 'nyc:A': st('nyc:A', 40.7, -74), 'nyc:B': st('nyc:B', 40.72, -74) },
	patterns: [{ id: 'p', routeId: 'nyc:B-M15-SBS', direction: 0, headsign: 'Uptown', stops: ['nyc:A', 'nyc:B'] }],
	childToParent: {}
} as unknown as Network;
const stops: BusStops = { 'M15+': { at: { '1': ['nyc:A', 40.7, -74.001], '3': ['nyc:B', 40.72, -74] }, via: { '2': 'nyc:B' } } };
const bus = (stopId: string, lat: number, lon: number, more: Partial<NonNullable<RtEntity['vehicle']>> = {}, route = 'M15+'): RtEntity => ({
	id: 'MTA NYCT_6204',
	vehicle: { trip: { tripId: 'OF_D6-Weekday-128500_SBS15_454', routeId: route, direction: 0 }, stopId, position: { lat, lon }, timestamp: T / 1000, train: { id: 'MTA NYCT_6204' }, ...more }
});
const read = (e: RtEntity, prev = {}, now = T) => nycBuses({ entities: [e] }, net, stops, prev, now);

describe('New York’s bus ids', () => {
	it('carry no plus sign, and read as buses wherever Boston’s numbers do', () => {
		expect(nycBusId('M15+')).toBe('nyc:B-M15-SBS');
		expect(nycBusId('BX9')).toBe('nyc:B-BX9');
		for (const id of ['28', '741', 'nyc:B-M15-SBS', 'nyc:B-BX9']) expect(isBusId(id) && isBusRoute(id) && routeFamily(id) === 'bus').toBe(true);
		for (const id of ['Red', 'nyc:B', 'nyc:B12', 'nyc:CR-LI1', 'nyc:NF-ER', 'Boat-F1']) expect(isBusId(id)).toBe(false);
		expect(reliability('nyc:B-M42')).toBeLessThan(reliability('nyc:NF-ER'));
	});
	it('say "bus" once', () => {
		expect(routeName(net, 'nyc:B-M42')).toBe('M42 bus');
		expect(routeName(net, 'nyc:B-M15-SBS')).toBe('M15 Select Bus');
	});
});

describe('the live bus feed', () => {
	it('puts a bus on its way to a kerb between stations on its way to the next station', () => {
		const v = read(bus('2', 40.71, -74))['nyc:B6204'];
		expect(v).toMatchObject({ routeId: 'nyc:B-M15-SBS', label: '6204', direction: 0, stop: 'nyc:B', status: 'IN_TRANSIT_TO', headsign: 'Uptown', lat: 40.71 });
	});
	it('stands it at a station when it is at that station’s kerb, and remembers when it left', () => {
		const at = read(bus('1', 40.7001, -74.001));
		expect(at['nyc:B6204']).toMatchObject({ stop: 'nyc:A', status: 'STOPPED_AT' });
		const later = read(bus('2', 40.703, -74, { timestamp: T / 1000 + 30 }), at, T + 30_000)['nyc:B6204'];
		expect(later).toMatchObject({ prevStop: 'nyc:A', stop: 'nyc:B', leftAt: T + 30_000 });
	});
	it('sends a bus whose trip hasn’t begun to the start of its route, not standing where it happens to pass', () => {
		const at = (min: number) => read(bus('3', 40.72, -74, { trip: { tripId: `OF_D6-Weekday-${String(min).padStart(4, '0')}00_SBS15_454`, routeId: 'M15+', direction: 0 } }))['nyc:B6204'];
		// It is 4 pm, 960 minutes past midnight.
		expect(at(975)).toMatchObject({ stop: 'nyc:A', status: 'IN_TRANSIT_TO' });
		expect(at(940)).toMatchObject({ stop: 'nyc:B', status: 'STOPPED_AT' });
		// Just past midnight, a trip numbered on past 1,440.
		const midnight = Date.parse('2026-12-23T05:05:00Z');
		expect([busWaits('X-144900_A_1', midnight), busWaits('X-000900_A_1', midnight), busWaits('X-143800_A_1', midnight), busWaits('47367765-LGPD6', midnight)]).toEqual([4, 4, 0, 0]);
	});
	it('leaves out routes and stops the network doesn’t keep, and buses gone quiet', () => {
		expect(read(bus('1', 40.7, -74, {}, 'M103'))).toEqual({});
		expect(read(bus('99', 40.7, -74))).toEqual({});
		expect(read(bus('1', 40.7, -74, { timestamp: T / 1000 - 600 }))).toEqual({});
	});
});

describe('bus alerts', () => {
	const alert = (type: string, header: string, routes = ['M15+']): RtEntity => ({ id: type, alert: { routes, stops: [], header, description: '', type } });
	it('keeps detours and delays, and drops a stop moved along the kerb', () => {
		const got = nycBusAlerts(
			{ entities: [alert('Planned - Detour', 'M15-SBS buses are detoured'), alert('Delays', 'M42 buses are running with delays', ['M42', 'M104']), alert('Boarding Change', 'The stop has been moved'), alert('Planned - Stops Skipped', 'Northbound buses skip the stop at E 37th St')] },
			net,
			T
		);
		expect(got.map((a) => [a.effect, a.routes])).toEqual([['DETOUR', ['nyc:B-M15-SBS']], ['DELAY', ['nyc:B-M42']]]);
	});
});
