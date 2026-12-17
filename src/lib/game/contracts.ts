// The daily contract board. Seeded by the Boston service date, so every player sees the same board:
// that is the hook for a shared leaderboard (same contracts, comparable results).
import type { Network } from '../network.svelte';
import { CARGO, kmBetween, type AlertView, type Contract, type MailRoute } from './engine.ts';
import { CLIENTS, type CargoKind } from './meta.ts';
import { estimateMinutes, plan, type Graph } from './routing.ts';

export const BOARD_VERSION = 2;

/** Boston service day: trains after midnight still belong to yesterday until 3 am. */
export function serviceDay(now: number): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
		new Date(now - 3 * 3600_000)
	);
}

export function hash(str: string): number {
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
const THEATRES = ['place-boyls', 'place-chncl', 'place-tumnl', 'place-pktrm', 'place-dwnxg', 'place-symcl'];
const PRESSES = ['place-dwnxg', 'place-state', 'place-sstat', 'place-north', 'place-gover'];

interface Slot {
	kind: CargoKind;
	km: [number, number];
	from?: string[];
	to?: string[];
	hours?: [number, number];
}
/** The board's shape. Locked kinds still appear, so every player's board is identical. */
const SLOTS: Slot[] = [
	{ kind: 'parcels', km: [2, 8] },
	{ kind: 'parcels', km: [4, 11] },
	{ kind: 'newspapers', km: [3, 9], from: PRESSES, hours: [5, 10] },
	{ kind: 'programmes', km: [2, 8], to: THEATRES, hours: [16, 20] },
	{ kind: 'fragile', km: [3, 9] },
	{ kind: 'heavy', km: [3, 11] },
	{ kind: 'bulk', km: [2, 6] },
	{ kind: 'perishables', km: [2.5, 8] },
	{ kind: 'vip', km: [2, 6] },
	{ kind: 'multidrop', km: [4, 10] }
];

function clientFor(r: () => number, kind: CargoKind) {
	const fits = CLIENTS.filter((c) => c.kinds.includes(kind));
	return fits.length ? pick(r, fits).id : undefined;
}

function make(
	net: Network,
	g: Graph,
	r: () => number,
	id: string,
	day: string,
	kind: CargoKind,
	from: string,
	to: string,
	extra: Partial<Contract> = {},
	avoid?: Set<string>
): Contract | null {
	let legs = plan(net, g, from, to, { avoidRoutes: avoid });
	if (extra.via) {
		const a = plan(net, g, from, extra.via, { avoidRoutes: avoid });
		const b = plan(net, g, extra.via, to, { avoidRoutes: avoid });
		legs = a && b ? [...a, ...b] : null;
	}
	if (!legs) return null;
	const best = estimateMinutes(legs, 4);
	const spec = CARGO[kind];
	return {
		id,
		day,
		kind,
		goods: pick(r, spec.goods),
		crates: between(r, spec.crates),
		from,
		to,
		km: kmBetween(net, from, to),
		bestMin: best,
		windowMin: Math.round(best * (extra.rescue ? 1.8 : spec.window) + 4),
		rate: spec.rate,
		client: clientFor(r, kind),
		...extra
	};
}

export function dailyBoard(net: Network, g: Graph, day: string): Contract[] {
	const r = rng(hash(`${day}|v${BOARD_VERSION}`));
	const isCity = (s: { routes: string[] }) => s.routes.some((rt) => net.routes.find((x) => x.id === rt)?.mode !== 'commuter');
	const city = Object.values(net.stations).filter(isCity);
	const crOnly = Object.values(net.stations).filter((s) => !isCity(s));
	const out: Contract[] = [];
	let n = 0;
	const cityIds = (ids?: string[]) => (ids ? ids.filter((x) => net.stations[x] && isCity(net.stations[x])) : []);
	for (const slot of SLOTS) {
		const froms = cityIds(slot.from);
		const tos = cityIds(slot.to);
		for (let tries = 0; tries < 60; tries++) {
			const a = froms.length ? froms[Math.floor(r() * froms.length)] : pick(r, city).id;
			const b = tos.length ? tos[Math.floor(r() * tos.length)] : pick(r, city).id;
			if (a === b) continue;
			const km = kmBetween(net, a, b);
			if (km < slot.km[0] || km > slot.km[1]) continue;
			let via: string | undefined;
			if (slot.kind === 'multidrop') {
				// A first drop roughly on the way: closer to both ends than they are to each other.
				const mids = city.filter(
					(s) => s.id !== a && s.id !== b && kmBetween(net, a, s.id) < km && kmBetween(net, s.id, b) < km && kmBetween(net, a, s.id) > 1
				);
				if (!mids.length) continue;
				via = pick(r, mids).id;
			}
			const c = make(net, g, r, `${day}#${++n}`, day, slot.kind, a, b, { ...(slot.hours ? { hours: slot.hours } : {}), ...(via ? { via } : {}) });
			if (c && !out.some((x) => x.from === c.from && x.to === c.to)) {
				out.push(c);
				break;
			}
		}
	}
	// One Commuter Rail mainline contract from a downtown hub.
	const hubs = CR_HUBS.filter((h) => net.stations[h]?.routes.some((rt) => rt.startsWith('CR-')));
	const hubList = hubs.length
		? hubs
		: Object.values(net.stations)
				.filter((s) => s.routes.some((rt) => rt.startsWith('CR-')) && isCity(s))
				.map((s) => s.id);
	for (let tries = 0; tries < 80 && hubList.length && crOnly.length; tries++) {
		const a = pick(r, hubList),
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

/**
 * A short first job for a new company: a few stops on one line from a busy station, generously paid,
 * so the first delivery and the first upgrade both land in the first sitting.
 */
export function starterContract(net: Network, g: Graph, day: string): Contract | null {
	const r = rng(hash(`starter|${day}`));
	const hubs = Object.values(net.stations).filter((s) => s.routes.filter((x) => !x.startsWith('CR-')).length > 1);
	for (let tries = 0; tries < 40 && hubs.length; tries++) {
		const a = pick(r, hubs);
		const pats = net.patterns.filter((p) => a.routes.includes(p.routeId) && !p.routeId.startsWith('CR-'));
		const p = pick(r, pats);
		const i = p.stops.indexOf(a.id);
		const j = i + 3 + Math.floor(r() * 2);
		if (i < 0 || j >= p.stops.length) continue;
		const c = make(net, g, r, `${day}#starter`, day, 'parcels', a.id, p.stops[j], { goods: 'a first consignment of parcels', crates: 4, rate: 6 });
		if (c) return { ...c, windowMin: Math.round(c.bestMin * 1.5 + 6), client: 'beacon' };
	}
	return null;
}

/** A disruption creates rescue jobs: high pay to move goods stuck near the trouble. */
export function rescueContracts(net: Network, g: Graph, day: string, alerts: AlertView[], limit = 2): Contract[] {
	const out: Contract[] = [];
	for (const a of alerts) {
		if (!['SUSPENSION', 'SHUTTLE'].includes(a.effect) || a.lifecycle === 'UPCOMING') continue;
		const r = rng(hash(`rescue|${a.id}`));
		const near = a.stops.length ? a.stops : Object.values(net.stations).filter((s) => s.routes.some((x) => a.routes.includes(x))).map((s) => s.id);
		if (!near.length) continue;
		const from = pick(r, near);
		if (!net.stations[from]) continue;
		const city = Object.values(net.stations).filter((s) => !s.routes.some((x) => a.routes.includes(x)) && !s.routes.every((x) => x.startsWith('CR-')));
		for (let tries = 0; tries < 30; tries++) {
			const to = pick(r, city);
			const km = kmBetween(net, from, to.id);
			if (km < 2 || km > 8) continue;
			const c = make(net, g, r, `rescue:${a.id}`, day, 'perishables', from, to.id, { rescue: true }, new Set(a.routes));
			if (c) {
				out.push(c);
				break;
			}
		}
		if (out.length >= limit) break;
	}
	return out;
}

/** Three standing mail routes offered each week, the same for everyone. */
export function mailOffers(net: Network, g: Graph, week: string): MailRoute[] {
	const r = rng(hash(`mail|${week}`));
	const city = Object.values(net.stations).filter((s) => s.routes.some((rt) => !rt.startsWith('CR-')));
	const hubs = city.filter((s) => s.routes.length > 1);
	const out: MailRoute[] = [];
	for (let tries = 0; tries < 80 && out.length < 3; tries++) {
		const a = pick(r, hubs.length ? hubs : city),
			b = pick(r, city);
		if (a.id === b.id) continue;
		const km = kmBetween(net, a.id, b.id);
		if (km < 3 || km > 10 || !plan(net, g, a.id, b.id)) continue;
		if (out.some((o) => o.from === a.id && o.to === b.id)) continue;
		out.push({
			id: `${week}-${out.length + 1}`,
			from: a.id,
			to: b.id,
			crates: between(r, [4, 8]),
			everyMin: [240, 300, 360][out.length],
			rate: CARGO.mail.rate,
			nextAt: 0,
			runs: 0
		});
	}
	return out;
}
