// The daily contract board. Seeded by the Boston service date, so every player sees the same board:
// that is the hook for a shared leaderboard (same contracts, comparable results).
import type { Network } from '../network.svelte';
import { isCityRail, isRail, RAIL_MODES, type Mode } from '../netbuild.ts';
import { CARGO, CLOCK, RUSH, WINDOW, kmBetween, postedWindow, type AlertView, type BookingOffer, type Contract, type MailRoute, type VehicleView } from './engine.ts';
import { localAt } from './engine/clock.ts';
import { classRates, CONSIGNMENT } from './engine/tuning.ts';
import { bostonClock, cityPack, kindTier, tierIn, type CargoKind, type HoldsCharters } from './meta.ts';
import { DEFAULT_ZONE, localHour, zoneOfCity } from '../schedule.ts';
import { buildGraph, estimateMinutes, paidMinutes, plan, serviceNow, type Graph, type Leg } from './routing.ts';
import { isCommuterId } from '../netbuild.ts';
import { type Season, seasonsOn } from './seasons.ts';
import { type BranchRoom, DESK_LOADS } from './company.ts';

/** Bumped with the Street routes and Harbor charters: the board's stations changed shape. */
export const BOARD_VERSION = 3;

const modeMap = new WeakMap<Network, Map<string, Mode>>();
function modesOf(net: Network) {
	let m = modeMap.get(net);
	if (!m) modeMap.set(net, (m = new Map(net.routes.map((r) => [r.id, r.mode]))));
	return m;
}
/** On the subway or a streetcar line: where every company can reach from the start. */
export function onCityRail(net: Network, s: { routes: string[] }): boolean {
	const m = modesOf(net);
	return s.routes.some((rt) => isCityRail(m.get(rt) ?? 'subway'));
}
/** Served only by this mode: a ferry landing, or a bus terminal no train reaches. */
export function onlyBy(net: Network, s: { routes: string[] }, mode: Mode): boolean {
	const m = modesOf(net);
	return s.routes.length > 0 && s.routes.every((rt) => m.get(rt) === mode);
}

/** A city's service day, in its time zone (Boston's when none is given): trains after midnight still belong to yesterday until 4 am. */
export function serviceDay(now: number, zone: string = DEFAULT_ZONE): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
		new Date(now - 4 * 3600_000)
	);
}

/**
 * The day as a job's number carries it ("2026-12-24#3"): plain for Boston, with its name for any other city
 * ("nyc:2026-12-24#3"). A company with offices in two cities keeps one list of the jobs it has taken, and until 24 Dec
 * both boards numbered theirs alike: taking one city's third job took the other's off its board too.
 */
export const jobDay = (net: { city?: string }, day: string): string => (net.city && net.city !== 'boston' ? `${net.city}:${day}` : day);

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

/** The city's own places (presses, theatres, mainline hubs), from its pack. */
const placesOf = (net: Network, which: 'presses' | 'theatres' | 'hubs'): string[] => [
	...(cityPack(net.city).places?.[which] ?? []),
	...(which === 'hubs' ? (net.places?.hubs ?? []) : [])
];

interface Slot {
	kind: CargoKind;
	km: [number, number];
	from?: 'presses' | 'theatres' | 'hubs';
	to?: 'presses' | 'theatres' | 'hubs';
	hours?: [number, number];
}
/** The board's shape. Locked kinds still appear, so every player's board is identical. */
const SLOTS: Slot[] = [
	{ kind: 'parcels', km: [2, 8] },
	{ kind: 'parcels', km: [4, 11] },
	{ kind: 'newspapers', km: [3, 9], from: 'presses', hours: [6, 10] },
	{ kind: 'programmes', km: [2, 8], to: 'theatres', hours: [16, 20] },
	{ kind: 'fragile', km: [3, 9] },
	{ kind: 'heavy', km: [3, 11] },
	{ kind: 'bulk', km: [2, 6] },
	{ kind: 'perishables', km: [2.5, 8] },
	{ kind: 'vip', km: [2, 6] },
	{ kind: 'multidrop', km: [4, 10] }
];

function clientFor(net: Network, r: () => number, kind: CargoKind) {
	const fits = cityPack(net.city).clients.filter((c) => c.kinds.includes(kind));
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
	avoid?: Set<string>,
	/** Times the usual load (a freight desk's), so the deadline is posted for the crates it really has. */
	load = 1
): (Contract & { legs?: string[] }) | null {
	let legs = plan(net, g, from, to, { avoidRoutes: avoid });
	if (extra.via) {
		const a = plan(net, g, from, extra.via, { avoidRoutes: avoid });
		const b = plan(net, g, extra.via, to, { avoidRoutes: avoid });
		legs = a && b ? [...a, ...b] : null;
	}
	if (!legs) return null;
	// The best time assumes quick changes (3 min), so upgrades help without making every window easy.
	const best = estimateMinutes(legs, 3);
	const spec = CARGO[kind];
	const modes = kind === 'street' || kind === 'harbor' ? { legs: legs.map((l) => l.mode as string) } : {};
	const c = {
		...modes,
		id,
		day,
		kind,
		goods: pick(r, spec.goods),
		crates: Math.round(between(r, spec.crates) * load),
		from,
		to,
		km: kmBetween(net, from, to),
		bestMin: paidMinutes(legs, 3),
		windowMin: Math.round(best * (extra.rescue ? 1.8 : spec.window * WINDOW.mul) + WINDOW.add),
		rate: spec.rate,
		client: clientFor(net, r, kind),
		...extra
	};
	// Second balance: the deadline as posted, the same for every company (rescues keep theirs: they are priced
	// around the trouble already). The pay still goes by the best time.
	if (classRates() && !extra.rescue) Object.assign(c, deadline(net, legs, c));
	return c;
}

/**
 * Second balance: a job's deadline as posted (postedWindow), for cargo turning up at any moment while it can be
 * taken: a rush job's hour, a job's own hours, or the service day from 7 am to 9 pm for the rest of the board,
 * so a deadline covers the slow evening timetable as well as the midday one.
 */
function deadline(net: Network, legs: Leg[], c: Contract): { windowMin: number; refMin: number } {
	const zone = zoneOfCity(net.city);
	const [at, spread] = c.open
		? [c.open[0], RUSH.openMin]
		: c.hours
			? [localAt(c.day, c.hours[0], zone), (c.hours[1] - c.hours[0]) * 60]
			: [localAt(c.day, 7, zone), 14 * 60];
	const posted = postedWindow(legs, c, at, spread, zone);
	// A line the timetable has closed over the day (a planned shutdown) would post a deadline days away: keep the
	// first balance's instead, and leave the way round the closure to the company.
	return posted.windowMin > 3 * c.windowMin ? { windowMin: c.windowMin, refMin: c.bestMin } : posted;
}

/**
 * The day's board. `ferriesIdle` lists ferry routes with no sailing today (seasonal ones in winter):
 * harbor work is only posted where boats run. It only changes the harbor job, which has its own seed.
 */
export function dailyBoard(net: Network, g: Graph, day: string, o: { ferriesIdle?: string[] } = {}): Contract[] {
	const r = rng(hash(`${day}|v${BOARD_VERSION}`));
	const isCity = (s: { routes: string[] }) => onCityRail(net, s);
	const city = Object.values(net.stations).filter(isCity);
	const crOnly = Object.values(net.stations).filter((s) => !isCity(s));
	const out: Contract[] = [];
	let n = 0;
	const cityIds = (which?: 'presses' | 'theatres' | 'hubs') => (which ? placesOf(net, which).filter((x) => net.stations[x] && isCity(net.stations[x])) : []);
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
			const c = make(net, g, r, `${jobDay(net, day)}#${++n}`, day, slot.kind, a, b, { ...(slot.hours ? { hours: slot.hours } : {}), ...(via ? { via } : {}) });
			if (c && !out.some((x) => x.from === c.from && x.to === c.to)) {
				out.push(c);
				break;
			}
		}
	}
	// One Commuter Rail mainline contract from a downtown hub.
	const hubs = placesOf(net, 'hubs').filter((h) => net.stations[h]?.routes.some((rt) => isCommuterId(rt)));
	const hubList = hubs.length
		? hubs
		: Object.values(net.stations)
				.filter((s) => s.routes.some((rt) => isCommuterId(rt)) && isCity(s))
				.map((s) => s.id);
	for (let tries = 0; tries < 80 && hubList.length && crOnly.length; tries++) {
		const a = pick(r, hubList),
			b = pick(r, crOnly);
		const km = kmBetween(net, a, b.id);
		if (km < 12 || km > 45) continue;
		const c = make(net, g, r, `${jobDay(net, day)}#${++n}`, day, 'mainline', a, b.id);
		if (c) {
			out.push(c);
			break;
		}
	}
	const street = streetJob(net, day, city);
	if (street) out.push(street);
	const harbor = harborJob(net, day, city, o.ferriesIdle ?? net.routes.filter((x) => x.seasonal).map((x) => x.id));
	if (harbor) out.push(harbor);
	// Seasonal events: some kinds pay more while they run, and they post work of their own.
	const seasons = seasonsOn(net.city ?? 'boston', day);
	for (const c of out) {
		const m = seasons.reduce((a, x) => a * (x.pay?.[c.kind] ?? 1), 1);
		if (m !== 1) c.bonus = Math.round((c.bonus ?? 1) * m * 100) / 100;
	}
	for (const season of seasons) out.push(...seasonJobs(net, g, day, season, city));
	out.push(...consignments(net, g, day, city));
	out.push(...clockJobs(net, g, day, city));
	return out;
}

/**
 * The day's big consignments, from their own seed: orders two to three times a kind's largest, so several
 * trains carry them. Their windows allow for the trains after the first, so the cheap, unhurried way can
 * make them; a crate pays a little less, and the tariff grows with the load.
 */
function consignments(net: Network, g: Graph, day: string, city: Network['stations'][string][]): Contract[] {
	const r = rng(hash(`${day}|consignments`));
	const out: Contract[] = [];
	for (let k = 1; k <= CONSIGNMENT.perDay && city.length > 1; k++) {
		for (let tries = 0; tries < 40; tries++) {
			const a = pick(r, city).id,
				b = pick(r, city).id;
			const km = a === b ? 0 : kmBetween(net, a, b);
			if (km < 3 || km > 10) continue;
			const kind = pick(r, [...CONSIGNMENT.kinds]);
			const c = make(net, g, r, `${jobDay(net, day)}#big${k}`, day, kind, a, b, { consignment: true });
			if (!c || out.some((x) => x.from === a && x.to === b)) continue;
			const spec = CARGO[kind];
			c.crates = Math.min(CONSIGNMENT.cap, Math.round(spec.crates[1] * (CONSIGNMENT.size[0] + r() * (CONSIGNMENT.size[1] - CONSIGNMENT.size[0]))));
			const extraLoads = Math.ceil(c.crates / CONSIGNMENT.load) - 1;
			c.windowMin = Math.round(c.bestMin * spec.window * WINDOW.mul + WINDOW.add + extraLoads * CONSIGNMENT.perLoad);
			// Second balance: posted for the whole load, the reference company's trains after the first included.
			const legs = classRates() ? plan(net, g, a, b) : null;
			if (legs) Object.assign(c, deadline(net, legs, c));
			c.rate = Math.round(spec.rate * CONSIGNMENT.rate * 100) / 100;
			out.push(c);
			break;
		}
	}
	return out;
}

/**
 * The day's jobs against the clock, from their own seed. Nobody's regular client: late, they cost only money. Their
 * deadline as posted is only the city's guess: each company's own comes from its own way (forCompany).
 */
function clockJobs(net: Network, g: Graph, day: string, city: Network['stations'][string][]): Contract[] {
	const r = rng(hash(`${day}|clock`));
	const out: Contract[] = [];
	for (let k = 1; k <= CLOCK.perDay && city.length > 1; k++) {
		for (let tries = 0; tries < 60; tries++) {
			const a = pick(r, city).id,
				b = pick(r, city).id;
			const km = a === b ? 0 : kmBetween(net, a, b);
			if (km < CLOCK.km[0] || km > CLOCK.km[1]) continue;
			const c = make(net, g, r, `${jobDay(net, day)}#clock${k}`, day, pick(r, [...CLOCK.kinds]), a, b, { clock: true });
			if (!c || out.some((x) => x.from === a && x.to === b)) continue;
			delete c.client;
			out.push(c);
			break;
		}
	}
	return out;
}

/** A seasonal event's own jobs for the day, toward the places it's about, each from its own seed. */
function seasonJobs(net: Network, g: Graph, day: string, season: Season, city: Network['stations'][string][]): Contract[] {
	const spec = season.jobs;
	if (!spec || !city.length) return [];
	const r = rng(hash(`${day}|season|${season.id}`));
	const places = (spec.places?.[net.city ?? 'boston'] ?? []).filter((x) => net.stations[x] && onCityRail(net, net.stations[x]));
	const out: Contract[] = [];
	for (let k = 0; k < spec.count; k++) {
		for (let tries = 0; tries < 60; tries++) {
			const end = places.length ? pick(r, places) : pick(r, city).id;
			const other = pick(r, city).id;
			const [a, b] = spec.outbound ? [end, other] : [other, end];
			if (a === b) continue;
			const km = kmBetween(net, a, b);
			if (km < spec.km[0] || km > spec.km[1]) continue;
			const c = make(net, g, r, `${jobDay(net, day)}#s-${season.id}-${k + 1}`, day, spec.kind, a, b, {
				bonus: spec.bonus,
				event: { type: 'season', reason: season.name }
			});
			if (!c || out.some((x) => x.from === c.from && x.to === c.to)) continue;
			c.goods = pick(r, spec.goods);
			out.push(stripLegs(c));
			break;
		}
	}
	return out;
}

/** Street parcels: to or from a bus terminal no train reaches, by the frequent buses. */
function streetJob(net: Network, day: string, city: Network['stations'][string][]): Contract | null {
	const terminals = Object.values(net.stations).filter((s) => onlyBy(net, s, 'bus'));
	if (!terminals.length) return null;
	const r = rng(hash(`${day}|street|v${BOARD_VERSION}`));
	const g = buildGraph(net, { modes: [...RAIL_MODES, 'bus'] });
	const pool = [...terminals, ...city];
	for (let tries = 0; tries < 60; tries++) {
		const a = pick(r, terminals).id;
		const b = pick(r, pool).id;
		if (a === b) continue;
		const km = kmBetween(net, a, b);
		if (km < 2 || km > 7) continue;
		const out = r() < 0.5;
		const c = make(net, g, r, `${jobDay(net, day)}#street`, day, 'street', out ? a : b, out ? b : a);
		if (c && c.legs?.some((l) => l === 'bus')) return stripLegs(c);
	}
	return null;
}

/** Harbor freight: from a ferry landing no train reaches, on a boat that sails today. */
function harborJob(net: Network, day: string, city: Network['stations'][string][], idle: string[]): Contract | null {
	const off = new Set(idle);
	const sailing = net.routes.filter((x) => x.mode === 'ferry' && !off.has(x.id)).map((x) => x.id);
	const landings = Object.values(net.stations).filter((s) => onlyBy(net, s, 'ferry') && s.routes.some((rt) => sailing.includes(rt)));
	if (!landings.length) return null;
	const r = rng(hash(`${day}|harbor|${sailing.join(',')}|v${BOARD_VERSION}`));
	const g = buildGraph(net, { modes: [...RAIL_MODES, 'ferry'], offRoutes: off });
	const pool = [...landings, ...city];
	for (let tries = 0; tries < 60; tries++) {
		const a = pick(r, landings).id;
		const b = pick(r, pool).id;
		if (a === b) continue;
		const km = kmBetween(net, a, b);
		if (km < 3 || km > 25) continue;
		const out = r() < 0.6;
		const c = make(net, g, r, `${jobDay(net, day)}#harbor`, day, 'harbor', out ? a : b, out ? b : a, { hours: [6, 18] });
		if (c && c.legs?.some((l) => l === 'ferry')) return stripLegs(c);
	}
	return null;
}
const stripLegs = (c: Contract & { legs?: string[] }): Contract => {
	const { legs: _, ...rest } = c;
	return rest;
};

/** When a service day's rush slot `k` is posted (epoch ms): 6 am local (in the city's zone) plus k times 45 minutes, nudged a little. */
export function rushPostedAt(day: string, k: number, zone: string = DEFAULT_ZONE): number {
	// 11:00 UTC is 6 am in New York in winter and 7 am in summer: step back by whatever the local clock says.
	const t = Date.parse(`${day}T11:00:00Z`);
	const six = t - (bostonClock(t, zone).hour - RUSH.firstHour) * 3600_000;
	const nudge = Math.floor(rng(hash(`rushat|${day}|${k}`))() * 10) * 60_000;
	return six + k * RUSH.everyMin * 60_000 + nudge;
}

/** Rush slot `k` of a service day: a short parcel job across town, open for an hour from when it's posted. */
export function rushJob(net: Network, g: Graph, day: string, k: number): Contract | null {
	if (k < 0 || k >= RUSH.slots) return null;
	const r = rng(hash(`${day}|rush|${k}|v${BOARD_VERSION}`));
	const city = Object.values(net.stations).filter((s) => onCityRail(net, s));
	const at = rushPostedAt(day, k, zoneOfCity(net.city));
	for (let tries = 0; tries < 60; tries++) {
		const a = pick(r, city).id,
			b = pick(r, city).id;
		if (a === b) continue;
		const km = kmBetween(net, a, b);
		if (km < RUSH.km[0] || km > RUSH.km[1]) continue;
		const c = make(net, g, r, `${jobDay(net, day)}#rush${k}`, day, 'parcels', a, b, { bonus: RUSH.pay, open: [at, at + RUSH.openMin * 60_000] });
		if (!c) continue;
		const { legs: _, ...job } = c;
		// Full pay only for a quick run: little slack beyond the best time. (Second balance: posted, on the tight quantile.)
		return classRates() ? job : { ...job, windowMin: Math.round(job.bestMin * RUSH.window + 4) };
	}
	return null;
}

/** The rush jobs open at `now`: usually one or two. */
export function rushJobs(net: Network, g: Graph, day: string, now: number): Contract[] {
	const out: Contract[] = [];
	for (let k = 0; k < RUSH.slots; k++) {
		const at = rushPostedAt(day, k, zoneOfCity(net.city));
		if (at > now) break;
		if (now > at + RUSH.openMin * 60_000) continue;
		const c = rushJob(net, g, day, k);
		if (c) out.push(c);
	}
	return out;
}

/** The hours a trial job must be quick at. At any other it may wait beyond its window: until morning, or, where trains run all night, a while. */
const TRIAL_DAY = { from: 8, to: 20 };
const TRIAL_WAIT = { morning: 360, allNight: 30 };

/**
 * How many minutes too long a trial job takes at the worst moment of its day, by the day's own timetable (none: 0 or
 * less). A line shut for works sends the trip the long way round, or leaves it waiting for days. What a job that
 * passes still waits at night, disruptionAllowance gives it.
 */
function trialOverrun(net: Network, g: Graph, c: Contract, day: string): number {
	const legs = plan(net, g, c.from, c.to);
	if (!legs) return Infinity;
	const t = Date.parse(`${day}T17:00:00Z`);
	const midnight = t - localHour(t, zoneOfCity(net.city)) * 3600_000;
	const wait = cityPack(net.city).allNight ? TRIAL_WAIT.allNight : TRIAL_WAIT.morning;
	// A station shut for works keeps its place on the line, but the timetable has no train there.
	if (legs.some((l) => net.schedule?.r[l.routeId] && !serviceNow(l, t))) return Infinity;
	let worst = -Infinity;
	// Every half hour of the service day, 4 am to 4 am.
	for (let hour = 4; hour < 28; hour += 0.5) {
		const spare = c.windowMin + (hour >= TRIAL_DAY.from && hour <= TRIAL_DAY.to ? 0 : wait);
		worst = Math.max(worst, estimateMinutes(legs, 3, midnight + hour * 3600_000) - spare);
	}
	return worst;
}

/**
 * A short first job for a new company: a few stops on one line from a busy station, generously paid,
 * so the first delivery and the first upgrade both land in the first sitting. The engine knows it by its id (isTrial).
 */
export function starterContract(net: Network, g: Graph, day: string): Contract | null {
	const r = rng(hash(`starter|${day}`));
	const m = modesOf(net);
	const cityRoute = (x: string) => isCityRail(m.get(x) ?? 'subway');
	const hubs = Object.values(net.stations).filter((s) => s.routes.filter(cityRoute).length > 1);
	let best: { job: Contract; over: number } | null = null;
	for (let tries = 0; tries < 40 && hubs.length; tries++) {
		const a = pick(r, hubs);
		const pats = net.patterns.filter((p) => a.routes.includes(p.routeId) && cityRoute(p.routeId));
		const p = pick(r, pats);
		const i = p.stops.indexOf(a.id);
		const j = i + 3 + Math.floor(r() * 2);
		if (i < 0 || j >= p.stops.length) continue;
		const c = make(net, g, r, `${jobDay(net, day)}#starter`, day, 'parcels', a.id, p.stops[j], { goods: 'trial parcels', crates: 4, rate: 6 });
		if (c) {
			// The first job keeps its generous window under either balance.
			const { refMin: _, ...first } = c;
			const job: Contract = { ...first, windowMin: Math.round(c.bestMin * 1.5 + 6), client: 'beacon' };
			const over = trialOverrun(net, g, job, day);
			if (over <= 0) return job;
			if (!best || over < best.over) best = { job, over };
		}
	}
	// Works all over the city that day: the job they delay least.
	return best?.job ?? null;
}

/** A disruption creates rescue jobs: high pay to move goods stuck near the trouble. */
export function rescueContracts(net: Network, g: Graph, day: string, alerts: AlertView[], limit = 2): Contract[] {
	const out: Contract[] = [];
	for (const a of alerts) {
		if (!['SUSPENSION', 'SHUTTLE'].includes(a.effect) || a.lifecycle === 'UPCOMING') continue;
		const r = rng(hash(`rescue|${a.id}`));
		// Rescues are rail work: the trouble is on a train line, the goods go on by train.
		if (!a.routes.some((x) => isRail(modesOf(net).get(x) ?? 'bus'))) continue;
		const near = (a.stops.length ? a.stops : Object.values(net.stations).filter((s) => s.routes.some((x) => a.routes.includes(x))).map((s) => s.id)).filter(
			(x) => net.stations[x] && onCityRail(net, net.stations[x])
		);
		if (!near.length) continue;
		const from = pick(r, near);
		if (!net.stations[from]) continue;
		const city = Object.values(net.stations).filter((s) => !s.routes.some((x) => a.routes.includes(x)) && onCityRail(net, s));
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
	const city = Object.values(net.stations).filter((s) => onCityRail(net, s));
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

// ---------- branch offices ----------

const BRANCH_KINDS: CargoKind[] = ['parcels', 'fragile', 'heavy', 'bulk', 'perishables', 'vip'];

/**
 * Each branch posts two jobs a day (an agency three): a local consignment, and a canvassing run to the
 * nearest station on its lines that the company has never served, which helps toward line medals.
 */
export function branchContracts(
	net: Network,
	g: Graph,
	day: string,
	company: { branches: { station: string; room?: BranchRoom }[]; served: string[] } & HoldsCharters
): Contract[] {
	const out: Contract[] = [];
	const served = new Set(company.served);
	const city = cityPack(net.city);
	const kinds = BRANCH_KINDS.filter((k) => kindTier(city, k) >= 0 && kindTier(city, k) <= tierIn(company, city));
	for (const b of company.branches) {
		const home = net.stations[b.station];
		if (!home) continue;
		const r = rng(hash(`branch|${b.station}|${day}`));
		const near = Object.values(net.stations).filter((x) => {
			if (x.id === b.station || !onCityRail(net, x)) return false;
			const km = kmBetween(net, b.station, x.id);
			return km >= 2 && km <= 9;
		});
		const local = (r: () => number, nth: number) => {
			for (let tries = 0; tries < 30 && near.length; tries++) {
				const to = pick(r, near);
				const kind = pick(r, kinds);
				const outbound = r() < 0.5;
				const c = make(net, g, r, `branch:${b.station}:${day}:${nth}`, day, kind, outbound ? b.station : to.id, outbound ? to.id : b.station, { branch: b.station }, undefined, b.room === 'desk' ? DESK_LOADS : 1);
				if (!c) continue;
				out.push(c);
				return;
			}
		};
		local(r, 1);
		// The agency's own job, drawn apart so becoming one changes nothing already posted today.
		if (b.room) local(rng(hash(`agency|${b.station}|${day}`)), 2);
		// Canvassing: the closest unserved station on any line through the branch.
		const lineStations = Object.values(net.stations).filter(
			(x) =>
				x.id !== b.station &&
				!served.has(x.id) &&
				x.routes.some((rt) => home.routes.includes(rt) && !['bus', 'ferry'].includes(modesOf(net).get(rt) ?? '')) &&
				kmBetween(net, b.station, x.id) <= 30
		);
		lineStations.sort((x, y) => kmBetween(net, b.station, x.id) - kmBetween(net, b.station, y.id));
		for (const target of lineStations.slice(0, 4)) {
			const c = make(net, g, r, `branch:${b.station}:${day}:canvass:${target.id}`, day, 'parcels', b.station, target.id, {
				branch: b.station,
				goods: 'circulars and price lists',
				client: undefined
			});
			if (c) {
				out.push(c);
				break;
			}
		}
	}
	return out;
}

// ---------- live jobs ----------

const ROUTE_WORDS = (net: Network, id: string) => net.routes.find((r) => r.id === id)?.name ?? id;

/**
 * Jobs created by what is happening on the network right now. Each is keyed to the alert or the
 * moment that caused it, so every company sees the same job while it lasts.
 */
export function liveContracts(net: Network, g: Graph, day: string, alerts: AlertView[], vehicles: VehicleView[], now: number): Contract[] {
	const out: Contract[] = [];
	const nm = (id: string) => net.stations[id]?.name ?? id;
	const city = Object.values(net.stations).filter((s) => onCityRail(net, s));
	const current = alerts.filter((a) => a.lifecycle !== 'UPCOMING' && !a.trains);
	const within = (r: () => number, from: string, lo: number, hi: number, pool = city) => {
		for (let tries = 0; tries < 40; tries++) {
			const to = pick(r, pool);
			const km = kmBetween(net, from, to.id);
			if (to.id !== from && km >= lo && km <= hi) return to.id;
		}
		return null;
	};

	// A broken elevator: heavy goods there need a hoist to come down to the platform.
	const lifts = current.filter((a) => a.effect === 'ELEVATOR_CLOSURE' && a.stops.some((x) => net.stations[x] && onCityRail(net, net.stations[x])));
	lifts.sort((a, b) => hash(`${day}|${a.id}`) - hash(`${day}|${b.id}`));
	for (const a of lifts.slice(0, 2)) {
		const from = a.stops.find((x) => net.stations[x] && onCityRail(net, net.stations[x]))!;
		const r = rng(hash(`event|elevator|${a.id}|${day}`));
		const to = within(r, from, 2, 7);
		const c = to && make(net, g, r, `event:elevator:${a.id}:${day}`, day, 'heavy', from, to, {
			bonus: 1.6,
			needs: { upgrade: 'hoist', level: 1 },
			event: { type: 'elevator', reason: `Elevator out at ${nm(from)}: only a company with a hoist can move heavy goods from there` }
		});
		if (c) out.push(c);
	}

	// Shuttle buses: wagons can carry goods across the gap that trains can't.
	for (const a of current.filter((x) => x.effect === 'SHUTTLE').slice(0, 1)) {
		const stops = a.stops.filter((x) => net.stations[x]);
		if (stops.length < 2) continue;
		const r = rng(hash(`event|shuttle|${a.id}|${day}`));
		const c = make(net, g, r, `event:shuttle:${a.id}:${day}`, day, 'parcels', stops[0], stops[stops.length - 1], {
			bonus: 1.7,
			needs: { upgrade: 'wagons', level: 1 },
			event: { type: 'shuttle', reason: `Buses replace the ${ROUTE_WORDS(net, a.routes[0])} between ${nm(stops[0])} and ${nm(stops[stops.length - 1])}: wagons can bridge the gap` }
		});
		if (c) out.push(c);
	}

	// Packed trains: when a line is full, shippers pay extra for what space there is.
	const byRoute = new Map<string, number[]>();
	for (const v of vehicles) {
		const p = v.carriages.map((c) => c.pct).filter((x): x is number => x !== null);
		if (!p.length || !isCityRail(modesOf(net).get(v.routeId) ?? 'bus')) continue;
		(byRoute.get(v.routeId) ?? byRoute.set(v.routeId, []).get(v.routeId)!).push(p.reduce((x, y) => x + y, 0) / p.length);
	}
	const packed = [...byRoute.entries()].filter(([, ps]) => ps.filter((x) => x > 60).length >= 2).sort((a, b) => b[1].length - a[1].length);
	if (packed.length) {
		const route = packed[0][0];
		const block = Math.floor(bostonClock(now, zoneOfCity(net.city)).hour / 2);
		const r = rng(hash(`event|crowd|${route}|${day}|${block}`));
		const on = Object.values(net.stations).filter((x) => x.routes.includes(route));
		for (let tries = 0; tries < 30 && on.length > 1; tries++) {
			const a = pick(r, on),
				b = pick(r, on);
			const km = kmBetween(net, a.id, b.id);
			if (a.id === b.id || km < 2 || km > 9) continue;
			const c = make(net, g, r, `event:crowd:${route}:${day}:${block}`, day, 'parcels', a.id, b.id, {
				bonus: 1.4,
				event: { type: 'crowd', reason: `Packed trains on the ${ROUTE_WORDS(net, route)}: shippers are paying extra for what room there is` }
			});
			if (c) {
				out.push(c);
				break;
			}
		}
	}

	// Snow: the city wants salt and coal on the move.
	if (current.some((a) => /snow|winter storm|blizzard/i.test(`${a.short ?? ''} ${a.header ?? ''}`))) {
		const hubs = city.filter((s) => s.routes.length > 1);
		const r = rng(hash(`event|snow|${day}`));
		for (let n = 1; n <= 2 && hubs.length; n++) {
			const from = pick(r, hubs).id;
			const to = within(r, from, 2, 8);
			const c = to && make(net, g, r, `event:snow:${jobDay(net, day)}:${n}`, day, 'bulk', from, to, {
				bonus: 1.5,
				goods: n === 1 ? 'barrels of road salt' : 'sacks of coal',
				event: { type: 'snow', reason: 'Snow on the lines: the city wants salt and coal moved today' }
			});
			if (c) out.push(c);
		}
	}

	// Event trains to Foxboro: programmes for the crowd.
	if (vehicles.some((v) => v.routeId === 'CR-Foxboro')) {
		const pats = net.patterns.filter((p) => p.routeId === 'CR-Foxboro');
		const from = net.stations['place-sstat'] ? 'place-sstat' : pats[0]?.stops[0];
		const far = pats.flatMap((p) => p.stops).filter((x) => net.stations[x]);
		far.sort((a, b) => (from ? kmBetween(net, from, b) - kmBetween(net, from, a) : 0));
		if (from && far[0] && far[0] !== from) {
			const r = rng(hash(`event|match|${day}`));
			const c = make(net, g, r, `event:match:${day}`, day, 'programmes', from, far[0], {
				bonus: 2,
				goods: 'match-day programmes',
				event: { type: 'match', reason: 'Event trains are running to Foxboro today' }
			});
			if (c) out.push(c);
		}
	}

	// A late Commuter Rail train: a shipper needs space on the next one.
	for (const a of current.filter((x) => x.effect === 'DELAY' && x.routes.some((rt) => isCommuterId(rt))).slice(0, 1)) {
		const line = a.routes.find((rt) => isCommuterId(rt))!;
		const on = Object.values(net.stations).filter((x) => x.routes.includes(line));
		const hub = on.find((x) => placesOf(net, 'hubs').includes(x.id)) ?? on[0];
		if (!hub) continue;
		const r = rng(hash(`event|delay|${a.id}|${day}`));
		const to = within(r, hub.id, 12, 45, on);
		const c = to && make(net, g, r, `event:delay:${a.id}:${day}`, day, 'mainline', hub.id, to, {
			bonus: 1.3,
			event: { type: 'delay', reason: `${ROUTE_WORDS(net, line)} trains are running late: a shipper needs space on the next one` }
		});
		// "The next one" has to come: not at night's end, nor hours before a stop's next train.
		if (c && inTime(net, g, c, now)) out.push(c);
	}
	return out;
}

/** Whether a job taken now can still make its deadline, by the timetable. */
function inTime(net: Network, g: Graph, c: Contract, now: number): boolean {
	const legs = plan(net, g, c.from, c.to, { at: now });
	return !!legs && estimateMinutes(legs, 3, now) <= c.windowMin;
}

// ---------- long contracts ----------

/** What a client's long contract is for, by its trade. */
const PURPOSES: Record<string, string[]> = {
	quarry: ['for a new bank going up downtown', 'for the steps of a new library', 'for a church tower'],
	ironworks: ['to fit out a new hotel', 'for a row of new apartment houses', 'for the kitchens of a new hospital'],
	glassmakers: ['for the windows of a new department store', 'for a conservatory', 'for a new reading room'],
	grocers: ['to provision a ship sailing at the end of the week', 'to stock a new market hall', 'for a great banquet'],
	fishmongers: ['for a new oyster saloon', 'to supply a hotel’s grand dinner'],
	hatters: ['for the spring season’s orders', 'for a society wedding'],
	chemists: ['to stock a new hospital ward', 'for a new dispensary'],
	theatre: ['for a new production’s sets', 'to dress a touring company'],
	newspaper: ['for a special edition', 'for a Sunday supplement'],
	growers: ['for the harvest market', 'for a cannery’s season'],
	drapers: ['for a new shop’s opening', 'for a hotel’s linen'],
	'ship suppliers': ['to fit out a schooner', 'for a whaler’s stores'],
	dairy: ['for a new creamery', 'for the city’s milk depots'],
	'shipping agents': ['for an outgoing steamer', 'for a warehouse opening']
};
const BOOKABLE: CargoKind[] = ['heavy', 'bulk', 'fragile', 'perishables', 'parcels', 'mainline'];
/** Long contracts offered each week in a city. */
export const BOOKINGS_A_WEEK = 2;

/** This week's long contracts in the network's city: seeded by the week, so every company sees the same. */
export function bookingOffers(net: Network, g: Graph, week: string): BookingOffer[] {
	const cityId = net.city ?? 'boston';
	const pack = cityPack(cityId);
	const r = rng(hash(`${cityId}|${week}|bookings`));
	const city = Object.values(net.stations).filter((s) => onCityRail(net, s));
	const crOnly = Object.values(net.stations).filter((s) => !onCityRail(net, s) && s.routes.some((rt) => isCommuterId(rt)));
	const out: BookingOffer[] = [];
	for (let k = 1; k <= BOOKINGS_A_WEEK && city.length; k++) {
		for (let tries = 0; tries < 80; tries++) {
			const client = pick(r, pack.clients.filter((c) => c.kinds.some((x) => BOOKABLE.includes(x as CargoKind))));
			if (!client) break;
			const kind = pick(r, client.kinds.filter((x) => BOOKABLE.includes(x as CargoKind))) as CargoKind;
			const a = pick(r, city).id;
			const b = kind === 'mainline' && crOnly.length ? pick(r, crOnly).id : pick(r, city).id;
			if (a === b || out.some((o) => o.from === a || o.to === b)) continue;
			const km = kmBetween(net, a, b);
			if (kind === 'mainline' ? km < 12 || km > 45 : km < 3 || km > 10) continue;
			const c = make(net, g, r, `x`, week, kind, a, b);
			if (!c) continue;
			const loads = between(r, [5, 8]);
			const days = loads <= 6 ? 7 : 10;
			const spec = CARGO[kind];
			const each = (c.rate * c.crates * Math.max(10, c.bestMin)) / 9;
			out.push({
				// Named by what it is, not only its place in the week's list: a list made again on a new map can't
				// hand an old contract's name (and its loads' job numbers) to a different one.
				id: `${cityId}:${week}#book${k}.${(hash(`${client.id}|${kind}|${a}|${b}|${loads}`) >>> 0).toString(36).slice(0, 6)}`,
				city: cityId,
				week,
				client: client.id,
				kind,
				goods: pick(r, spec.goods),
				purpose: pick(r, PURPOSES[client.trade] ?? ['for a large order']),
				from: a,
				to: b,
				km,
				loads,
				crates: c.crates,
				bestMin: c.bestMin,
				windowMin: c.windowMin,
				...(c.refMin !== undefined ? { refMin: c.refMin } : {}),
				rate: c.rate,
				days,
				bonus: Math.round((each * loads * 0.6) / 5) * 5
			});
			break;
		}
	}
	return out;
}

export { bookingJobs, bookingLoad, bookingUsed, LOADS_AT_ONCE } from './engine/bookings.ts';
