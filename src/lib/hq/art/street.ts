// Who is out on the street beside the building on a wide screen, and when a streetcar comes: worked out here,
// drawn by Street.svelte. Passers-by are only the hour's (a rush, a quiet night). The rest is true: a streetcar
// stops when a real train is predicted at the stop, in its line's colour with its destination on the board; those
// waiting for it have come for that one; the company's wagon is out while there is work under way.
// Lengths are the rooms' own units (a person is 20 tall), from the street's left end; times are ms.
import type { CityPack } from '#lib/game/city/pack.ts';
import type { GameState } from '#lib/game/engine/types.ts';
import { buildingIn } from '#lib/game/engine/building.ts';
import { branchesIn } from '#lib/game/engine/pay.ts';
import type { Vehicle } from '#lib/feed.ts';
import { isRail, type Route } from '#lib/netbuild.ts';

/** Those who pass by day, in the order they come; at dusk, and through the night. */
export const DAY = ['gent', 'goose', 'pram', 'cellist', 'hoop', 'lady', 'ladder', 'gran', 'wheel', 'boy', 'postie'] as const;
export const NIGHT = ['lamps', 'gent', 'cellist', 'tomcat', 'lady'] as const;
export type Act = (typeof DAY)[number] | (typeof NIGHT)[number];
/** Units a second: a stroll, but for those with somewhere to be. */
const PACE: Partial<Record<Act, number>> = { hoop: 20, wheel: 30, gran: 8, cellist: 9, ladder: 9, tomcat: 14 };
export const pace = (a: Act) => PACE[a] ?? 11;
/** Those who take the streetcar: nobody with a ladder. */
const RIDERS: Act[] = ['lady', 'gran', 'boy', 'goose', 'cellist'];

/** How many are out, by the hour: most at the two rushes, hardly anybody in the small hours. */
export function crowd(hour: number): number {
	if (hour < 5) return 1;
	if ((hour >= 7 && hour < 10) || (hour >= 16 && hour < 19)) return 5;
	return hour < 7 || hour >= 22 ? 2 : hour >= 19 ? 3 : 4;
}

/** The station whose trains stop outside: headquarters' own, else the first branch's, else the middle of the city. */
export function stopFor(s: GameState, city: CityPack): string | null {
	const b = buildingIn(s, city.id);
	return (b.stage === 3 && b.station) || branchesIn(s, city.id)[0]?.station || city.places?.presses?.[0] || null;
}

/** A train on its way to the stop. */
export interface Due {
	id: string;
	at: number;
	route: string;
	color: string;
	/** The line's letter or number, so the colour never says it alone. */
	line: string;
	sign: string;
	/** Which way it runs along the street. */
	dir: 1 | -1;
	/** How full, 0 to 3, where the agency says; 1 where it doesn't. */
	load: number;
}
const LOAD: Record<string, number> = { EMPTY: 0, MANY_SEATS_AVAILABLE: 1, FEW_SEATS_AVAILABLE: 2, STANDING_ROOM_ONLY: 3, CRUSHED_STANDING_ROOM_ONLY: 3, FULL: 3 };

/** The trains predicted at a station, the soonest first. */
export function dueAt(vehicles: Vehicle[], station: string, routes: Pick<Route, 'id' | 'mode' | 'color' | 'short'>[]): Due[] {
	const by = new Map(routes.filter((r) => isRail(r.mode)).map((r) => [r.id, r]));
	const out: Due[] = [];
	for (const v of vehicles) {
		const r = by.get(v.routeId);
		const at = r && v.arrivals?.find(([st]) => st === station)?.[1];
		if (r && at) out.push({ id: v.id, at, route: r.id, color: r.color, line: r.short, sign: v.headsign, dir: v.direction ? -1 : 1, load: LOAD[v.occupancy ?? ''] ?? 1 });
	}
	return out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** A streetcar's run past: this long rolling in, at the stop, and rolling out. */
export const IN = 9_000;
export const STAND = 7_000;
export const OUT = 9_000;
/** One at a time: a train due before the last is clear of the street isn't shown. */
const CLEAR = STAND + OUT + IN + 1_000;
/** How long before it people come to wait. */
const EARLY = 70_000;
/** Beyond either end of the street, where people come from and go to; and for a streetcar. */
const EDGE = 26;
const FAR = 50;

/** Where a streetcar is, `t` ms after it reaches the stop (before: negative): slowing in, standing, gathering way. */
export function carAt(t: number, stop: number, width: number, dir: 1 | -1): number {
	const from = dir > 0 ? -FAR : width + FAR;
	const to = dir > 0 ? width + FAR : -FAR;
	if (t <= 0) {
		const k = Math.min(1, -t / IN);
		return stop + (from - stop) * k * k;
	}
	const k = Math.min(1, Math.max(0, (t - STAND) / OUT));
	return stop + (to - stop) * k * k;
}

export interface Passer {
	key: number;
	act: Act;
	x: number;
	dir: 1 | -1;
	/** Where they mean to stand, for those come to wait. */
	goal?: number;
	still: boolean;
}

export interface Outside {
	now: number;
	night: boolean;
	crowd: number;
	due: Due[];
	/** The company's wagon has somewhere to go. */
	wagon: boolean;
}

/** The street, moved on a little at a time. */
export class Street {
	people: Passer[] = [];
	car: Due | null = null;
	/** The company's wagon: out along the street, and home again. */
	wagon: { x: number; dir: 1 | -1 } | null = null;
	/** Where the streetcar stops. */
	stop: number;
	/** Counts who is on the street, so what draws them knows when that changes. */
	turn = 0;
	private next = 0;
	private last = -Infinity;
	private boarded = false;
	private since = 0;
	private rest = 6_000;
	private home = false;

	constructor(
		public width: number,
		o: Pick<Outside, 'night' | 'crowd'>
	) {
		this.stop = Math.min(110, width * 0.42);
		// Already about their business when the page opens, spread along the street.
		for (let i = 0; i < o.crowd; i++) this.enter(o.night, (width * (i + 0.5)) / o.crowd);
	}

	private enter(night: boolean, x?: number, act?: Act, goal?: number) {
		const deck: readonly Act[] = night ? NIGHT : DAY;
		const n = this.next++;
		// The next in the order who isn't on the street already.
		const out = new Set(this.people.map((p) => p.act));
		const who = act ?? deck.map((_, i) => deck[(n + i) % deck.length]).find((a) => !out.has(a)) ?? deck[n % deck.length];
		// The company's own building stands at the left end: more come from the right than from behind it.
		const dir: 1 | -1 = goal !== undefined ? (goal < (x ?? this.width + EDGE) ? -1 : 1) : n % 3 === 1 ? 1 : -1;
		this.people.push({ key: n, act: who, x: x ?? (dir > 0 ? -EDGE : this.width + EDGE), dir, goal, still: false });
		this.since = 0;
		this.turn++;
	}

	tick(dt: number, o: Outside) {
		this.since += dt;
		this.trains(o);
		for (const p of this.people) {
			if (p.still) continue;
			p.x += (p.dir * pace(p.act) * dt) / 1000;
			if (p.goal !== undefined && (p.goal - p.x) * p.dir <= 0) {
				p.x = p.goal;
				p.still = true;
				this.turn++;
			}
		}
		const here = this.people.filter((p) => p.still || (p.x > -EDGE - 1 && p.x < this.width + EDGE + 1));
		if (here.length !== this.people.length) {
			this.people = here;
			this.turn++;
		}
		if (this.since > 4_000 && this.people.filter((p) => p.goal === undefined).length < o.crowd) this.enter(o.night);
		this.wagons(dt, o.wagon);
	}

	private trains(o: Outside) {
		let car = this.car;
		if (!this.rolling) {
			// Not in sight yet: the next one due, by the latest prediction. One due this moment still has the street to come along.
			const c = o.due.find((d) => d.at >= this.last + CLEAR && d.at > o.now - 2_000);
			car = c ? { ...c, at: Math.max(c.at, o.now + IN) } : null;
			if (car?.id !== this.car?.id || car?.at !== this.car?.at) this.turn++;
			this.car = car;
			this.boarded = false;
			this.rolling = !!car && o.now >= car.at - IN;
			if (this.rolling) this.turn++;
		}
		if (!car) return;
		const t = o.now - car.at;
		const waiting = this.people.filter((p) => p.goal !== undefined);
		if (t > -EARLY && t < -IN && waiting.length < Math.min(3, o.crowd) && this.since > 5_000) {
			const who = RIDERS.filter((a) => !this.people.some((p) => p.act === a));
			const spot = [0, 13, -13].map((x) => this.stop + x).find((x) => !waiting.some((p) => p.goal === x));
			if (who.length && spot !== undefined) this.enter(o.night, undefined, who[this.next % who.length], spot);
		}
		// While it stands in front of them, those waiting get in and somebody else gets out.
		if (t > STAND / 2 && !this.boarded) {
			this.boarded = true;
			this.people = this.people.filter((p) => !(p.goal !== undefined && p.still));
			if (car.load > 0 && t < STAND) this.enter(o.night, this.stop + 6);
			this.turn++;
		}
		if (t > STAND + OUT) {
			this.last = car.at;
			this.car = null;
			this.rolling = false;
			this.turn++;
		}
	}
	/** The streetcar is in sight: its time is settled. */
	private rolling = false;
	get coming(): boolean {
		return this.rolling;
	}

	private wagons(dt: number, busy: boolean) {
		if (this.wagon) {
			this.wagon.x += (this.wagon.dir * 17 * dt) / 1000;
			if (this.wagon.x < -EDGE || this.wagon.x > this.width + EDGE) {
				this.home = this.wagon.dir < 0;
				this.wagon = null;
				this.rest = this.home ? 14_000 : 22_000;
				this.turn++;
			}
			return;
		}
		this.rest -= dt;
		// Out for work under way; one already out comes home whatever.
		if (this.rest > 0 || (!busy && (this.home || !this.out))) return;
		const back = this.out && !this.home;
		this.wagon = back ? { x: this.width + EDGE, dir: -1 } : { x: -EDGE, dir: 1 };
		this.out = true;
		this.home = false;
		this.turn++;
	}
	private out = false;
}
