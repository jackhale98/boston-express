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
