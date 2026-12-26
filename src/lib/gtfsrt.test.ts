// The GTFS-realtime reader on hand-built feeds, and New York's trains and alerts from them.
import { describe, expect, it } from 'vitest';
import nycNet from '../../static/data/cities/nyc/network.json';
import { trainName, decodeFeed, elevatorStations, ferryIds, fields, nycAlerts, nycDepartures, nycElevators, nycRailAlerts, nycVehicles, nyMidnight, railIds, serviceRuns, timetableEntities, type Timetable } from './gtfsrt';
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

describe('what a New York train is called', () => {
	it('is when it set out: its start time, else the one its trip begins with', () => {
		expect(trainName({ tripId: '098950_A..S58R', startTime: '16:29:30' })).toBe('4:29 pm');
		// The numbered lines and the L send no start time (live feed, 26 December 2026).
		expect(['104600_6..S01R', '102950_1..S03R', '105400_L..S', '000050_7..N', '071450_1..N03R'].map((tripId) => trainName({ tripId }))).toEqual(['5:26 pm', '5:09 pm', '5:34 pm', '12:00 am', '11:54 am']);
		// Out before midnight on the day before's timetable, or after it on this one's.
		expect(['-00200_2..N', '145050_4..S06R'].map((tripId) => trainName({ tripId }))).toEqual(['11:58 pm', '12:10 am']);
	});
	it('is its train number on the Long Island Rail Road', () => {
		expect(['GO203_26_6170', '6262X_2026-12-26', '6461NYK_2026-12-26', 'GO203_26_6361_2972_METS', '107_2026-12-26'].map((tripId) => trainName({ tripId }))).toEqual(['6170', '6262', '6461', '6361', '107']);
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

	it('gives each train its next three predicted arrivals and the stations its trip skips', () => {
		const skipped = (stop: string) => [...sfield(4, stop), ...vfield(5, 1)];
		const run = [
			...sfield(1, 'tu1'),
			...sfield(
				3,
				[
					...sfield(1, trip('071450_1..N03R', '1')),
					...sfield(2, [...sfield(4, '127N'), ...sfield(2, vfield(2, NOW - 90)), ...sfield(3, vfield(2, NOW + 20))]),
					...sfield(2, stu('126N', NOW + 120)),
					...sfield(2, skipped('125N')),
					...sfield(2, stu('124N', NOW + 300)),
					...sfield(2, stu('123N', NOW + 400))
				]
			)
		];
		const d = decodeFeed(feed(run, vp));
		expect(d.entities[0].trip?.stops.map((x) => !!x.skipped)).toEqual([false, false, true, false, false]);
		const v = nycVehicles([d], net, {}, NOW * 1000)['nyc:071450_1..N03R'];
		// Arrived 90 s ago and still there (it leaves in 20 s): that counts, by its arrival.
		expect(v.arrivals).toEqual([
			['nyc:127', (NOW - 90) * 1000],
			['nyc:126', (NOW + 120) * 1000],
			['nyc:124', (NOW + 300) * 1000]
		]);
		expect(v.skips).toEqual(['nyc:125']);
		expect(nycDepartures([d], net, NOW * 1000)['nyc:125']).toBeUndefined();
	});

	it('lists the stations ahead that a train’s own stops leave out', () => {
		// A southbound A at 59 St: express to 42 St, 34 St, 14 St; it says nothing of 50 St or 23 St.
		const at59 = (...stops: string[]) => {
			const tu = [...sfield(1, 'tu9'), ...sfield(3, [...sfield(1, trip('072000_A..S58R', 'A', '12:00:00', 3)), ...stops.flatMap((x, i) => sfield(2, stu(x, NOW + 60 * i)))])];
			const at = [...sfield(1, 'vp9'), ...sfield(4, [...sfield(1, trip('072000_A..S58R', 'A', '12:00:00', 3)), ...vfield(4, 1), ...vfield(5, NOW - 10), ...sfield(7, 'A24S')])];
			return nycVehicles([decodeFeed(feed(tu, at))], net, {}, NOW * 1000)['nyc:072000_A..S58R'].misses;
		};
		const line = net.patterns.find((p) => p.routeId === 'nyc:A' && p.direction === 1 && p.stops.includes('nyc:A25'))!.stops;
		const rest = line.slice(line.indexOf('nyc:A24')).map((x) => `${x.slice(4)}S`);
		const has = (list: string[] | undefined, id: string) => !!list?.includes(id);
		const express = at59(...rest.filter((x) => x !== 'A25S' && x !== 'A30S'));
		expect(has(express, 'nyc:A25') && has(express, 'nyc:A30')).toBe(true);
		expect(has(express, 'nyc:A27') || has(express, 'nyc:A24')).toBe(false);
		// Its run ends at 14 St: every station past it is missed.
		expect(has(at59('A24S', 'A27S', 'A28S', 'A31S'), 'nyc:A41')).toBe(true);
		// A stop the network doesn't know might be any station between its neighbours: none of those is called missed.
		const unsure = at59('A24S', 'Z99S', ...rest.filter((x) => !['A24S', 'A25S', 'A30S'].includes(x)));
		expect(has(unsure, 'nyc:A25')).toBe(false);
		expect(has(unsure, 'nyc:A30')).toBe(true);
		// The MTA's own timing points, though, are known not to be stations.
		expect(has(at59('A24S', 'R65S', ...rest.filter((x) => !['A24S', 'A25S', 'A30S'].includes(x))), 'nyc:A25')).toBe(true);
		// No list of stops, nothing said.
		expect(nycVehicles([decodeFeed(feed(vp))], net, {}, NOW * 1000)['nyc:071450_1..N03R'].misses).toBeUndefined();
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

	describe('classifying the MTA’s alerts', () => {
		// As the subway's alerts come: no GTFS effect, the MTA's own type in its Mercury extension (1001, field 3),
		// informed entities with a direction on some stops, and one or more active periods.
		const text = (t: string) => sfield(1, [...sfield(1, t), ...sfield(2, 'en')]);
		const ent = (route: string, stop?: string, dir?: number) => sfield(5, [...sfield(2, route), ...(stop ? sfield(5, stop) : []), ...(dir !== undefined ? vfield(6, dir) : [])]);
		const period = (start: number, end?: number) => sfield(1, [...vfield(1, start), ...(end ? vfield(2, end) : [])]);
		const mta = (id: string, type: string | null, header: string, ents: number[][], periods: number[][] = [period(NOW - 600)]) => [
			...sfield(1, id),
			...sfield(5, [...periods.flat(), ...ents.flat(), ...sfield(10, text(header)), ...(type ? sfield(1001, [...vfield(1, NOW - 600), ...vfield(2, NOW - 60), ...sfield(3, type)]) : [])])
		];
		const read = (...es: number[][]) => nycAlerts(decodeFeed(feed(...es)), net, NOW * 1000);

		it('reads the Mercury type, the directions and every active period', () => {
			const d = decodeFeed(feed(mta('m1', 'Delays', 'Uptown [2] trains are running with delays', [ent('2', '120', 0)], [period(NOW - 7200, NOW - 3600), period(NOW - 60)])));
			expect(d.entities[0].alert).toMatchObject({ type: 'Delays', informed: [{ route: '2', stop: '120', direction: 0 }], periods: [{ start: NOW - 7200, end: NOW - 3600 }, { start: NOW - 60 }] });
		});

		it('tells delays by how bad they are', () => {
			const a = read(
				mta('d1', 'Delays', 'Uptown [2] trains are running with delays while we address a signal problem at Church Av.', [ent('2')]),
				mta('d2', 'Severe Delays', '[A] trains are severely delayed', [ent('A')]),
				mta('d3', 'Expect Delays', 'Uptown [A][C][D] trains will run at slower speeds along Central Park West', [ent('A'), ent('C'), ent('D')]),
				mta('d4', 'Planned - Express to Local', 'In Manhattan, uptown [D] runs local from 59 St-Columbus Circle to 125 St', [ent('D', 'A24', 0), ent('D', 'A15', 0)])
			);
			expect(a.map((x) => [x.effect, x.severity])).toEqual([
				['DELAY', 5],
				['DELAY', 7],
				['DELAY', 3],
				['DELAY', 3]
			]);
			expect(a[2].routes).toEqual(['nyc:A', 'nyc:C', 'nyc:D']);
		});

		describe('the railroads’', () => {
			// The wording of 24 December's: a tree on the Harlem Line, buses to Waterbury, single trains running late.
			const on = (route: string, tripId?: string) => sfield(5, [...sfield(2, route), ...(tripId ? sfield(4, [...sfield(1, tripId), ...sfield(5, route)]) : [])]);
			const rail = (key: 'LI' | 'MN', ...es: number[][]) => nycRailAlerts(decodeFeed(feed(...es)), net, NOW * 1000, key);

			it('stop only the stretch they name, on their own lines and stations', () => {
				const [a] = rail('MN', mta('h1', 'Part Suspended', 'Harlem Line service is suspended between Southeast and Goldens Bridge because of a track issue near Purdy’s.', [on('2'), on('2', 'x+1')]));
				expect(a).toMatchObject({ id: 'nyc:MN:h1', effect: 'SUSPENSION', routes: ['nyc:CR-MN2'] });
				expect(a.trains).toBeUndefined();
				expect(a.ends!.map((x) => net.stations[x].name)).toEqual(['Southeast', 'Goldens Bridge']);
				expect(a.stops).toHaveLength(5);
				const [b] = rail('MN', mta('w1', 'Planned - Substitute Buses', 'Buses replace trains between Bridgeport and Waterbury', [on('6')]));
				expect(b).toMatchObject({ effect: 'SHUTTLE', routes: ['nyc:CR-MN6'], lifecycle: 'NEW' });
			});

			it('are read by their words where a storm has moved them on from their type', () => {
				const got = rail(
					'MN',
					mta('a', 'Part Suspended', 'Harlem Line service is delayed between Pleasantville and North White Plains because of a tree.', [on('2')]),
					mta('b', 'Substitute Buses', 'Danbury Branch service will resume with the 12:03pm train from Danbury to South Norwalk.', [on('5')]),
					mta('c', 'Some Delays', 'Eastbound trains have resumed stopping at Hollis following an earlier train experiencing equipment trouble.', [on('3')]),
					mta('d', 'Delays', 'Port Jervis Line rail service is subject to up to 45-minute delays', [on('51')]) // not on our map
				);
				expect(got.map((x) => [x.effect, x.severity])).toEqual([
					['DELAY', 7],
					['DELAY', 6],
					['SERVICE_CHANGE', 1]
				]);
			});

			it('say when they are about one train, and which', () => {
				const got = rail(
					'LI',
					mta('t1', 'Some Delays', 'The 10:49am train from Oyster Bay to Jamaica is operating 10-15 minutes late due to late-arriving equipment.', [on('3'), on('3', 'GO203_26_521')]),
					mta('t2', 'Delays', 'The 5:12pm train from Jamaica to Babylon is canceled due to equipment trouble.', [on('1', 'GO203_26_77')]),
					mta('t3', 'Delays', 'There are delays along the Montauk Branch due to trains experiencing equipment trouble.', [on('5'), on('5', 'GO203_26_9')])
				);
				expect(got.map((x) => [x.effect, x.trains, x.trips])).toEqual([
					['DELAY', true, ['GO203_26_521']],
					['CANCELLATION', true, ['GO203_26_77']],
					['DELAY', undefined, undefined]
				]);
			});
		});

		it('reads a part suspension as the stopped stretch, its ends still reached from outside', () => {
			// The MTA marks the ends with the one direction trains still come in from.
			const [c] = read(mta('s1', 'Planned - Part Suspended', 'In Upper Manhattan, no [C] between 145 St and 168 St', [ent('C', 'A09', 1), ent('C', 'A10'), ent('C', 'A11'), ent('C', 'A12', 0)]));
			expect(c).toMatchObject({ effect: 'SUSPENSION', severity: 7, routes: ['nyc:C'], cause: 'MAINTENANCE', lifecycle: 'NEW' });
			expect(c.stops).toEqual(['nyc:A09', 'nyc:A10', 'nyc:A11', 'nyc:A12']);
			expect(c.ends).toEqual(['nyc:A09', 'nyc:A12']);
			// Unmarked, the header's "between" names them.
			const [b] = read(mta('s2', 'Planned - Part Suspended', 'No [C] between 145 St and 168 St', [ent('C', 'A09'), ent('C', 'A10'), ent('C', 'A11'), ent('C', 'A12')]));
			expect(b.ends?.sort()).toEqual(['nyc:A09', 'nyc:A12']);
			// Only the line named: the stretch is found on the line's own stopping pattern.
			const [l] = read(mta('s3', 'Planned - Part Suspended', 'No [C] between 168 St and 145 St', [ent('C')]));
			expect(l.effect).toBe('SUSPENSION');
			expect(l.stops.sort()).toEqual(['nyc:A09', 'nyc:A10', 'nyc:A11', 'nyc:A12']);
			expect(l.ends?.sort()).toEqual(['nyc:A09', 'nyc:A12']);
			// A whole line out of service stops it everywhere.
			const [w] = read(mta('s4', 'No Scheduled Service', '[W] service is not operating because subways are running on a Sunday schedule', [ent('W')]));
			expect(w).toMatchObject({ effect: 'SUSPENSION', stops: [] });
			// Part of a line that can't be found: trouble on the line, not the whole line stopped.
			const [u] = read(mta('s5', 'Planned - Part Suspended', 'In Brooklyn, no [R] between Nowhere Av and Somewhere St', [ent('R')]));
			expect(u).toMatchObject({ effect: 'DELAY', severity: 6 });
		});

		it('takes "No [W] between ... take the [N]" as a suspension, whatever its type, and a reroute as a detour', () => {
			const a = read(
				mta('r1', 'Planned - Reroute', 'No [W] between 57 St-7 Av, Manhattan and Astoria-Ditmars Blvd, Queens - take the [N] instead', ['R01', 'R03', 'R04', 'R05', 'R06', 'R08', 'R09', 'R11', 'R13', 'R14'].map((x) => ent('W', x))),
				mta('r2', 'Planned - Reroute', 'In Lower Manhattan and Brooklyn, [N] runs via the [R] in both directions between Canal St and DeKalb Av', [ent('N', 'R23'), ent('N', 'R30')])
			);
			expect(a.map((x) => x.effect)).toEqual(['SUSPENSION', 'DETOUR']);
			expect(a[0].ends?.sort()).toEqual(['nyc:R01', 'nyc:R14']);
		});

		it('closes skipped stops to the line both ways, but only slows it where they are skipped one way', () => {
			// The MTA also names the stations either side of a skip, where trains still call.
			const both = ['F03', 'F04', 'F05', 'F06'];
			const [x] = read(mta('k1', 'Planned - Stops Skipped', 'In Queens, [F] skips Sutphin Blvd and Briarwood', both.map((s) => ent('F', s))));
			expect(x).toMatchObject({ effect: 'STOP_CLOSURE', routes: ['nyc:F'], stops: ['nyc:F04', 'nyc:F05'] });
			const [y] = read(mta('k2', 'Planned - Stops Skipped', 'In Queens, Jamaica-bound [F] skips Sutphin Blvd and Briarwood', both.map((s) => ent('F', s, 0))));
			expect(y).toMatchObject({ effect: 'DETOUR', stops: ['nyc:F04', 'nyc:F05'] });
			// Named only as a stretch run express: the stations inside it.
			const [z] = read(mta('k3', 'Planned - Stops Skipped', '[F] trains run express from Parsons Blvd to Kew Gardens-Union Tpke', both.map((s) => ent('F', s))));
			expect(z).toMatchObject({ effect: 'STOP_CLOSURE', stops: ['nyc:F04', 'nyc:F05'] });
		});

		it('keeps notices as service changes, and falls back on the header without a type', () => {
			const a = read(
				mta('n1', 'Boarding Change', 'All [SIR] trains from Grant City to Great Kills board from the St. George-bound platform', [ent('SI', 'S23')]),
				mta('n2', 'Station Notice', '[SIR] New Dorp Station - east end entrance is closed until further notice', [ent('SI', 'S22')]),
				mta('n3', 'Reduced Service', '[2] runs every 12 minutes', [ent('2')]),
				mta('h1', null, 'Northbound [2] trains are running with delays', [ent('2')]),
				mta('h2', null, 'No [A] trains between 59 St-Columbus Circle and 125 St', [ent('A')]),
				mta('h3', null, 'Downtown [1] skips 125 St', [ent('1', '115', 1), ent('1', '116', 1), ent('1', '117', 1)])
			);
			expect(a.map((x) => [x.effect, x.severity])).toEqual([
				['SERVICE_CHANGE', 1],
				['SERVICE_CHANGE', 1],
				['SERVICE_CHANGE', 3],
				['DELAY', 5],
				['SUSPENSION', 7],
				['DETOUR', 5]
			]);
			// Found on every stopping pattern of the line, local ones included; trains still reach both ends.
			expect(a[4].stops).toEqual(expect.arrayContaining(['nyc:A15', 'nyc:A16', 'nyc:A22', 'nyc:A24']));
			expect(a[4].ends?.sort()).toEqual(['nyc:A15', 'nyc:A24']);
			expect(a[5].stops).toEqual(['nyc:116']); // 125 St on the [1]
		});

		it('counts planned work from every active period', () => {
			const a = read(
				// Last night's period is over, tonight's is on: in force.
				mta('p1', 'Planned - Suspended', 'In the Bronx, no overnight [5] between Dyre Av and E 180 St', [ent('5')], [period(NOW - 90_000, NOW - 70_000), period(NOW - 600, NOW + 3600)]),
				// Starts in three hours: upcoming.
				mta('p2', 'Planned - Part Suspended', 'No [C] between 145 St and 168 St', [ent('C')], [period(NOW + 3 * 3600, NOW + 9 * 3600)]),
				// Starts tomorrow, or ended: left out.
				mta('p3', 'Planned - Part Suspended', 'No [C] between 145 St and 168 St', [ent('C')], [period(NOW + 20 * 3600)]),
				mta('p4', 'Delays', '[C] trains are delayed', [ent('C')], [period(NOW - 7200, NOW - 3600)])
			);
			expect(a.map((x) => [x.id, x.lifecycle])).toEqual([
				['nyc:p1', 'NEW'],
				['nyc:p2', 'UPCOMING']
			]);
		});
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
		// A train number and a position, no line, no stop, no matching update (Metro-North before December 2026). The timetable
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
		// Metro-North as it is: a train's update and position in one entity, under two different trip ids. One train, by
		// the update's id, where it was seen; the update alone would have it a stop further on.
		const line3 = { ...rail, routes: [{ ...rail.routes[0], id: 'nyc:CR-LI3' }], stations: Object.fromEntries(Object.entries(rail.stations).map(([k, v]) => [k, { ...v, routes: ['nyc:CR-LI3'] }])), patterns: rail.patterns.map((p) => ({ ...p, routeId: 'nyc:CR-LI3' })) } as unknown as Network;
		const both = (vehicle: Uint8Array | number[]) => [
			...sfield(1, '1578'),
			...sfield(3, [...sfield(1, plain('3302997', '3')), ...sfield(2, stu('237', NOW - 900)), ...sfield(2, stu('102', NOW - 60)), ...sfield(2, stu('27', NOW + 900))]),
			...sfield(4, [...sfield(1, plain('1578', '')), ...vfield(5, NOW - 10), ...vehicle])
		];
		const one = nycVehicles([decodeFeed(feed(both([...sfield(2, [...pos(40.71, -73.95)]), ...vfield(4, 2), ...sfield(7, '102')])))], line3, {}, NOW * 1000, ids);
		expect(Object.keys(one)).toEqual(['nyc:LI3302997']);
		expect(one['nyc:LI3302997']).toMatchObject({ stop: 'nyc:LI102', prevStop: 'nyc:LI237', status: 'IN_TRANSIT_TO', headsign: 'Babylon', tripId: '3302997' });
		expect(one['nyc:LI3302997'].lat).toBeCloseTo(40.71);
		// Seen nowhere in particular, or still listed at the stop it started from: by its times.
		for (const vague of [[], [...vfield(4, 2), ...sfield(7, '237')]]) {
			const v3 = nycVehicles([decodeFeed(feed(both(vague)))], line3, {}, NOW * 1000, ids);
			expect(Object.keys(v3)).toEqual(['nyc:LI3302997']);
			expect(v3['nyc:LI3302997']).toMatchObject({ stop: 'nyc:LI27', prevStop: 'nyc:LI102' });
		}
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

describe('New York’s elevators', () => {
	const lifts = elevatorStations(
		[
			{ equipmentno: 'EL1', equipmenttype: 'EL', elevatorsgtfsstopid: 'L06', redundant: 0 },
			{ equipmentno: 'EL2', equipmenttype: 'EL', elevatorsgtfsstopid: 'A24/125', redundant: 1 },
			{ equipmentno: 'EL3', equipmenttype: 'EL', elevatorsgtfsstopid: 'NOWHERE' },
			{ equipmentno: 'ES1', equipmenttype: 'ES', elevatorsgtfsstopid: 'L06' }
		],
		net
	);
	const out = (equipment: string, more = {}) => ({ equipment, equipmenttype: equipment.slice(0, 2), isupcomingoutage: 'N', reason: 'Repair', ...more });

	it('stands each at its stations, and knows which have another beside them', () => {
		expect(Object.keys(lifts)).toEqual(['EL1', 'EL2']);
		expect(lifts.EL1).toEqual({ stops: ['nyc:L06'], spare: false });
		expect(lifts.EL2.spare).toBe(true);
	});

	it('closes a station to heavy freight only when nothing stands in for the one that’s out', () => {
		const alerts = nycElevators([out('EL1'), out('EL2'), out('EL3'), out('ES1')], lifts, net, NOW * 1000);
		expect(alerts.map((a) => [a.id, a.effect])).toEqual([
			['nyc:ene:EL1', 'ELEVATOR_CLOSURE'],
			['nyc:ene:EL2', 'ACCESS_ISSUE']
		]);
		expect(alerts[0]).toMatchObject({ stops: ['nyc:L06'], routes: [], facility: true, lifecycle: 'ONGOING' });
	});

	it('leaves out an outage still to come, and counts an elevator once', () => {
		expect(nycElevators([out('EL1', { isupcomingoutage: 'Y' })], lifts, net, NOW * 1000)).toEqual([]);
		expect(nycElevators([out('EL1'), out('EL1')], lifts, net, NOW * 1000)).toHaveLength(1);
	});
});
