// Synthetic trains for the simulator: departures at realistic headways, some slow, a few held.
import type { VehicleView } from '../../src/lib/game/engine.ts';
import { legMinutes } from '../../src/lib/game/routing.ts';
import { haversineKm } from '../../src/lib/geo.ts';
import type { Network } from '../../src/lib/netbuild.ts';
import { cityNet } from './city.ts';

let net: Network = cityNet();
/** Play on another network (a real city's) instead of the synthetic one. */
export function useNetwork(n: Network) {
	net = n;
}
// ---------- trains ----------
export const HEADWAY: Record<string, number> = { subway: 8, light: 10, commuter: 55, bus: 10, ferry: 50 };
export interface Run {
	id: string;
	label: string;
	routeId: string;
	direction: number;
	headsign: string;
	stops: string[];
	times: number[]; // arrival time (ms) at each stop
}
export function scheduleDay(dayStart: number, r: () => number): Run[] {
	const runs: Run[] = [];
	const modeOf = new Map(net.routes.map((x) => [x.id, x.mode]));
	for (const p of net.patterns) {
		const mode = modeOf.get(p.routeId)!;
		const h = HEADWAY[mode];
		let n = 0;
		for (let t = dayStart + 30 * 60_000; t < dayStart + 19.15 * 3600_000; t += h * 60_000 * (0.6 + r() * 0.8)) {
			// Some trains run slow all trip; a few get held somewhere for 5 to 12 minutes.
			const slow = 1 + r() * 0.4;
			const holdAt = r() < 0.15 ? 1 + Math.floor(r() * (p.stops.length - 1)) : -1;
			const times = [t];
			for (let i = 1; i < p.stops.length; i++) {
				const a = net.stations[p.stops[i - 1]],
					b = net.stations[p.stops[i]];
				// Buses are the least dependable: traffic slows a third of them badly.
				const traffic = mode === 'bus' && r() < 0.33 ? 1.35 : 1;
				let m = legMinutes(p.hopKm?.[i - 1] ?? haversineKm(a.lat, a.lon, b.lat, b.lon), mode) * slow * traffic + 0.5;
				if (i === holdAt) m += 4 + r() * 11;
				times.push(times[i - 1] + m * 60_000);
			}
			runs.push({ id: `${p.id}-${dayStart}-${n++}`, label: `${p.routeId}${n}`, routeId: p.routeId, direction: p.direction, headsign: p.headsign, stops: p.stops, times });
		}
	}
	return runs;
}
export function vehiclesAt(runs: Run[], now: number, blocked: Set<string>): VehicleView[] {
	const out: VehicleView[] = [];
	for (const r of runs) {
		if (now < r.times[0] || now > r.times[r.times.length - 1] + 30_000) continue;
		if (blocked.has(r.routeId)) continue;
		const last = r.times.length - 1;
		const i = r.times.findIndex((t) => t > now);
		// Past the last arrival: standing at the terminal until it leaves service.
		const atStop = i < 0 || Math.abs(now - r.times[Math.max(0, i - 1)]) < 30_000;
		const k = i < 0 ? last : atStop ? Math.max(0, i - 1) : i;
		out.push({
			id: r.id,
			label: r.label,
			routeId: r.routeId,
			direction: r.direction,
			status: atStop ? 'STOPPED_AT' : 'IN_TRANSIT_TO',
			stop: r.stops[k],
			prevStop: k > 0 ? r.stops[k - 1] : null,
			headsign: r.headsign,
			carriages: [{ pct: 20 + Math.round(((k * 37 + r.label.length * 11) % 60)) }]
		});
	}
	return out;
}

