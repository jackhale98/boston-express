// The trains a player carrying a job may be on, line by line: their trip's own lines in order (the train they set out
// on, then each they change to), then anything else calling where they are, should they go their own way.
import type { Vehicle } from '../../feed.ts';
import type { Network } from '../../network.svelte';
import { carries } from '../engine/movement.ts';
import type { Lot } from '../engine/types.ts';
import { WALK } from '../routing.ts';

export interface AboardTrain {
	v: Vehicle;
	/** Where the rider got on, said with the choice when the train isn't on the way still planned (engine boardTrain). */
	at?: string;
}
export interface AboardLine {
	routeId: string;
	/** The leg of the trip it rides; none for a line off the planned way. */
	leg?: number;
	trains: AboardTrain[];
}

/** How far a train is from a rider getting on at the first of `stops`: at its platform, just gone, coming in, then stop by stop on. */
function order(v: Vehicle, stops: string[]): number {
	const i = stops.indexOf(v.stop!);
	return i > 0 ? i : v.status === 'STOPPED_AT' ? 0 : 1.5;
}

/** The lines of the planned way, each with its trains going that way, the likeliest first. */
export function plannedLines(lot: Pick<Lot, 'legs' | 'leg'>, vehicles: Vehicle[]): AboardLine[] {
	return lot.legs.flatMap((leg, j) => {
		if (leg.routeId === WALK) return [];
		const trains = vehicles
			.filter((v) => {
				if (!v.stop || !carries(v, leg)) return false;
				const i = leg.stops.indexOf(v.stop);
				return i >= 0 && !(i === leg.stops.length - 1 && v.status === 'STOPPED_AT');
			})
			.sort((a, b) => order(a, leg.stops) - order(b, leg.stops))
			// Back on a line already left (a wrong tap put right): the way is laid again from where it was boarded.
			.map((v) => ({ v, ...(j < lot.leg ? { at: leg.from } : {}) }));
		return [{ routeId: leg.routeId, leg: j, trains }];
	});
}

/** Any other train at, or just out of, a station the rider may be at: rail and boats before buses. */
export function otherTrains(net: Pick<Network, 'routes'>, lot: Pick<Lot, 'legs' | 'leg' | 'at' | 'vehicleId'>, vehicles: Vehicle[]): AboardTrain[] {
	const planned = new Set(plannedLines(lot, vehicles).flatMap((l) => l.trains.map((t) => t.v.id)));
	const on = vehicles.find((v) => v.id === lot.vehicleId);
	// Where their train is now and was last, where they were to change, and where they got on.
	const here = [...new Set([on?.stop, on?.prevStop, lot.legs[lot.leg]?.to, lot.at].filter((x): x is string => !!x))];
	const bus = new Set(net.routes.filter((r) => r.mode === 'bus').map((r) => r.id));
	return vehicles
		.flatMap((v) => {
			if (planned.has(v.id) || v.id === lot.vehicleId || !v.stop) return [];
			const at = here.findIndex((x) => (v.status === 'STOPPED_AT' ? v.stop === x : v.prevStop === x || v.stop === x));
			return at < 0 ? [] : [{ v, at: here[at], rank: (bus.has(v.routeId) ? 10 : 0) + at }];
		})
		.sort((a, b) => a.rank - b.rank)
		.map(({ v, at }) => ({ v, at }));
}
