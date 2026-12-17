// Route planning over the real network. Pure functions: no Svelte, no network calls.
import { haversineKm } from '../geo';
import { legMinutes, type Mode, type Network } from '../network.svelte';

export interface Edge {
	to: string;
	routeId: string;
	mode: Mode;
	minutes: number;
}
export type Graph = Record<string, Edge[]>;

/** A train service that can carry a leg: any pattern that visits `from` before `to`. */
export interface Accept {
	routeId: string;
	direction: number;
	headsign: string;
	stops: string[];
}
export interface Leg {
	routeId: string;
	mode: Mode;
	from: string;
	to: string;
	stops: string[]; // inclusive
	minutes: number; // riding minutes estimate
	accept: Accept[];
	/** Headsigns of same-line trains that do not serve this leg (e.g. Ashmont trains for a Braintree leg). */
	reject: string[];
}
export interface RouteOption {
	legs: Leg[];
	minutes: number; // door to door estimate incl. waits and handling
	tariff: number;
	transfers: number;
	label: string;
}

/** Expected wait for the next train, minutes. A real headway model comes from history later. */
export const WAIT: Record<Mode, number> = { subway: 5, light: 7, commuter: 40 };

export function buildGraph(net: Network): Graph {
	const g: Graph = {};
	const modeOf = new Map(net.routes.map((r) => [r.id, r.mode]));
	const seen = new Set<string>();
	for (const p of net.patterns) {
		const mode = modeOf.get(p.routeId) ?? 'subway';
		for (let i = 0; i < p.stops.length - 1; i++) {
			const a = p.stops[i],
				b = p.stops[i + 1];
			const key = `${a}>${b}>${p.routeId}`;
			if (seen.has(key)) continue;
			seen.add(key);
			const sa = net.stations[a],
				sb = net.stations[b];
			if (!sa || !sb) continue;
			const km = haversineKm(sa.lat, sa.lon, sb.lat, sb.lon);
			(g[a] ??= []).push({ to: b, routeId: p.routeId, mode, minutes: legMinutes(km, mode) });
		}
	}
	return g;
}

export function acceptsFor(net: Network, from: string, to: string): Accept[] {
	const out: Accept[] = [];
	for (const p of net.patterns) {
		const i = p.stops.indexOf(from);
		if (i < 0) continue;
		const j = p.stops.indexOf(to, i + 1);
		if (j < 0) continue;
		out.push({ routeId: p.routeId, direction: p.direction, headsign: p.headsign, stops: p.stops });
	}
	return out;
}

export function rejectsFor(net: Network, accept: Accept[]): string[] {
	const ok = new Set(accept.map((a) => `${a.routeId}|${a.direction}|${a.headsign}`));
	const lines = new Set(accept.map((a) => `${a.routeId}|${a.direction}`));
	return net.patterns
		.filter((p) => lines.has(`${p.routeId}|${p.direction}`) && !ok.has(`${p.routeId}|${p.direction}|${p.headsign}`))
		.map((p) => p.headsign);
}

export interface PlanOptions {
	avoidRoutes?: Set<string>;
	/** Per-route stations a suspension or shuttle covers: no train runs into or out of them on that route. */
	avoidStops?: Map<string, Set<string>>;
	noHandling?: Set<string>; // stations where cargo cannot be loaded or unloaded
	handlingMinutes?: number;
	penalty?: Map<string, number>; // per-route cost multiplier, used to find alternatives
}

interface Node {
	station: string;
	route: string | null;
}

/** Dijkstra over (station, current route) so changing trains costs a wait plus handling time. */
export function plan(net: Network, g: Graph, from: string, to: string, o: PlanOptions = {}): Leg[] | null {
	if (from === to) return null;
	const handling = o.handlingMinutes ?? 4;
	const key = (n: Node) => `${n.station}|${n.route ?? ''}`;
	const dist = new Map<string, number>();
	const prev = new Map<string, { node: Node; edge: Edge | null }>();
	const start: Node = { station: from, route: null };
	dist.set(key(start), 0);
	// Small binary heap.
	const heap: [number, Node][] = [[0, start]];
	const push = (d: number, n: Node) => {
		heap.push([d, n]);
		let i = heap.length - 1;
		while (i > 0) {
			const p = (i - 1) >> 1;
			if (heap[p][0] <= heap[i][0]) break;
			[heap[p], heap[i]] = [heap[i], heap[p]];
			i = p;
		}
	};
	const pop = () => {
		const top = heap[0];
		const last = heap.pop()!;
		if (heap.length) {
			heap[0] = last;
			let i = 0;
			for (;;) {
				const l = 2 * i + 1,
					r = l + 1;
				let m = i;
				if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
				if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
				if (m === i) break;
				[heap[m], heap[i]] = [heap[i], heap[m]];
				i = m;
			}
		}
		return top;
	};
	let goal: Node | null = null;
	while (heap.length) {
		const [d, n] = pop();
		if (d > (dist.get(key(n)) ?? Infinity)) continue;
		if (n.station === to && n.route) {
			goal = n;
			break;
		}
		for (const e of g[n.station] ?? []) {
			if (o.avoidRoutes?.has(e.routeId)) continue;
			const cut = o.avoidStops?.get(e.routeId);
			if (cut && (cut.has(n.station) || cut.has(e.to))) continue;
			const changing = n.route !== e.routeId;
			if (changing && o.noHandling?.has(n.station)) continue;
			// Arriving somewhere we cannot unload is fine only if we ride through.
			let cost = e.minutes * (o.penalty?.get(e.routeId) ?? 1);
			if (changing) cost += WAIT[e.mode] + (n.route ? handling : 0);
			const nn: Node = { station: e.to, route: e.routeId };
			const nd = d + cost;
			if (nd < (dist.get(key(nn)) ?? Infinity)) {
				dist.set(key(nn), nd);
				prev.set(key(nn), { node: n, edge: e });
				push(nd, nn);
			}
		}
	}
	if (!goal || o.noHandling?.has(to)) return null;

	// Walk back into edges, then group by route into legs.
	const edges: { from: string; e: Edge }[] = [];
	let cur: Node = goal;
	while (prev.has(key(cur))) {
		const p = prev.get(key(cur))!;
		edges.unshift({ from: p.node.station, e: p.edge! });
		cur = p.node;
	}
	const legs: Leg[] = [];
	for (const { from: f, e } of edges) {
		const last = legs[legs.length - 1];
		if (last && last.routeId === e.routeId) {
			last.to = e.to;
			last.stops.push(e.to);
			last.minutes += e.minutes;
		} else {
			legs.push({ routeId: e.routeId, mode: e.mode, from: f, to: e.to, stops: [f, e.to], minutes: e.minutes, accept: [], reject: [] });
		}
	}
	for (const l of legs) {
		l.minutes = Math.round(l.minutes);
		l.accept = acceptsFor(net, l.from, l.to);
		l.reject = rejectsFor(net, l.accept);
	}
	return legs;
}

/** Freight tariff charged up front: subway is cheap per stop, Commuter Rail is priced by distance. */
export function tariffFor(net: Network, legs: Leg[]): number {
	let t = 0;
	for (const l of legs) {
		const stops = l.stops.length - 1;
		if (l.mode === 'commuter') {
			const a = net.stations[l.from],
				b = net.stations[l.to];
			t += 8 + 0.6 * haversineKm(a.lat, a.lon, b.lat, b.lon);
		} else if (l.mode === 'light') t += 1 + 0.8 * stops;
		else t += 2 + 1 * stops;
	}
	t += 2 * Math.max(0, legs.length - 1); // transfer handling fee
	return Math.round(t);
}

export function estimateMinutes(legs: Leg[], handling: number): number {
	let m = 0;
	legs.forEach((l, i) => {
		m += WAIT[l.mode] + l.minutes + (i > 0 ? handling : 0);
	});
	return Math.round(m);
}

/** Up to three genuinely different options: fastest, then ones that avoid the previous options' lines. */
export function options(net: Network, g: Graph, from: string, to: string, o: PlanOptions = {}): RouteOption[] {
	const out: RouteOption[] = [];
	const penalty = new Map<string, number>();
	const sigs = new Set<string>();
	const handling = o.handlingMinutes ?? 4;
	for (let k = 0; k < 4 && out.length < 3; k++) {
		const legs = plan(net, g, from, to, { ...o, penalty });
		if (!legs) break;
		const sig = legs.map((l) => `${l.routeId}:${l.from}:${l.to}`).join('/');
		for (const l of legs) penalty.set(l.routeId, (penalty.get(l.routeId) ?? 1) * 1.9);
		if (sigs.has(sig)) continue;
		sigs.add(sig);
		const minutes = estimateMinutes(legs, handling);
		out.push({
			legs,
			minutes,
			tariff: tariffFor(net, legs),
			transfers: legs.length - 1,
			label: ''
		});
	}
	if (out.length) {
		const fastest = Math.min(...out.map((r) => r.minutes));
		const cheapest = Math.min(...out.map((r) => r.tariff));
		const fewest = Math.min(...out.map((r) => r.transfers));
		for (const r of out) {
			const tags = [];
			if (r.minutes === fastest) tags.push('Fastest');
			if (r.tariff === cheapest) tags.push('Cheapest');
			if (r.transfers === fewest) tags.push('Fewest changes');
			r.label = tags.join(', ') || 'Alternative';
		}
	}
	return out;
}
