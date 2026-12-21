// Boston's refresh fetches the MBTA's predictions alongside the trains, once a tick for everyone, and serves each
// train's next arrivals and skipped stations in /live. A failed predictions request keeps the trains.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeDispatcher } from './support/harness';
import { unpackLive, packLive } from '../../src/lib/livewire';

const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const net = {
	routes: [
		{ id: 'Orange', mode: 'subway', directionDestinations: ['Forest Hills', 'Oak Grove'] },
		{ id: '39', mode: 'bus', directionDestinations: ['Forest Hills', 'Back Bay'] }
	],
	stations: {
		'place-bbsta': { name: 'Back Bay', lat: 42.347, lon: -71.075, routes: ['Orange'] },
		'place-masta': { name: 'Massachusetts Avenue', lat: 42.341, lon: -71.083, routes: ['Orange'] },
		'place-rugg': { name: 'Ruggles', lat: 42.336, lon: -71.089, routes: ['Orange'] }
	},
	childToParent: { '70014': 'place-bbsta', '70012': 'place-masta', '70010': 'place-rugg' },
	patterns: [],
	fetchedAt: 1
};
const vehicle = {
	id: 'O-1',
	type: 'vehicle',
	attributes: { label: '1401', latitude: 42.347, longitude: -71.075, bearing: 200, current_status: 'IN_TRANSIT_TO', direction_id: 0, updated_at: iso(NOW - 10_000), carriages: [], occupancy_status: null },
	relationships: { route: { data: { id: 'Orange', type: 'route' } }, stop: { data: { id: '70014', type: 'stop' } }, trip: { data: { id: 't1', type: 'trip' } } }
};
const pred = (stop: string, at: number | null, rel: string | null = null) => ({
	id: `p-${stop}`,
	type: 'prediction',
	attributes: { arrival_time: at === null ? null : iso(at), departure_time: at === null ? null : iso(at + 20_000), schedule_relationship: rel },
	relationships: { route: { data: { id: 'Orange', type: 'route' } }, stop: { data: { id: stop, type: 'stop' } }, trip: { data: { id: 't1', type: 'trip' } }, vehicle: { data: { id: 'O-1', type: 'vehicle' } } }
});

/** The MBTA as the refresh sees it; `predictions` answers /predictions (a status number fails it). */
function mbta(predictions: unknown | number) {
	const asked: string[] = [];
	vi.stubGlobal('fetch', async (u: string | URL) => {
		const url = new URL(String(u));
		asked.push(url.pathname + url.search);
		const body = url.pathname === '/vehicles' ? { data: [vehicle], included: [{ id: 't1', type: 'trip', attributes: { headsign: 'Forest Hills' } }] } : url.pathname === '/alerts' ? { data: [] } : url.pathname === '/predictions' ? predictions : { data: [] };
		if (typeof body === 'number') return new Response('{}', { status: body });
		return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
	});
	return asked;
}

function dispatcher() {
	const { priv } = makeDispatcher({ MBTA_API_KEY: 'KEY' });
	priv.net = net;
	priv.graph = null;
	priv.dataCheckedAt = NOW;
	return priv;
}

afterEach(() => vi.unstubAllGlobals());

describe('predictions on the server', () => {
	it('are fetched once a tick for the rail routes, and ride on each train in /live', async () => {
		const asked = mbta({ data: [pred('70014', NOW + 25_000), pred('70012', null, 'SKIPPED'), pred('70010', NOW + 200_000)] });
		const priv = dispatcher();
		await priv.refresh(NOW);
		const p = asked.find((x) => x.startsWith('/predictions'))!;
		expect(decodeURIComponent(p)).toContain('filter[route]=Orange&');
		expect(asked.filter((x) => x.startsWith('/predictions'))).toHaveLength(1);
		expect(priv.vehicles['O-1'].arrivals).toEqual([
			['place-bbsta', NOW + 25_000],
			['place-rugg', NOW + 200_000]
		]);
		expect(priv.vehicles['O-1'].skips).toEqual(['place-masta']);
		const served = unpackLive(JSON.parse(JSON.stringify(packLive(JSON.parse(priv.liveJson))))).vehicles[0];
		expect(served.skips).toEqual(['place-masta']);
		expect(served.arrivals?.map(([st]) => st)).toEqual(['place-bbsta', 'place-rugg']);
		expect((await priv.status()).predictions).toEqual({ at: NOW, vehicles: 1 });
	});

	it('keep the trains, and their last predictions, when the predictions request fails', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		mbta({ data: [pred('70014', NOW + 25_000), pred('70012', null, 'SKIPPED')] });
		const priv = dispatcher();
		await priv.refresh(NOW);
		mbta(429);
		await priv.refresh(NOW + 15_000);
		expect(priv.at).toBe(NOW + 15_000);
		expect(priv.vehicles['O-1'].arrivals).toEqual([['place-bbsta', NOW + 25_000]]);
		expect(priv.vehicles['O-1'].skips).toEqual(['place-masta']);
	});

	it('looks up a platform the network has no station for once, and keeps what it learns', async () => {
		const asked = mbta({ data: [pred('Back Bay-01', NOW + 25_000), pred('70010', NOW + 200_000)] });
		const stops = { data: [{ id: 'Back Bay-01', type: 'stop', attributes: { location_type: 0 }, relationships: { parent_station: { data: { id: 'place-bbsta', type: 'stop' } } } }] };
		const plain = globalThis.fetch;
		vi.stubGlobal('fetch', async (u: string | URL) => (new URL(String(u)).pathname === '/stops' ? (asked.push(String(u)), new Response(JSON.stringify(stops), { status: 200 })) : plain(u)));
		const priv = dispatcher();
		await priv.refresh(NOW);
		expect(priv.vehicles['O-1'].arrivals?.map(([st]: [string]) => st)).toEqual(['place-bbsta', 'place-rugg']);
		await priv.refresh(NOW + 15_000);
		expect(asked.filter((x) => x.includes('/stops')).length).toBe(1);
		expect(JSON.parse(priv.kv('stopParents:boston'))).toEqual({ 'Back Bay-01': 'place-bbsta' });
	});
});
