// How long a shipment still has to go, in a few words: on the loading dock's list and on a new company's first steps.
import type { Shipment } from '#lib/game/engine/types.ts';
import type { Projection } from '#lib/game/engine/track.ts';

export function toGo(p: Projection | null | undefined): string {
	if (!p) return '';
	if (p.status === 'night') return 'Moves in the morning';
	if (p.status === 'stranded') return 'Held up';
	if (p.status === 'silent') return 'No live data';
	if (p.highMin <= 1) return 'Arriving';
	return p.lowMin === p.highMin || p.highMin - p.lowMin <= 2 ? `${Math.max(1, p.etaMin)} min to go` : `${p.lowMin} to ${p.highMin} min to go`;
}

/** Minutes left on a job carried by hand: to pick it up, then to hand it over (below nought once over). */
export function carryLeft(sh: Shipment, now: number): number {
	if (!sh.carry) return 0;
	return sh.carry.stage === 'pickup'
		? Math.max(0, Math.round((sh.carry.deadline - now) / 60_000))
		: Math.round(sh.window - (now - (sh.carry.startedAt ?? sh.acceptedAt)) / 60_000);
}
