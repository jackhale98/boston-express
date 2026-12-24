// Synthetic trains for the simulator: departures at realistic headways, some slow, a few held.
import type { VehicleView } from '../../src/lib/game/engine.ts';
import { legMinutes, reliability } from '../../src/lib/game/routing.ts';
import { atStations, bandAt, SCHEDULE_DAYS } from '../../src/lib/schedule.ts';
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
/**
 * A day's trains from the real timetable (when the network carries one): railroads and boats train by train
 * as published, everything else at the frequency the timetable gives for each part of the day, each run
 * taking the timetable's times. On top, delays as often as each line's real record says it runs late: a
 * late trip is held 4 to 15 minutes somewhere, its first stop included (buses up to 20), an on-time one wanders a
 * little either side of its times, and now and then a trip doesn't run at all.
 */
function timetableDay(dayStart: number, r: () => number): Run[] {
	const sched = atStations(net.schedule!, net.childToParent);
	const runs: Run[] = [];
	const midnight = dayStart - 5 * 3600_000; // dayStart is 5 am
	const wd = new Date(dayStart + 7 * 3600_000).getUTCDay();
	const day = wd === 0 ? 'sunday' : wd === 6 ? 'saturday' : 'weekday';
	const di = SCHEDULE_DAYS.indexOf(day);
	const modeOf = new Map(net.routes.map((x) => [x.id, x.mode]));
	const name = (id: string) => net.stations[id]?.name ?? '';
	for (const [routeId, rs] of Object.entries(sched.r)) {
		const mode = modeOf.get(routeId);
		if (!mode) continue;
		const onTime = reliability(routeId);
		for (const [dir, d] of Object.entries(rs.d)) {
			for (const [ci, c] of d.c.entries()) {
				let starts: number[];
				if (c.x) starts = (c.x[di] ?? []).map((m) => midnight + m * 60_000);
				else {
					// Every few minutes between the first and last trains, at this stopping order's share of them.
					const first = c.s[0];
					const e = d.e[first];
					if (!e || e[di * 2] < 0) continue;
					const from = d.c.filter((o) => o.s.indexOf(first) >= 0 && o.s.indexOf(first) < o.s.length - 1);
					const w = (o: { w?: number | number[] }) => (Array.isArray(o.w) ? (o.w[di] ?? 0) : (o.w ?? 1));
					const all = from.reduce((t, o) => t + w(o), 0);
					if (!all || !w(c)) continue;
					const share = w(c) / all;
					starts = [];
					for (let t = midnight + e[di * 2] * 60_000; t <= midnight + e[di * 2 + 1] * 60_000; ) {
						starts.push(t);
						const h = d.h[first]?.[bandAt(t)] ?? 0;
						if (!h) {
							// A gap in service (the small hours): pick up at the next band that runs.
							t += 30 * 60_000;
							continue;
						}
						t += (h / share) * 60_000 * (0.8 + r() * 0.4);
					}
				}
				let n = 0;
				for (const t0 of starts) {
					if (r() < 0.015) continue; // cancelled
					const pace = rs.pace[bandAt(t0)] || 1;
					const late = r() > onTime;
					// Held at any stop, the first too: most Commuter Rail freight boards downtown, where the train starts.
					const holdAt = late ? Math.floor(r() * c.s.length) : -1;
					const held = () => 4 + r() * (mode === 'bus' ? 16 : 11);
					const times = [t0 + (holdAt === 0 ? held() * 60_000 : 0)];
					for (let j = 1; j < c.s.length; j++) {
						let m = ((c.t[j] - c.t[j - 1]) / 60) * pace * (0.97 + r() * 0.11);
						if (j === holdAt) m += held();
						times.push(times[j - 1] + Math.max(0.5, m) * 60_000);
					}
					runs.push({ id: `${routeId}-${dir}-${ci}-${dayStart}-${n++}`, label: `${routeId}${n}`, routeId, direction: Number(dir), headsign: name(c.s[c.s.length - 1]), stops: c.s, times });
				}
			}
		}
	}
	return runs;
}

export function scheduleDay(dayStart: number, r: () => number): Run[] {
	if (net.schedule) return timetableDay(dayStart, r);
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

