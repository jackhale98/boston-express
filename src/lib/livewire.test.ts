import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { LiveSnapshot, Vehicle } from './feed';
import { packLive, unpackLive } from './livewire';

const at = 1_797_565_864_518;
function vehicle(k: number): Vehicle {
	const cars = k % 3 === 0;
	return {
		id: `R-548D${(0x3500 + k).toString(16).toUpperCase()}`,
		label: String(1800 + k),
		routeId: k % 2 ? 'Red' : 'Orange',
		direction: k % 2,
		lat: 42.3 + k / 1000 + 0.000001234,
		lon: -71.05 - k / 1000 - 0.000004321,
		bearing: k % 4 ? 135 : 0,
		status: (['STOPPED_AT', 'INCOMING_AT', 'IN_TRANSIT_TO'] as const)[k % 3],
		stop: 'place-pktrm',
		prevStop: k % 5 ? 'place-dwnxg' : null,
		headsign: 'Braintree',
		tripId: `8015${1900 + k}`,
		updatedAt: at - (k % 40) * 1000,
		...(k % 5 ? { leftAt: at - (k % 30) * 1000 } : {}),
		carriages: Array.from({ length: 6 }, (_, c) => ({ label: String(1900 + c), occupancy: cars ? 'MANY_SEATS_AVAILABLE' : null, pct: cars ? c * 3 : null })),
		occupancy: null
	};
}

describe('the slim live shape', () => {
	const snap: LiveSnapshot = { at, alertsAt: at, vehicles: Array.from({ length: 300 }, (_, k) => vehicle(k)), alerts: [] };

	it('comes back as the same vehicles, minus the cars that report nothing', () => {
		const back = unpackLive(JSON.parse(JSON.stringify(packLive(snap))));
		expect(back.vehicles).toHaveLength(300);
		for (const [i, v] of back.vehicles.entries()) {
			const was = snap.vehicles[i];
			expect({ ...v, lat: 0, lon: 0, carriages: [] }).toEqual({ ...was, lat: 0, lon: 0, carriages: [] });
			expect(Math.abs(v.lat - was.lat)).toBeLessThan(1e-4);
			expect(v.carriages.map((c) => [c.label, c.pct])).toEqual(was.carriages.filter((c) => c.pct !== null || c.occupancy !== null).map((c) => [c.label, c.pct]));
		}
	});

	it('is much smaller, raw and compressed', () => {
		const full = JSON.stringify(snap);
		const slim = JSON.stringify(packLive(snap));
		expect(slim.length).toBeLessThan(full.length * 0.5);
		expect(gzipSync(slim).length).toBeLessThan(gzipSync(full).length * 0.85);
		console.log(`full ${full.length} (${gzipSync(full).length} gz), slim ${slim.length} (${gzipSync(slim).length} gz)`);
	});
});

describe('predicted arrivals and skipped stops', () => {
	const base = vehicle(1);
	const snap = (v: Partial<Vehicle>): LiveSnapshot => ({ at, alertsAt: at, vehicles: [{ ...base, ...v }], alerts: [] });
	const round = (s: LiveSnapshot) => unpackLive(JSON.parse(JSON.stringify(packLive(s)))).vehicles[0];

	it('come back as they went, to the second', () => {
		const arrivals: [string, number][] = [
			['place-pktrm', at + 40_000],
			['place-dwnxg', at + 130_000],
			['place-sstat', at + 250_000]
		];
		const v = round(snap({ arrivals, skips: ['place-chncl'] }));
		expect(v.arrivals).toEqual(arrivals);
		expect(v.skips).toEqual(['place-chncl']);
	});

	it('keep a train that calls everywhere apart from one whose stops aren’t known', () => {
		expect(round(snap({ misses: ['place-chncl'] })).misses).toEqual(['place-chncl']);
		expect(round(snap({ misses: [] })).misses).toEqual([]);
		expect('misses' in round(snap({}))).toBe(false);
	});

	it('leave out the first station when it is the train’s next stop, and count each time from the one before', () => {
		const p = packLive(snap({ stop: 'place-pktrm', arrivals: [['place-pktrm', at + 40_000], ['place-dwnxg', at + 130_000]] })).vs[0];
		expect(p.n).toEqual([40, 'place-dwnxg', 90]);
		const q = packLive(snap({ stop: 'place-pktrm', arrivals: [['place-dwnxg', at - 20_000]] })).vs[0];
		expect(q.n).toEqual(['place-dwnxg', -20]);
		expect(round(snap({ stop: 'place-pktrm', arrivals: [['place-dwnxg', at - 20_000]] })).arrivals).toEqual([['place-dwnxg', at - 20_000]]);
	});

	it('round to whole seconds once, so packing again changes nothing', () => {
		const s = snap({ arrivals: [['place-dwnxg', at + 40_400], ['place-sstat', at + 130_600], ['place-brdwy', at + 250_499]] });
		const once = packLive(s);
		expect(packLive(unpackLive(JSON.parse(JSON.stringify(once))))).toEqual(once);
		const back = unpackLive(once).vehicles[0].arrivals!;
		s.vehicles[0].arrivals!.forEach(([st, t], i) => {
			expect(back[i][0]).toBe(st);
			expect(Math.abs(back[i][1] - t)).toBeLessThanOrEqual(500);
		});
	});

	it('are left out when there are none', () => {
		const p = packLive(snap({})).vs[0];
		expect(p.n).toBeUndefined();
		expect(p.k).toBeUndefined();
		const v = round(snap({}));
		expect('arrivals' in v || 'skips' in v).toBe(false);
	});
});
