import { describe, expect, it } from 'vitest';
import {
	ferriesOff,
	ferryService,
	normalizeTimetable,
	normalizeVehicles,
	timetableVehicles,
	vehicleParams,
	type Alert,
	type FeedDoc,
	type Vehicle
} from './feed';
import { haversineKm } from './geo';
import { buildNetwork, routesFrom, type Doc } from './netbuild';

// ---------- synthetic MBTA documents ----------

const route = (id: string, type: number, short: string, description: string, long = `${id} long`) => ({
	id,
	type: 'route',
	attributes: {
		long_name: long,
		short_name: short,
		description,
		color: '000000',
		text_color: 'FFFFFF',
		type,
		direction_names: ['Outbound', 'Inbound'],
		direction_destinations: ['Out', 'In'],
		sort_order: type * 100 + id.length
	}
});
const stop = (id: string, name: string, lat: number, lon: number, parent?: string) => ({
	id,
	type: 'stop',
	attributes: { name, latitude: lat, longitude: lon },
	relationships: { parent_station: { data: parent ? { id: parent, type: 'stop' } : null } }
});
const pattern = (id: string, routeId: string, trip: string, typicality = 1) => ({
	id,
	type: 'route_pattern',
	attributes: { direction_id: 0, name: id, typicality },
	relationships: { route: { data: { id: routeId, type: 'route' } }, representative_trip: { data: { id: trip, type: 'trip' } } }
});
const trip = (id: string, headsign: string, stops: string[]) => ({
	id,
	type: 'trip',
	attributes: { headsign },
	relationships: { stops: { data: stops.map((s) => ({ id: s, type: 'stop' })) }, shape: { data: null } }
});

const routesDoc: Doc = {
	data: [
		route('Blue', 1, '', 'Rapid Transit', 'Blue Line'),
		route('28', 3, '28', 'Frequent Bus'),
		route('741', 3, 'SL1', 'Rapid Transit'),
		route('9', 3, '9', 'Local Bus'),
		route('Boat-F1', 4, '', 'Ferry', 'Hingham/Hull Ferry'),
		route('Boat-F6', 4, '', 'Seasonal Ferry', 'Winthrop Ferry')
	]
};
const railDoc: Doc = {
	data: [pattern('Blue-0', 'Blue', 'bt')],
	included: [
		trip('bt', 'Ruggles', ['aq-1', 'rg-1']),
		stop('aq-1', 'Aquarium', 42.3598, -71.0517, 'place-aqu'),
		stop('rg-1', 'Ruggles', 42.3364, -71.089, 'place-rugg')
	]
};
const otherDoc: Doc = {
	data: [
		pattern('F1-0', 'Boat-F1', 'ft'),
		pattern('F6-0', 'Boat-F6', 'wt'),
		pattern('28-0', '28', 'bus28'),
		pattern('28-odd', '28', 'odd', 3), // an atypical run: ignored
		pattern('741-0', '741', 'sl1')
	],
	included: [
		trip('ft', 'Long Wharf', ['Boat-Hingham', 'Boat-Long']),
		trip('wt', 'Long Wharf', ['Boat-Winthrop', 'Boat-Long']),
		trip('bus28', 'Ruggles', ['t-mat', 'k1', 'k2', 'nub-1', 'k3', 'st-rugg']),
		trip('odd', 'Somewhere', ['t-mat', 'k9']),
		trip('sl1', 'South Station', ['term-a', 'k5', 'st-aq']),
		stop('Boat-Hingham', 'Hingham', 42.2524, -70.9196),
		stop('Boat-Winthrop', 'Winthrop', 42.3725, -70.9711),
		stop('Boat-Long', 'Long Wharf', 42.36, -71.05), // about 150 m from Aquarium
		stop('t-mat', 'Mattapan terminal', 42.2676, -71.0924),
		stop('k1', 'Blue Hill Ave at Morton', 42.28, -71.09),
		stop('k2', 'Blue Hill Ave at Seaver', 42.3, -71.085),
		stop('nub-1', 'Nubian', 42.3292, -71.0838, 'place-nubn'),
		stop('k3', 'Tremont at Melnea Cass', 42.333, -71.086),
		stop('st-rugg', 'Ruggles busway', 42.3368, -71.088), // about 90 m from Ruggles
		stop('k9', 'Nowhere', 42.2, -71.2),
		stop('term-a', 'Terminal A', 42.365, -71.018),
		stop('k5', 'Harbor tunnel', 42.355, -71.035),
		stop('st-aq', 'Aquarium kerb', 42.3597, -71.0525)
	]
};

const net = buildNetwork(routesFrom(routesDoc as any), railDoc, otherDoc, { shapes: false, now: 1 });

describe('the network with boats and buses', () => {
	it('keeps the Silver Line and frequent buses, not the local ones', () => {
		const ids = net.routes.map((r) => r.id);
		expect(ids).toContain('28');
		expect(ids).toContain('741');
		expect(ids).not.toContain('9');
		expect(net.routes.find((r) => r.id === '28')!.mode).toBe('bus');
		expect(net.routes.find((r) => r.id === '741')!.name).toBe('SL1');
		expect(net.routes.find((r) => r.id === 'Boat-F1')!.mode).toBe('ferry');
		expect(net.routes.find((r) => r.id === 'Boat-F6')!.seasonal).toBe(true);
		expect(net.routes.find((r) => r.id === 'Boat-F1')!.seasonal).toBeUndefined();
	});

	it('draws every route, straight between its stations when the feed has no track for it', () => {
		const drawn = buildNetwork(routesFrom(routesDoc as any), railDoc, otherDoc, { shapes: true, now: 1 });
		for (const r of drawn.routes) if (drawn.patterns.some((p) => p.routeId === r.id)) expect(drawn.shapes[r.id]?.[0]?.length, r.id).toBeGreaterThanOrEqual(2);
		const f1 = drawn.shapes['Boat-F1'][0];
		expect(f1[0]).toEqual([drawn.stations['Boat-Hingham'].lon, drawn.stations['Boat-Hingham'].lat]);
	});

	it('lands a ferry at a station beside the wharf, and keeps far landings as stops of their own', () => {
		const f1 = net.patterns.find((p) => p.routeId === 'Boat-F1')!;
		expect(f1.stops).toEqual(['Boat-Hingham', 'place-aqu']);
		expect(net.stations['place-aqu'].routes).toContain('Boat-F1');
		expect(net.stations['Boat-Hingham'].name).toBe('Hingham');
		// The wharf doesn't move the station's position.
		expect(net.stations['place-aqu'].lat).toBeCloseTo(42.3598, 4);
	});

	it('stops buses only at stations, busways and their terminals, folding the run in between', () => {
		const p = net.patterns.find((x) => x.id === '28-0')!;
		expect(p.stops).toEqual(['t-mat', 'place-nubn', 'place-rugg']);
		const leg1 =
			haversineKm(42.2676, -71.0924, 42.28, -71.09) + haversineKm(42.28, -71.09, 42.3, -71.085) + haversineKm(42.3, -71.085, 42.3292, -71.0838);
		expect(p.hopKm![0]).toBeCloseTo(leg1, 1);
		expect(p.hopKm).toHaveLength(2);
		expect(net.passThrough!['28|k1']).toBe('place-nubn');
		expect(net.passThrough!['28|k3']).toBe('place-rugg');
		expect(net.patterns.some((x) => x.id === '28-odd')).toBe(false);
		// A kerbside stop beside a station is that station's bus stop.
		expect(net.childToParent['st-rugg']).toBe('place-rugg');
		expect(net.stations['place-rugg'].routes).toContain('28');
	});

	it('asks for vehicles by route, so local buses stay out of the payload', () => {
		const p = vehicleParams(net);
		expect(p['filter[route_type]']).toBeUndefined();
		expect(p['filter[route]'].split(',')).toEqual(expect.arrayContaining(['Blue', '28', 'Boat-F1']));
		expect(p['filter[route]']).not.toContain(',9,');
	});

	it('puts a bus at a skipped kerbside stop on its way to the next hub', () => {
		const doc: FeedDoc = {
			data: [
				{
					id: 'y1',
					type: 'vehicle',
					attributes: { label: '1801', latitude: 42.28, longitude: -71.09, current_status: 'STOPPED_AT', direction_id: 0, updated_at: new Date().toISOString() },
					relationships: { route: { data: { id: '28', type: 'route' } }, stop: { data: { id: 'k1', type: 'stop' } }, trip: { data: null } }
				}
			]
		};
		const v = normalizeVehicles(doc, net, {})['y1'];
		expect(v.stop).toBe('place-nubn');
		expect(v.status).toBe('IN_TRANSIT_TO');
	});
});

// ---------- timetabled boats ----------

const day = '2026-07-14';
const at = (hhmm: string) => Date.parse(`${day}T${hhmm}:00-04:00`);
const sched = (trip: string, seq: number, stopId: string, arr: string, dep: string) => ({
	id: `${trip}-${seq}`,
	type: 'schedule',
	attributes: { arrival_time: `${day}T${arr}:00-04:00`, departure_time: `${day}T${dep}:00-04:00`, stop_sequence: seq, direction_id: 1 },
	relationships: {
		trip: { data: { id: trip, type: 'trip' } },
		route: { data: { id: 'Boat-F1', type: 'route' } },
		stop: { data: { id: stopId, type: 'stop' } }
	}
});
const ttDoc: FeedDoc = {
	data: [sched('s1', 2, 'Boat-Long', '08:15', '08:15'), sched('s1', 1, 'Boat-Hingham', '07:40', '07:40'), sched('s2', 1, 'Boat-Hingham', '17:00', '17:00'), sched('s2', 2, 'Boat-Long', '17:35', '17:35')],
	included: [{ id: 's1', type: 'trip', attributes: { headsign: 'Long Wharf' } }, { id: 's2', type: 'trip', attributes: { headsign: 'Long Wharf' } }]
};
const tt = normalizeTimetable(ttDoc, net, day, ['Boat-F1', 'Boat-F6'], at('06:00'));

describe('boats from the timetable', () => {
	it('reads sailings in landing order', () => {
		expect(tt.sailings).toHaveLength(2);
		expect(tt.sailings[0].stops).toEqual(['Boat-Hingham', 'place-aqu']);
		expect(tt.sailings[0].headsign).toBe('Long Wharf');
	});

	it('has a boat loading at the landing before it sails, then on its way', () => {
		const loading = timetableVehicles(tt, net, at('07:35'), []);
		expect(loading).toHaveLength(1);
		expect(loading[0]).toMatchObject({ stop: 'Boat-Hingham', status: 'STOPPED_AT', source: 'timetable', routeId: 'Boat-F1', label: '7:40 am' });
		const sailing = timetableVehicles(tt, net, at('08:00'), [])[0];
		expect(sailing).toMatchObject({ stop: 'place-aqu', prevStop: 'Boat-Hingham', status: 'IN_TRANSIT_TO' });
		expect(sailing.lat).toBeGreaterThan(42.2524);
		expect(timetableVehicles(tt, net, at('12:00'), [])).toHaveLength(0);
	});

	it('steps aside when the route reports live positions, or a sailing is cancelled', () => {
		const real = { routeId: 'Boat-F1' } as Vehicle;
		expect(timetableVehicles(tt, net, at('07:35'), [real])).toHaveLength(0);
		const cancel = { effect: 'CANCELLATION', lifecycle: 'NEW', routes: ['Boat-F1'], stops: [], trips: ['s1'] } as unknown as Alert;
		expect(timetableVehicles(tt, net, at('07:35'), [], [cancel])).toHaveLength(0);
		expect(timetableVehicles(tt, net, at('16:55'), [], [cancel])).toHaveLength(1);
	});

	it('knows which boats sail today and stops planning on them after the last one', () => {
		const svc = ferryService(tt)!;
		expect(svc.first['Boat-F1']).toBe(at('07:40'));
		expect(svc.last['Boat-F1']).toBe(at('17:00'));
		expect(ferriesOff(net, svc, at('09:00'))).toEqual(['Boat-F6']);
		expect(ferriesOff(net, svc, at('16:50')).sort()).toEqual(['Boat-F1', 'Boat-F6']);
		// No timetable: the seasonal boats are left out, the year-round ones assumed to sail.
		expect(ferriesOff(net, null, at('09:00'))).toEqual(['Boat-F6']);
	});
});
