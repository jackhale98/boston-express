// The daily contract board. Seeded by the Boston service date, so every player sees the same board:
// that is the hook for a shared leaderboard later (same contracts, comparable results).
import type { Network } from '../network.svelte';
import { CARGO, kmBetween, type AlertView, type CargoKind, type Contract } from './engine';
import { estimateMinutes, plan, type Graph } from './routing';

export const BOARD_VERSION = 1;

/** Boston service day: trains after midnight still belong to yesterday until 3 am. */
export function serviceDay(now: number): string {
	const boston = new Date(new Date(now - 3 * 3600_000).toLocaleString('en-US', { timeZone: 'America/New_York' }));
	const y = boston.getFullYear();
	const m = String(boston.getMonth() + 1).padStart(2, '0');
	const d = String(boston.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

function hash(str: string): number {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}
export function rng(seed: number) {
	let a = seed;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
const pick = <T>(r: () => number, xs: T[]) => xs[Math.floor(r() * xs.length)];
const between = (r: () => number, [lo, hi]: [number, number]) => lo + Math.floor(r() * (hi - lo + 1));

const CR_HUBS = ['place-sstat', 'place-north', 'place-bbsta', 'place-portr', 'place-rugg', 'place-forhl', 'place-mlmnl', 'place-qnctr', 'place-jfk'];

function make(
	net: Network,
	g: Graph,
	r: () => number,
	id: string,
	day: string,
	kind: CargoKind,
	from: string,
	to: string,
	rescue = false,
	avoid?: Set<string>
): Contract | null {
	const legs = plan(net, g, from, to, { avoidRoutes: avoid });
	if (!legs) return null;
	const best = estimateMinutes(legs, 4);
	const spec = CARGO[kind];
	const km = +kmBetween(net, from, to).toFixed(1);
	return {
		id,
		day,
		kind,
		goods: pick(r, spec.goods),
		crates: between(r, spec.crates),
		from,
		to,
		km,
		bestMin: best,
		windowMin: Math.round(best * (rescue ? 1.8 : spec.window) + 4),
		rate: spec.rate,
		rescue
	};
}

export function dailyBoard(net: Network, g: Graph, day: string): Contract[] {
	const r = rng(hash(`${day}|v${BOARD_VERSION}`));
	const city = Object.values(net.stations).filter((s) => s.routes.some((rt) => net.routes.find((x) => x.id === rt)?.mode !== 'commuter'));
	const crOnly = Object.values(net.stations).filter((s) => s.routes.every((rt) => net.routes.find((x) => x.id === rt)?.mode === 'commuter'));
	const kinds: CargoKind[] = ['parcels', 'parcels', 'perishables', 'heavy', 'bulk'];
	const out: Contract[] = [];
	let n = 0;
	for (const kind of kinds) {
		for (let tries = 0; tries < 40; tries++) {
			const a = pick(r, city),
				b = pick(r, city);
			if (a.id === b.id) continue;
			const km = kmBetween(net, a.id, b.id);
			const [lo, hi] = kind === 'bulk' ? [2, 6] : kind === 'perishables' ? [2.5, 8] : [3, 11];
			if (km < lo || km > hi) continue;
			const c = make(net, g, r, `${day}#${++n}`, day, kind, a.id, b.id);
			if (c && !out.some((x) => x.from === c.from || x.to === c.to)) {
				out.push(c);
				break;
			}
		}
	}
	// One Commuter Rail mainline contract from a downtown hub.
	const hubs = CR_HUBS.filter((h) => net.stations[h]?.routes.some((rt) => rt.startsWith('CR-')));
	for (let tries = 0; tries < 60 && hubs.length && crOnly.length; tries++) {
		const a = pick(r, hubs),
			b = pick(r, crOnly);
		const km = kmBetween(net, a, b.id);
		if (km < 12 || km > 45) continue;
		const c = make(net, g, r, `${day}#${++n}`, day, 'mainline', a, b.id);
		if (c) {
			out.push(c);
			break;
		}
	}
	return out;
}

/** A disruption creates a rescue job: high pay to move goods stuck near the trouble. */
export function rescueContracts(net: Network, g: Graph, day: string, alerts: AlertView[]): Contract[] {
	const out: Contract[] = [];
	for (const a of alerts) {
		if (!['SUSPENSION', 'SHUTTLE'].includes(a.effect) || a.lifecycle === 'UPCOMING') continue;
		const r = rng(hash(`rescue|${a.id}`));
		const near = a.stops.length ? a.stops : Object.values(net.stations).filter((s) => s.routes.some((x) => a.routes.includes(x))).map((s) => s.id);
		if (!near.length) continue;
		const from = pick(r, near);
		const city = Object.values(net.stations).filter((s) => !s.routes.some((x) => a.routes.includes(x)) && !s.routes.every((x) => x.startsWith('CR-')));
		for (let tries = 0; tries < 30; tries++) {
			const to = pick(r, city);
			const km = kmBetween(net, from, to.id);
			if (km < 2 || km > 8) continue;
			const c = make(net, g, r, `rescue:${a.id}`, day, 'perishables', from, to.id, true, new Set(a.routes));
			if (c) {
				out.push(c);
				break;
			}
		}
		if (out.length >= 2) break;
	}
	return out;
}
