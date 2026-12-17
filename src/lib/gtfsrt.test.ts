// The GTFS-realtime reader on hand-built feeds, and New York's trains and alerts from them.
import { describe, expect, it } from 'vitest';
import nycNet from '../../static/data/cities/nyc/network.json';
import { decodeFeed, ferryIds, fields, nycAlerts, nycDepartures, nycVehicles, nyMidnight, railIds, serviceRuns, timetableEntities, type Timetable } from './gtfsrt';
import type { Network } from './netbuild';

const net = nycNet as unknown as Network;

// A tiny protobuf writer for test feeds.
const enc = new TextEncoder();
function varint(n: number | bigint): number[] {
	let v = BigInt(n);
	const out: number[] = [];
	do {
		let b = Number(v & 0x7fn);
		v >>= 7n;
		if (v) b |= 0x80;
		out.push(b);
	} while (v);
	return out;
}
const vfield = (n: number, v: number | bigint) => [...varint(n << 3), ...varint(v)];
const sfield = (n: number, s: string | number[]) => {
	const bytes = typeof s === 'string' ? [...enc.encode(s)] : s;
	return [...varint((n << 3) | 2), ...varint(bytes.length), ...bytes];
};

const NOW = 1_797_520_000; // seconds
const trip = (id: string, route: string, start = '11:54:00', nyctDir = 1) => [...sfield(1, id), ...sfield(2, start), ...sfield(5, route), ...sfield(1001, [...sfield(1, ' 01 1154 242/SFT'), ...vfield(3, nyctDir)])];
const stu = (stop: string, t: number) => [...sfield(4, stop), ...sfield(2, vfield(2, t))];
const feed = (...entities: number[][]) => new Uint8Array([...sfield(1, [...sfield(1, '2.0'), ...vfield(3, NOW)]), ...entities.flatMap((e) => sfield(2, e))]);

describe('protobuf', () => {
	it('reads varints, including times past 2^31 and 64-bit ones', () => {
		const f = fields(new Uint8Array([...vfield(1, 150), ...vfield(2, 2_500_000_000), ...vfield(3, 2n ** 60n)]));
		expect(f.map((x) => x.v)).toEqual([150, 2_500_000_000, 2n ** 60n]);
	});
});

describe('New York from GTFS-realtime', () => {
	const tu = [...sfield(1, 'tu1'), ...sfield(3, [...sfield(1, trip('071450_1..N03R', '1')), ...sfield(2, stu('128N', NOW + 60)), ...sfield(2, stu('101N', NOW + 2400))])];
	const vp = [...sfield(1, 'vp1'), ...sfield(4, [...sfield(1, trip('071450_1..N03R', '1')), ...vfield(4, 1), ...vfield(5, NOW - 30), ...sfield(7, '127N')])];
	const southbound = [...sfield(1, 'vp2'), ...sfield(4, [...sfield(1, trip('072000_A..S58R', 'A', '12:00:00', 3)), ...vfield(4, 2), ...vfield(5, NOW - 10), ...sfield(7, 'A27S')])];
	const waiting = [...sfield(1, 'vp4'), ...sfield(4, [...sfield(1, trip('075000_A..S58R', 'A', '12:30:00', 3)), ...vfield(4, 2), ...vfield(5, NOW + 1800), ...sfield(7, 'A02S')])];
	const stale = [...sfield(1, 'vp3'), ...sfield(4, [...sfield(1, trip('060000_1..N03R', '1')), ...vfield(4, 1), ...vfield(5, NOW - 3600), ...sfield(7, '137N')])];

	it('decodes trips, positions and New York’s extension', () => {
		const d = decodeFeed(feed(tu, vp));
		expect(d.timestamp).toBe(NOW);
		expect(d.entities[0].trip?.stops.map((s) => s.stopId)).toEqual(['128N', '101N']);
		expect(d.entities[1].vehicle).toMatchObject({ stopId: '127N', status: 1, trip: { routeId: '1', nyctDirection: 1, trainId: ' 01 1154 242/SFT' } });
	});

	it('turns positions into trains at parent stations, headed the right way', () => {
		const v = nycVehicles([decodeFeed(feed(tu, vp, southbound, stale, waiting))], net, {}, NOW * 1000);
		const one = v['nyc:071450_1..N03R'];
		expect(one).toMatchObject({ routeId: 'nyc:1', stop: 'nyc:127', status: 'STOPPED_AT', direction: 0, label: '11:54 am' });
		expect(one.headsign).toMatch(/242|Van Cortlandt/);
		expect(one.lat).toBeCloseTo(net.stations['nyc:127'].lat, 4);
		expect(v['nyc:072000_A..S58R']).toMatchObject({ routeId: 'nyc:A', stop: 'nyc:A27', direction: 1, status: 'IN_TRANSIT_TO' });
		expect(v['nyc:060000_1..N03R']).toBeUndefined(); // an hour silent
		expect(v['nyc:075000_A..S58R']).toBeUndefined(); // waiting at the terminal to start in half an hour
	});

	it('lists departures by station from the predicted times, leaving out the last stop', () => {
		const run = [...sfield(1, 'tu2'), ...sfield(3, [...sfield(1, trip('071450_1..N03R', '1')), ...sfield(2, stu('128N', NOW + 60)), ...sfield(2, stu('127N', NOW + 180)), ...sfield(2, stu('101N', NOW + 2400))])];
		const gone = [...sfield(1, 'tu3'), ...sfield(3, [...sfield(1, trip('060000_1..N03R', '1')), ...sfield(2, stu('127N', NOW - 600)), ...sfield(2, stu('101N', NOW + 1200))])];
		const d = nycDepartures([decodeFeed(feed(run, gone))], net, NOW * 1000);
		expect(d['nyc:127']).toEqual([{ trip: 'nyc:071450_1..N03R', routeId: 'nyc:1', direction: 0, headsign: expect.stringMatching(/242|Van Cortlandt/), at: (NOW + 180) * 1000 }]);
		expect(d['nyc:128']?.[0].at).toBe((NOW + 60) * 1000);
		expect(d['nyc:101']).toBeUndefined();
	});

	it('remembers the station a train came from', () => {
		const first = nycVehicles([decodeFeed(feed(vp))], net, {}, NOW * 1000);
		const moved = [...sfield(1, 'vp1'), ...sfield(4, [...sfield(1, trip('071450_1..N03R', '1')), ...vfield(4, 2), ...vfield(5, NOW), ...sfield(7, '125N')])];
		const next = nycVehicles([decodeFeed(feed(moved))], net, first, NOW * 1000);
		expect(next['nyc:071450_1..N03R']).toMatchObject({ stop: 'nyc:125', prevStop: 'nyc:127' });
	});

	it('reads alerts as suspensions, delays and elevator closures', () => {
		const informed = (route: string, stop?: string) => sfield(5, [...sfield(2, route), ...(stop ? sfield(5, stop) : [])]);
		const text = (t: string) => sfield(1, [...sfield(1, t), ...sfield(2, 'en')]);
		const alert = (id: string, effect: number, header: string, ...ents: number[][]) => [...sfield(1, id), ...sfield(5, [...ents.flat(), ...vfield(7, effect), ...sfield(10, text(header))])];
		const d = decodeFeed(
			feed(
				alert('a1', 1, 'No [A] trains between 59 St and 125 St', informed('A')),
				alert('a2', 3, 'Delays on the [7]', informed('7')),
				alert('a3', 11, 'The elevator at Times Sq-42 St is out of service', informed('1', '127')),
				alert('a4', 1, 'A bus route', informed('M15'))
			)
		);
		const a = nycAlerts(d, net, NOW * 1000);
		expect(a.map((x) => x.effect)).toEqual(['SUSPENSION', 'DELAY', 'ELEVATOR_CLOSURE']);
		expect(a[0].routes).toEqual(['nyc:A']);
		expect(a[2].stops).toEqual(['nyc:127']);
	});
});

describe('the railroads from GTFS-realtime', () => {
	// A tiny Long Island Rail Road: Penn Station, Jamaica, Babylon.
	const st = (id: string, name: string, lat: number) => ({ id, name, lat, lon: -73.9, routes: ['nyc:CR-LI1'] });
	const rail = {
		city: 'nyc',
		version: 5,
		fetchedAt: 0,
		routes: [{ id: 'nyc:CR-LI1', name: 'LIRR Babylon Branch', short: 'BAB', color: '#00985F', textColor: '#FFFFFF', type: 2, mode: 'commuter', directionNames: ['Outbound', 'Inbound'], directionDestinations: ['Babylon', 'Penn Station'], sort: 100 }],
		stations: { 'nyc:LI237': st('nyc:LI237', 'Penn Station', 40.75), 'nyc:LI102': st('nyc:LI102', 'Jamaica', 40.7), 'nyc:LI27': st('nyc:LI27', 'Babylon', 40.6) },
		patterns: [{ id: 'nyc:LI-1-0-0', routeId: 'nyc:CR-LI1', direction: 0, headsign: 'Babylon', stops: ['nyc:LI237', 'nyc:LI102', 'nyc:LI27'] }],
		childToParent: {},
		shapes: {}
	} as unknown as Network;
	const plain = (id: string, route: string) => [...sfield(1, id), ...sfield(5, route)];
	const ids = railIds('LI');

	it('reads a train with the railroad’s ids, and its direction from where it goes next', () => {
		const tuIn = [...sfield(1, 'u1'), ...sfield(3, [...sfield(1, plain('l9', '1')), ...sfield(2, stu('102', NOW + 60)), ...sfield(2, stu('237', NOW + 1200))])];
		const vpIn = [...sfield(1, 'v1'), ...sfield(4, [...sfield(1, plain('l9', '1')), ...vfield(4, 1), ...vfield(5, NOW - 20), ...sfield(7, '102')])];
		const v = nycVehicles([decodeFeed(feed(tuIn, vpIn))], rail, {}, NOW * 1000, ids);
		expect(v['nyc:LIl9']).toMatchObject({ routeId: 'nyc:CR-LI1', stop: 'nyc:LI102', direction: 1, headsign: 'Penn Station' });
		const d = nycDepartures([decodeFeed(feed(tuIn))], rail, NOW * 1000, undefined, undefined, ids);
		expect(d['nyc:LI102']?.[0]).toMatchObject({ routeId: 'nyc:CR-LI1', direction: 1, headsign: 'Penn Station' });
	});

	it('works out the line from the stops when the feed leaves the route out, as both railroads do', () => {
		const tu = [...sfield(1, 'u2'), ...sfield(3, [...sfield(1, plain('GO1', '')), ...sfield(2, stu('102', NOW + 60)), ...sfield(2, stu('27', NOW + 1500))])];
		// Metro-North-style: no route and no stop on the position either.
		const vp = [...sfield(1, 'v2'), ...sfield(4, [...sfield(1, plain('GO1', '')), ...vfield(5, NOW - 10)])];
		const v = nycVehicles([decodeFeed(feed(tu, vp))], rail, {}, NOW * 1000, ids);
		expect(v['nyc:LIGO1']).toMatchObject({ routeId: 'nyc:CR-LI1', stop: 'nyc:LI102', direction: 0, headsign: 'Babylon' });
		const d = nycDepartures([decodeFeed(feed(tu))], rail, NOW * 1000, undefined, undefined, ids);
		expect(d['nyc:LI102']?.[0]).toMatchObject({ routeId: 'nyc:CR-LI1', direction: 0 });
		// Metro-North-style: the position's trip is a train number, matched to its update by the train's label.
		const tuMn = [...sfield(1, 'u4'), ...sfield(3, [...sfield(1, plain('2026-12-17_1244', '')), ...sfield(3, sfield(2, '1244')), ...sfield(2, stu('102', NOW + 60)), ...sfield(2, stu('27', NOW + 1500))])];
		const vpMn = [...sfield(1, 'v4'), ...sfield(4, [...sfield(1, plain('1244', '')), ...vfield(5, NOW - 10), ...sfield(8, sfield(2, '1244'))])];
		expect(nycVehicles([decodeFeed(feed(tuMn, vpMn))], rail, {}, NOW * 1000, ids)['nyc:LI1244']).toMatchObject({ routeId: 'nyc:CR-LI1', stop: 'nyc:LI102' });
		// Metro-North as it is: a train number and a position, no line, no stop, no matching update. The timetable
		// gives the number's line, and the line's nearest station to the position is where it is.
		const pos = (lat: number, lon: number) => {
			const b = new Uint8Array(10);
			const dv = new DataView(b.buffer);
			b[0] = (1 << 3) | 5;
			dv.setFloat32(1, lat, true);
			b[5] = (2 << 3) | 5;
			dv.setFloat32(6, lon, true);
			return b;
		};
		const vpNo = [...sfield(1, 'v5'), ...sfield(4, [...sfield(1, plain('1250', '')), ...vfield(5, NOW - 10), ...sfield(2, [...pos(40.701, -73.9)]), ...sfield(8, sfield(2, '1250'))])];
		const withNumbers = { ...ids, routeOfTrain: (t: string) => (t === '1250' ? '1' : undefined) };
		expect(nycVehicles([decodeFeed(feed(vpNo))], rail, {}, NOW * 1000, withNumbers)['nyc:LI1250']).toMatchObject({ routeId: 'nyc:CR-LI1', stop: 'nyc:LI102' });
		expect(nycVehicles([decodeFeed(feed(vpNo))], rail, {}, NOW * 1000, ids)['nyc:LI1250']).toBeUndefined();
		// Metro-North's updates alone: the train is placed from its times, heading for its next stop.
		const tuOnly = [...sfield(1, 'u6'), ...sfield(3, [...sfield(1, plain('3296955', '3')), ...sfield(2, stu('237', NOW - 300)), ...sfield(2, stu('102', NOW + 240)), ...sfield(2, stu('27', NOW + 1500))])];
		const fromTimes = nycVehicles([decodeFeed(feed(tuOnly))], { ...rail, routes: [{ ...rail.routes[0], id: 'nyc:CR-LI3' }], stations: Object.fromEntries(Object.entries(rail.stations).map(([k, v]) => [k, { ...v, routes: ['nyc:CR-LI3'] }])), patterns: rail.patterns.map((p) => ({ ...p, routeId: 'nyc:CR-LI3' })) }, {}, NOW * 1000, ids);
		expect(fromTimes['nyc:LI3296955']).toMatchObject({ routeId: 'nyc:CR-LI3', stop: 'nyc:LI102', prevStop: 'nyc:LI237', status: 'IN_TRANSIT_TO', headsign: 'Babylon' });
		// Every stop behind it: the run is over.
		const done = [...sfield(1, 'u7'), ...sfield(3, [...sfield(1, plain('99', '1')), ...sfield(2, stu('102', NOW - 900)), ...sfield(2, stu('27', NOW - 120))])];
		expect(Object.keys(nycVehicles([decodeFeed(feed(done))], rail, {}, NOW * 1000, ids))).toEqual([]);
		// A trip whose stops match no line is still left out.
		const stray = [...sfield(1, 'u3'), ...sfield(3, [...sfield(1, plain('X', '')), ...sfield(2, stu('999', NOW + 60))])];
		const vs = [...sfield(1, 'v3'), ...sfield(4, [...sfield(1, plain('X', '')), ...vfield(5, NOW - 10)])];
		expect(Object.keys(nycVehicles([decodeFeed(feed(stray, vs))], rail, {}, NOW * 1000, ids))).toEqual([]);
	});
});

describe('ferries from a timetable', () => {
	// A tiny Staten Island Ferry: Whitehall and St. George, one boat each way in the morning, weekdays.
	const tt: Timetable = {
		key: 'SF',
		services: { WKD: { days: '1111100', start: '20260101', end: '20271231', add: [], drop: ['20261225'] } },
		trips: [
			{ id: 'f1', route: 'SIF', service: 'WKD', stops: [['1', 8 * 3600], ['2', 8 * 3600 + 25 * 60]] },
			{ id: 'f2', route: 'SIF', service: 'WKD', stops: [['2', 8 * 3600 + 30 * 60], ['1', 8 * 3600 + 55 * 60]] }
		]
	};
	const st = (id: string, name: string, lat: number) => ({ id, name, lat, lon: -74.02, routes: ['nyc:SF-SIF'] });
	const harbor = {
		city: 'nyc',
		version: 5,
		fetchedAt: 0,
		routes: [{ id: 'nyc:SF-SIF', name: 'Staten Island Ferry', short: 'SIF', color: '#D86018', textColor: '#FFFFFF', type: 4, mode: 'ferry', directionNames: ['Outbound', 'Inbound'], directionDestinations: ['St. George', 'Whitehall'], sort: 200 }],
		stations: { 'nyc:SF1': st('nyc:SF1', 'Whitehall Terminal', 40.701), 'nyc:SF2': st('nyc:SF2', 'St. George Terminal', 40.644) },
		patterns: [
			{ id: 'a', routeId: 'nyc:SF-SIF', direction: 0, headsign: 'St. George', stops: ['nyc:SF1', 'nyc:SF2'] },
			{ id: 'b', routeId: 'nyc:SF-SIF', direction: 1, headsign: 'Whitehall', stops: ['nyc:SF2', 'nyc:SF1'] }
		],
		childToParent: {},
		shapes: {}
	} as unknown as Network;
	// Thursday December 17, 2026, 8:10 am in New York.
	const at = Date.parse('2026-12-17T13:10:00Z');

	it('knows which days a service runs', () => {
		expect(serviceRuns(tt.services.WKD, '2026-12-17')).toBe(true);
		expect(serviceRuns(tt.services.WKD, '2026-12-19')).toBe(false); // Saturday
		expect(serviceRuns(tt.services.WKD, '2026-12-25')).toBe(false); // dropped for Christmas
		expect(nyMidnight('2026-12-17')).toBe(Date.parse('2026-12-17T05:00:00Z') / 1000);
		expect(nyMidnight('2026-07-14')).toBe(Date.parse('2026-07-14T04:00:00Z') / 1000);
	});

	it('puts the boat that is sailing on the water, heading for St. George; the 8:30 back is not out yet', () => {
		const entities = timetableEntities(tt, at);
		expect(entities.map((e) => e.trip!.trip.tripId)).toEqual(['f1@2026-12-17']);
		const boats = nycVehicles([{ entities }], harbor, {}, at, ferryIds('SF'));
		expect(boats['nyc:SFf1@2026-12-17']).toMatchObject({ routeId: 'nyc:SF-SIF', stop: 'nyc:SF2', prevStop: 'nyc:SF1', status: 'IN_TRANSIT_TO', headsign: 'St. George Terminal' });
		// Ten minutes before its 8:30 sailing the next boat is waiting at St. George.
		const later = nycVehicles([{ entities: timetableEntities(tt, at + 10 * 60_000) }], harbor, {}, at + 10 * 60_000, ferryIds('SF'));
		expect(later['nyc:SFf2@2026-12-17']).toMatchObject({ stop: 'nyc:SF2' });
		expect(timetableEntities(tt, Date.parse('2026-12-19T13:10:00Z'))).toEqual([]);
	});
});
