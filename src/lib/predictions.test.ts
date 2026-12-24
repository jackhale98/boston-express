// The MBTA's predictions laid on the trains the Dispatcher serves (feed.ts): each train's next arrivals and the
// stations its trip skips, in the shape the V3 API answers with.
import { describe, expect, it } from 'vitest';
import { attachPredictions, keepPredictions, normalizeAlerts, predictionParams, stopParents, type FeedDoc, type FeedNet, type Vehicle } from './feed';

const NOW = Date.parse('2026-12-21T14:15:00Z');
const net: FeedNet = {
	routes: [
		{ id: 'Orange', mode: 'subway' },
		{ id: 'Green-E', mode: 'light' },
		{ id: 'CR-Worcester', mode: 'commuter' },
		{ id: 'Boat-F1', mode: 'ferry' },
		{ id: '39', mode: 'bus' }
	],
	stations: Object.fromEntries(['place-bbsta', 'place-masta', 'place-rugg', 'place-rcmnl', 'place-jaksn'].map((id) => [id, { lat: 42.3, lon: -71.1, routes: ['Orange'] }])),
	childToParent: { '70014': 'place-bbsta', '70012': 'place-masta', '70010': 'place-rugg', '70008': 'place-rcmnl', '70006': 'place-jaksn', '70015': 'place-bbsta' }
};
const train = (id: string, tripId: string | null, extra: Partial<Vehicle> = {}): Vehicle => ({
	id,
	label: id,
	routeId: 'Orange',
	direction: 0,
	lat: 42.3,
	lon: -71.1,
	bearing: 0,
	status: 'IN_TRANSIT_TO',
	stop: 'place-bbsta',
	prevStop: null,
	headsign: 'Forest Hills',
	tripId,
	updatedAt: NOW,
	carriages: [],
	occupancy: null,
	...extra
});
const iso = (ms: number) => new Date(ms).toISOString();
const pred = (vehicle: string | null, trip: string, stop: string, at: number | null, rel: string | null = null, dep?: number) => ({
	id: `prediction-${trip}-${stop}`,
	type: 'prediction',
	attributes: { arrival_time: at === null ? null : iso(at), departure_time: dep ? iso(dep) : at === null ? null : iso(at + 30_000), schedule_relationship: rel },
	relationships: {
		route: { data: { id: 'Orange', type: 'route' } },
		stop: { data: { id: stop, type: 'stop' } },
		trip: { data: { id: trip, type: 'trip' } },
		vehicle: { data: vehicle ? { id: vehicle, type: 'vehicle' } : null }
	}
});

describe('the predictions request', () => {
	it('asks for the rail and boat routes only, and only the fields used', () => {
		const p = predictionParams(net)!;
		expect(p['filter[route]']).toBe('Orange,Green-E,CR-Worcester,Boat-F1');
		expect(p['fields[prediction]']).toBe('arrival_time,departure_time,schedule_relationship');
		expect(predictionParams({ ...net, routes: [{ id: '39', mode: 'bus' }] })).toBeNull();
	});
});

describe('predictions on the trains', () => {
	it('gives a train its next three stations in the order it reaches them, by parent station', () => {
		const vs = { o1: train('o1', 't1') };
		const doc: FeedDoc = {
			data: [
				pred('o1', 't1', '70010', NOW + 200_000),
				pred('o1', 't1', '70014', NOW + 20_000),
				pred('o1', 't1', '70015', NOW + 25_000), // the same station's other platform
				pred('o1', 't1', '70012', NOW + 90_000),
				pred('o1', 't1', '70008', NOW + 300_000)
			]
		};
		attachPredictions(vs, doc, net, NOW);
		expect(vs.o1.arrivals).toEqual([
			['place-bbsta', NOW + 20_000],
			['place-masta', NOW + 90_000],
			['place-rugg', NOW + 200_000]
		]);
		expect(vs.o1.skips).toBeUndefined();
	});

	it('keeps skipped stations apart, and leaves out cancelled ones and other trips', () => {
		const vs = { o1: train('o1', 't1'), o2: train('o2', 't2') };
		const doc: FeedDoc = {
			data: [
				pred('o1', 't1', '70014', null, 'SKIPPED'),
				pred('o1', 't1', '70012', NOW + 60_000),
				pred('o1', 't1', '70010', NOW + 120_000, 'CANCELLED'),
				pred('o1', 't9', '70008', NOW + 30_000), // the trip it runs next
				pred(null, 't2', '70008', NOW + 30_000) // a trip no train has started
			]
		};
		attachPredictions(vs, doc, net, NOW);
		expect(vs.o1.arrivals).toEqual([['place-masta', NOW + 60_000]]);
		expect(vs.o1.skips).toEqual(['place-bbsta']);
		expect(vs.o2.arrivals).toBeUndefined();
	});

	it('drops arrivals well behind, unless the train is still standing there, and those too far ahead', () => {
		const vs = { o1: train('o1', 't1', { status: 'STOPPED_AT' }) };
		const doc: FeedDoc = {
			data: [
				pred('o1', 't1', '70006', NOW - 300_000, null, NOW - 280_000), // left long ago
				pred('o1', 't1', '70008', NOW - 120_000, null, NOW + 15_000), // arrived two minutes ago, leaving soon
				pred('o1', 't1', '70014', NOW + 45 * 60_000)
			]
		};
		attachPredictions(vs, doc, net, NOW);
		expect(vs.o1.arrivals).toEqual([['place-rcmnl', NOW - 120_000]]);
	});

	it('replaces what a train had, and clears it when the train has none', () => {
		const vs = { o1: train('o1', 't1', { arrivals: [['place-jaksn', NOW]], skips: ['place-rugg'] }) };
		attachPredictions(vs, { data: [] }, net, NOW);
		expect('arrivals' in vs.o1 || 'skips' in vs.o1).toBe(false);
	});

	it('keeps the last ones, on the same trip, when the predictions could not be fetched', () => {
		const prev = {
			o1: train('o1', 't1', { arrivals: [['place-bbsta', NOW - 90_000], ['place-masta', NOW + 30_000]], skips: ['place-rugg'] }),
			o2: train('o2', 't2', { arrivals: [['place-masta', NOW + 30_000]] })
		};
		const vs = { o1: train('o1', 't1'), o2: train('o2', 't3') };
		keepPredictions(vs, prev, NOW);
		expect(vs.o1.arrivals).toEqual([['place-masta', NOW + 30_000]]);
		expect(vs.o1.skips).toEqual(['place-rugg']);
		expect(vs.o2.arrivals).toBeUndefined(); // a new trip: last time's aren't its
	});

	it('places a terminal’s tracks by the stations looked up for them, and gives none while the first is unknown', () => {
		const vs = { o1: train('o1', 't1', { status: 'STOPPED_AT', stop: 'place-bbsta' }) };
		const doc: FeedDoc = { data: [pred('o1', 't1', 'Back Bay-02', NOW + 240_000), pred('o1', 't1', '70012', NOW + 330_000), pred('o1', 't1', '70010', null, 'SKIPPED')] };
		// Unknown: no arrivals (it would read as gone from where it stands), the stations skipped all the same.
		expect(attachPredictions(vs, doc, net, NOW)).toEqual(['Back Bay-02']);
		expect(vs.o1.arrivals).toBeUndefined();
		expect(vs.o1.skips).toEqual(['place-rugg']);
		const parents = stopParents(
			{
				data: [
					{ id: 'Back Bay-02', type: 'stop', attributes: {}, relationships: { parent_station: { data: { id: 'place-bbsta', type: 'stop' } } } },
					{ id: 'Elsewhere-01', type: 'stop', attributes: {}, relationships: { parent_station: { data: { id: 'place-nowhere', type: 'stop' } } } }
				]
			},
			net
		);
		expect(parents).toEqual({ 'Back Bay-02': 'place-bbsta' });
		expect(attachPredictions(vs, doc, net, NOW, parents)).toEqual([]);
		expect(vs.o1.arrivals).toEqual([
			['place-bbsta', NOW + 240_000],
			['place-masta', NOW + 330_000]
		]);
	});
});

describe('Commuter Rail expresses', () => {
	const stops = ['place-bbsta', 'place-masta', 'place-rugg', 'place-rcmnl', 'place-jaksn'];
	const rail: FeedNet = { ...net, patterns: ['CR-Worcester', 'Orange'].map((routeId) => ({ routeId, direction: 0, headsign: 'Forest Hills', stops })) };
	// Calls at the first and fourth stations; nothing is predicted past the fourth.
	const calls = (id: string, trip: string) => [pred(id, trip, '70014', NOW + 20_000), pred(id, trip, '70008', NOW + 300_000)];

	it('say which stations they run past, and nothing of those beyond the last prediction', () => {
		const vs = { c1: train('c1', 't1', { routeId: 'CR-Worcester' }), o1: train('o1', 't2') };
		const doc: FeedDoc = { data: [...calls('c1', 't1'), ...calls('o1', 't2')] };
		attachPredictions(vs, doc, rail, NOW);
		expect(vs.c1.misses).toEqual(['place-masta', 'place-rugg']);
		// A gap in the subway's predictions is only a gap: no expresses there.
		expect(vs.o1.misses).toBeUndefined();
		const next = { c1: train('c1', 't1', { routeId: 'CR-Worcester' }) };
		keepPredictions(next, vs, NOW + 15_000);
		expect(next.c1.misses).toEqual(['place-masta', 'place-rugg']);
	});

	it('claim nothing around a platform the network doesn’t know yet', () => {
		const vs = { c1: train('c1', 't1', { routeId: 'CR-Worcester' }) };
		attachPredictions(vs, { data: [...calls('c1', 't1'), pred('c1', 't1', 'BNT-0000', NOW + 90_000)] }, rail, NOW);
		expect(vs.c1.misses).toEqual([]);
	});
});

describe('alerts about particular trains', () => {
	const alert = (id: string, effect: string, entities: { route?: string; trip?: string; stop?: string }[]) => ({
		id,
		type: 'alert',
		attributes: { header: id, short_header: null, effect, severity: 4, cause: 'UNKNOWN', lifecycle: 'NEW', updated_at: iso(NOW), active_period: [], informed_entity: entities.map((e) => ({ activities: ['BOARD', 'EXIT', 'RIDE'], ...e })) }
	});
	const read = (effect: string, entities: { route?: string; trip?: string; stop?: string }[]) => normalizeAlerts({ data: [alert('x', effect, entities)] }, net, NOW)[0];

	it('are told from the line’s own: every part of them names a trip, and only a few', () => {
		expect(read('DELAY', [{ route: 'CR-Worcester', trip: 't1', stop: '70014' }, { route: 'CR-Worcester', trip: 't1', stop: '70012' }])).toMatchObject({ trains: true, trips: ['t1'] });
		expect(read('DELAY', [{ route: 'CR-Worcester' }, { route: 'CR-Worcester', trip: 't1' }]).trains).toBeUndefined();
		expect(read('DELAY', ['t1', 't2', 't3', 't4'].map((trip) => ({ route: 'CR-Worcester', trip }))).trains).toBeUndefined();
		// A day's sailings called off are named one by one, as a suspension: the whole line's.
		expect(read('SUSPENSION', [{ route: 'Boat-F1', trip: 't1' }]).trains).toBeUndefined();
	});
});
