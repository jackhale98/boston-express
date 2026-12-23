// Live arrival times for cargo on the move, from the agency's predictions that ride on each train in /live
// (`arrivals`, a train's next few stations): for a lot aboard a train, when that train reaches the end of the
// lot's leg; for a lot on the platform, when the next train it can board gets there. The projection reads these
// (track.ts `predicted`) for the card's estimate and words only: cargo still moves by where trains are.
import { vehicleServes, type GameState, type VehicleView } from './engine.ts';
import { turnedBack } from './engine/movement.ts';
import { rideFor, WALK } from './routing.ts';

/** A train as /live serves it: the engine's view, plus its predicted arrivals (station, ms) in order. */
export type PredictingVehicle = VehicleView & { arrivals?: [string, number][] };

/** A train due this little before the cargo is ready may still be standing there for it. */
const STILL_THERE_MS = 30_000;

/** The predicted arrival (ms) for each lot that has one, by lot id. */
export function predictedArrivals(s: GameState, vehicles: Record<string, PredictingVehicle>, now: number): Record<string, number> {
	const out: Record<string, number> = {};
	let trains: PredictingVehicle[] | null = null;
	for (const sh of s.shipments) {
		if (sh.status !== 'active' || sh.carry) continue;
		for (const lot of sh.lots) {
			const leg = lot.legs[lot.leg];
			if (!leg || leg.routeId === WALK) continue;
			if (lot.state === 'riding') {
				const v = lot.vehicleId ? vehicles[lot.vehicleId] : undefined;
				// Not once it has turned back: that isn't the run the cargo is on.
				if (!v?.arrivals?.length || turnedBack(lot, v)) continue;
				const at = arrivalAt(v.arrivals, leg.stops, leg.to, rideFor(leg, lot.boardedAt ?? now));
				if (at !== null) out[lot.id] = at;
			} else if (lot.state === 'waiting' || lot.state === 'handling') {
				trains ??= Object.values(vehicles).filter((v) => v.arrivals?.length || v.status === 'STOPPED_AT');
				const ready = lot.state === 'handling' ? Math.max(now, lot.readyAt) : now;
				let best: number | null = null;
				for (const v of trains) {
					if (v.skips?.includes(lot.at) || !vehicleServes(v, leg)) continue;
					// Standing at the platform now, for cargo already there: it goes on this one.
					const due = lot.state === 'waiting' && v.stop === lot.at && v.status === 'STOPPED_AT' ? now : v.arrivals?.find(([st]) => st === lot.at)?.[1];
					if (due === undefined || due < ready - STILL_THERE_MS) continue;
					if (best === null || due < best) best = due;
				}
				if (best !== null) out[lot.id] = Math.max(best, ready);
			}
		}
	}
	return out;
}

/**
 * When a train reaches `to`: its prediction there, or beyond the stations predicted, the last one predicted on the
 * leg plus the leg's run time per stop for the stops left (`rideMin` for the whole leg, by the timetable).
 */
export function arrivalAt(arrivals: [string, number][], stops: string[], to: string, rideMin: number): number | null {
	const iTo = stops.indexOf(to);
	let last: { i: number; t: number } | null = null;
	for (const [st, t] of arrivals) {
		if (st === to) return t;
		const i = stops.indexOf(st);
		if (i >= 0 && i < iTo && (!last || i > last.i)) last = { i, t };
	}
	if (!last || stops.length < 2) return null;
	return last.t + ((iTo - last.i) * rideMin * 60_000) / (stops.length - 1);
}
