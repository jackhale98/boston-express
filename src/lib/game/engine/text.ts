// The company log and the words it uses.
import type { Network } from '../../network.svelte';
import { WALK } from '../routing.ts';
import type { Ctx, GameState, LogEntry, VehicleView } from './types.ts';

// ---------- helpers ----------

export function log(s: GameState, ctx: Ctx, kind: LogEntry['kind'], text: string, shipment?: string) {
	s.log.unshift({ t: ctx.now, kind, text, shipment });
	if (s.log.length > 80) s.log.length = 80;
}
export const name = (ctx: Ctx, id: string) => ctx.net.stations[id]?.name ?? id;
export const routeName = (net: Network, id: string) => {
	if (id === WALK) return 'porter’s cart';
	const r = net.routes.find((x) => x.id === id);
	if (!r) return id;
	return r.mode === 'commuter' ? `${r.name} train` : r.mode === 'bus' ? `${r.name} bus` : r.name;
};
/** "Red Line 1854", "Route 28 bus 1702", "the 7:40 am Hingham/Hull Ferry". */
export function vehicleWords(net: Network, v: VehicleView): string {
	if (v.source === 'timetable') return `the ${v.label} ${routeName(net, v.routeId)}`;
	return `${routeName(net, v.routeId)} ${v.label}`;
}


export const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
