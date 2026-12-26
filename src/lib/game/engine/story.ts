// The trip's story: what happened to a shipment on its way, beat by beat, each at its station and minute.
// Recorded by the engine as cargo moves (movement.ts, track.ts, messenger.ts), so the phone, the server and the
// simulator write the same story from the same inputs. Kept on the shipment, so it lasts as long as the save keeps
// the shipment. Compact by design: short codes, station ids and minutes since the job was taken.
import type { Network } from '../../network.svelte';
import { clockWords } from './clock.ts';
import { byClock, routeName, trainOn } from './text.ts';
import { WALK, type Leg } from '../routing.ts';
import { EARLY } from './tuning.ts';
import type { Shipment } from './types.ts';

/**
 * What a beat is. Each beat is `[minute, code, station, ...details]`; the details by code:
 * - `b` boarded a train: route id, train label, crates aboard, how full it was (percent, when its cars said).
 * - `c` went by road: the station it went to, how (`c` porter's cart, `s` replacement buses, `w` wagon), crates.
 * - `x` off a train to change (a trailing 1: the dispatcher's estimate, made while no one watched). For the first
 *   part of a load only: a part split off rides the same way, and its boarding says where it changed.
 * - `s` split at boarding: crates that didn't fit and waited for later trains (once a station).
 * - `l` left behind by a train that came: why (`f` no room, `e` economy passed up a packed train, `r` the crowd
 *   rule), the last such train's label, how many trains.
 * - `m` a missed connection: a train of its next line pulled out while the porters still had it: its label, and
 *   minutes the porters still needed.
 * - `h` held by an alert: route id, the alert's words. `p` held because trains ran past without calling: route
 *   id. `e` heavy freight held at a broken elevator.
 * - `r` rerouted: 1 when the dispatcher did it by rule, the extra tariff.
 * - `o` put off short: why (`t` its train turned back, `r` ran through its stop, `g` left service), the stop it
 *   was riding to.
 * - `n` stopped for the night.
 * - `f` a fragile crate cracked at a change. `v` the first drop made, on a two-drop job.
 * - `a` part of a split load arrived: its crates (a trailing 1: estimated).
 * - `d` delivered: `e` early, `o` on time, `l` late (a trailing 1: estimated). `u` handed back unpaid.
 */
export type StoryCode = 'b' | 'c' | 'x' | 's' | 'l' | 'm' | 'h' | 'p' | 'e' | 'r' | 'o' | 'n' | 'f' | 'v' | 'a' | 'd' | 'u';
export type Beat = [minute: number, code: StoryCode, station: string, ...details: (string | number)[]];

/** Beats kept per shipment, the delivery always among them: a trip with more trouble than this tells its first part. */
export const STORY_CAP = 20;

/** Minutes since the shipment was taken, whole. */
const minuteOf = (sh: Pick<Shipment, 'acceptedAt'>, t: number) => Math.max(0, Math.round((t - sh.acceptedAt) / 60_000));

/** Add a beat to the story, at time `t` (ms). Room is always kept for the delivery. */
export function beat(sh: Shipment, t: number, code: StoryCode, at: string, ...details: (string | number)[]) {
	const story = (sh.story ??= []);
	const end = code === 'd' || code === 'u';
	if (!end && story.length >= STORY_CAP - 1) return;
	story.push([minuteOf(sh, t), code, at, ...details]);
}

/** The last beat at this station with this code, if nothing else has happened there since. */
function lastHere(sh: Shipment, at: string): Beat | undefined {
	for (let i = (sh.story?.length ?? 0) - 1; i >= 0; i--) {
		const b = sh.story![i];
		if (b[2] === at) return b;
	}
	return undefined;
}

/** Beats at this station since the cargo last got there (off a train, put off short), newest first. */
function sinceArrival(sh: Shipment, at: string): Beat[] {
	const out: Beat[] = [];
	for (let i = (sh.story?.length ?? 0) - 1; i >= 0; i--) {
		const b = sh.story![i];
		if (b[2] !== at) continue;
		if (b[1] === 'x' || b[1] === 'o') break;
		out.push(b);
	}
	return out;
}

/** A load split at boarding: once a station, saying how many crates the first train couldn't take. */
export function splitBeat(sh: Shipment, t: number, at: string, rest: number) {
	if (sinceArrival(sh, at).some((b) => b[1] === 's')) return;
	beat(sh, t, 's', at, rest);
}

/** Held (`h`, `p`, `e`): once for each hold, not again while it lasts. */
export function heldBeat(sh: Shipment, t: number, code: 'h' | 'p' | 'e', at: string, ...details: (string | number)[]) {
	const last = lastHere(sh, at);
	if (last && last[1] === code && last[3] === details[0]) return;
	beat(sh, t, code, at, ...details);
}

/** Left behind by a train: one beat for a wait on a platform, counting the trains; the same train seen again adds nothing. */
export function leftBehind(sh: Shipment, t: number, at: string, why: 'f' | 'e' | 'r', label: string) {
	const last = lastHere(sh, at);
	// The train that took the first part of a split load, full now: no news.
	if (last && last[1] === 'b' && last[4] === label) return;
	if (last && last[1] === 'l') {
		if (last[4] === label) return;
		last[3] = why;
		last[4] = label;
		last[5] = Number(last[5] ?? 1) + 1;
		return;
	}
	beat(sh, t, 'l', at, why, label, 1);
}

/** A train of its next line pulled out while the porters still had it: once a visit to a station. */
export function missedBeat(sh: Shipment, t: number, at: string, label: string, needed: number) {
	const last = lastHere(sh, at);
	if (last && (last[1] === 'm' || last[1] === 'l')) return;
	beat(sh, t, 'm', at, label, Math.max(1, Math.ceil(needed)));
}

/**
 * When the cargo got to this station, as near as the story says (to the minute, a minute's slack): the last beat
 * there that brought it (off a train, by road, put off short), or when it was taken.
 */
export function arrivedAt(sh: Shipment, at: string): number {
	for (let i = (sh.story?.length ?? 0) - 1; i >= 0; i--) {
		const b = sh.story![i];
		if (b[2] === at && (b[1] === 'x' || b[1] === 'o')) return sh.acceptedAt + (b[0] - 1) * 60_000;
	}
	return sh.acceptedAt;
}

/** How the delivery went: early (inside the early share of the window), on time or late. */
export const gradeOf = (minutes: number, window: number): 'e' | 'o' | 'l' => (minutes <= window * EARLY.within ? 'e' : minutes <= window ? 'o' : 'l');

// ---------- reading it back ----------

export type StoryTone = 'info' | 'good' | 'warn' | 'bad';

export interface StoryLine {
	/** When, in ms. */
	t: number;
	minute: number;
	/** `k` for the start (taken in, or picked up for a hand delivery), which isn't stored: the shipment says it. */
	code: StoryCode | 'k';
	station: string;
	/** One plain sentence. */
	text: string;
	/** A short label for the route, read beside the station: "Boarded, 40% full", "Held 8 min: Orange Line alert", "Delivered on time, 31 of 45 min". */
	short: string;
	/** Delivered early. */
	early?: true;
	tone: StoryTone;
	estimated?: boolean;
	/** Held, left behind or stopped: for how long, until the next beat (minutes). */
	lasted?: number;
}

const TONE: Record<StoryCode | 'k', StoryTone> = {
	k: 'info',
	b: 'info',
	c: 'info',
	x: 'info',
	s: 'warn',
	l: 'warn',
	m: 'warn',
	h: 'bad',
	p: 'bad',
	e: 'bad',
	r: 'info',
	o: 'bad',
	n: 'warn',
	f: 'warn',
	v: 'info',
	a: 'good',
	d: 'good',
	u: 'bad'
};

const crowdWords = (pct: number) => (pct > 60 ? `packed, ${pct}% full` : pct > 35 ? `busy, ${pct}% full` : `${pct}% full`);
const crates = (n: number) => `${n} ${n === 1 ? 'crate' : 'crates'}`;
const mins = (n: number) => `${n} min`;

/**
 * The story in words, in time order, starting with the job taken in (or picked up). Station and line names come
 * from the network of the shipment's city; ids it doesn't know are shown as they are. Empty for a shipment from
 * before stories were kept.
 */
export function storyLines(net: Network, sh: Shipment): StoryLine[] {
	if (!sh.story?.length) return [];
	const nm = (id: unknown) => (typeof id === 'string' ? (net.stations[id]?.name ?? id) : '');
	const line = (id: unknown) => (typeof id === 'string' ? routeName(net, id) : 'the line');
	const all = sh.contract.crates;
	const beats = sh.story.map((b, i) => ({ b, i })).sort((x, y) => x.b[0] - y.b[0] || x.i - y.i);
	const out: StoryLine[] = [
		{
			t: sh.acceptedAt,
			minute: 0,
			code: 'k',
			station: sh.contract.from,
			text: sh.carry ? 'Picked up' : 'Taken in',
			short: sh.carry ? 'Picked up' : 'Taken in',
			tone: 'info'
		}
	];
	beats.forEach(({ b }, k) => {
		const [minute, code, at, ...d] = b;
		let text: string;
		let short: string;
		let estimated = false;
		switch (code) {
			case 'b': {
				const [route, label, n, pct] = d as [string, string, number, number | undefined];
				const who = trainOn(line(route), label);
				text = `${n && n < all ? `${crates(n)} boarded` : 'Boarded'} ${who}${typeof pct === 'number' ? ` (${crowdWords(pct)})` : ''}`;
				short = `${n && n < all ? `${crates(n)} boarded` : 'Boarded'}${typeof pct === 'number' ? `, ${pct}% full` : ''}`;
				break;
			}
			case 'c': {
				const [to, how, n] = d as [string, string, number];
				const part = n && n < all ? crates(n) : '';
				text =
					how === 's'
						? `${part ? `${part} rode` : 'Rode'} the replacement buses toward ${nm(to)}`
						: how === 'w'
							? `A wagon took ${part || 'it'} past the shuttle gap toward ${nm(to)}`
							: `Porters wheeled ${part || 'it'} to ${nm(to)}`;
				short = how === 's' ? 'By replacement bus' : how === 'w' ? 'By wagon' : 'By porter’s cart';
				break;
			}
			case 'x': {
				estimated = d[0] === 1;
				text = `Off the train to change`;
				// The line it changed to: the next boarding's.
				const next = beats.slice(k + 1).find((x) => x.b[1] === 'b')?.b[3];
				short = typeof next === 'string' ? `Changed to ${line(next)}` : 'Off to change';
				break;
			}
			case 's':
				text = `Split: ${crates(Number(d[0]))} didn’t fit and waited for later trains`;
				short = `Split: ${crates(Number(d[0]))} waited`;
				break;
			case 'l': {
				const [why, label, n] = d as [string, string, number];
				const trains = n > 1 ? `${n} trains` : byClock(label) ? `the ${label}` : `a train (${label})`;
				text = why === 'e' ? `Left behind: economy passed up ${trains} as too packed` : why === 'r' ? `Left behind: your crowd rule skipped ${trains}` : `Left behind: no room on ${trains}`;
				short = `Left behind: ${why === 'e' ? (n > 1 ? `${n} trains too packed` : 'train too packed') : why === 'r' ? `crowd rule${n > 1 ? `, ${n} trains` : ''}` : n > 1 ? `${n} trains full` : 'train full'}`;
				break;
			}
			case 'm':
				text = `Just missed ${byClock(String(d[0])) ? `the ${d[0]}` : d[0] ? `train ${d[0]}` : 'a train'}: the porters needed ${mins(Number(d[1]))} more`;
				short = `Missed a train by ${mins(Number(d[1]))}`;
				break;
			case 'h':
				text = `Held: ${line(d[0])}, ${String(d[1] ?? 'an alert')}`;
				short = `Held: ${line(d[0])} alert`;
				break;
			case 'p':
				// The far end of the ride, where they don't call; else the station the cargo is at.
				text = d[1] ? `Held: ${line(d[0])} trains aren’t stopping at ${d[1]}` : `Held: ${line(d[0])} trains ran past without stopping`;
				short = d[1] ? `Held: no stop at ${d[1]}` : 'Held: trains ran past';
				break;
			case 'e':
				text = `Held: the elevator was out, so heavy freight couldn’t be loaded`;
				short = 'Held: elevator out';
				break;
			case 'r':
				text = `${d[0] === 1 ? 'The dispatcher rerouted it' : 'You rerouted it'}${Number(d[1]) ? `, $${d[1]} more tariff` : ''}`;
				short = `${d[0] === 1 ? 'Rerouted by the dispatcher' : 'Rerouted'}${Number(d[1]) ? `, $${d[1]}` : ''}`;
				break;
			case 'o':
				text = `Put off here: its train ${d[0] === 't' ? 'turned back' : d[0] === 'r' ? 'ran through' : 'left service'} short of ${nm(d[1])}`;
				short = `Put off: train ${d[0] === 't' ? 'turned back' : d[0] === 'r' ? 'ran through' : 'left service'}`;
				break;
			case 'n':
				text = 'Stopped for the night: the last trains had gone';
				short = 'Stopped for the night';
				break;
			case 'f':
				text = 'A crate cracked changing here';
				short = 'A crate cracked';
				break;
			case 'v':
				text = 'First drop made';
				short = 'First drop made';
				break;
			case 'a':
				estimated = d[1] === 1;
				text = `${cap(crates(Number(d[0])))} arrived; the rest still on the way`;
				short = `${cap(crates(Number(d[0])))} arrived`;
				break;
			case 'd': {
				estimated = d[1] === 1;
				const g = d[0];
				text = `${g === 'e' ? 'Delivered early' : g === 'o' ? 'Delivered on time' : 'Delivered late'}, ${mins(minute)} after it was taken (${mins(sh.window)} allowed)`;
				short = `${g === 'e' ? 'Delivered early' : g === 'o' ? 'Delivered on time' : 'Delivered late'}, ${minute} of ${mins(sh.window)}`;
				break;
			}
			case 'u':
				text = 'Handed back unpaid';
				short = 'Handed back unpaid';
				break;
			default:
				return;
		}
		const tone: StoryTone = code === 'd' && d[0] === 'l' ? 'warn' : TONE[code];
		out.push({
			t: sh.acceptedAt + minute * 60_000,
			minute,
			code,
			station: at,
			text: `${text}${estimated ? ' (dispatcher’s estimate)' : ''}`,
			short: `${short}${estimated ? ' (estimated)' : ''}`,
			tone,
			...(estimated ? { estimated } : {}),
			...(code === 'd' && d[0] === 'e' ? { early: true as const } : {})
		});
	});
	// Holds, waits and nights: how long they lasted, to the next beat.
	for (let i = 0; i < out.length - 1; i++) {
		const x = out[i];
		if (!['h', 'p', 'e', 'l', 'n'].includes(x.code)) continue;
		const gap = out[i + 1].minute - x.minute;
		if (gap > 0) {
			x.lasted = gap;
			const dur = gap >= 120 ? `${Math.round(gap / 60)} h` : mins(gap);
			// "Held 8 min: Orange Line, …", "Left behind 3 min: …", "Stopped for the night, for 6 hours".
			const cut = x.short.indexOf(':');
			x.short = cut < 0 ? `${x.short}, ${dur}` : `${x.short.slice(0, cut)} ${dur}${x.short.slice(cut)}`;
			const colon = x.text.indexOf(':');
			x.text = x.code === 'n' ? `${x.text}, for ${gap >= 120 ? `${Math.round(gap / 60)} hours` : mins(gap)}` : `${x.text.slice(0, colon)} ${mins(gap)}${x.text.slice(colon)}`;
		}
	}
	return out;
}

/**
 * The way the cargo really went, read from the story: a leg for each line it rode, from where it boarded to where
 * it got off (to change, put off short, or delivered), and the porters' carts and replacement buses between. A
 * reroute or a train that turned back shows as the legs it rode, not the plan. Stops come from the shipment's own
 * legs where they cover the ride, else from the line's patterns. Empty when the story has no boarding (a story
 * from before boardings were kept); the caller falls back on the planned legs.
 */
export function storyLegs(net: Network, sh: Shipment): Leg[] {
	if (!sh.story?.some((b) => b[1] === 'b')) return [];
	const beats = sh.story.map((b, i) => ({ b, i })).sort((x, y) => x.b[0] - y.b[0] || x.i - y.i).map((x) => x.b);
	const known = sh.lots.flatMap((l) => l.legs);
	const stopsOf = (route: string, from: string, to: string): string[] => {
		for (const stops of [...known.filter((g) => g.routeId === route).map((g) => g.stops), ...net.patterns.filter((p) => p.routeId === route).map((p) => p.stops)]) {
			const i = stops.indexOf(from);
			const j = i < 0 ? -1 : stops.indexOf(to, i + 1);
			if (j > i) return stops.slice(i, j + 1);
		}
		return [from, to];
	};
	const legs: Leg[] = [];
	let cur = null as { route: string; from: string } | null;
	const close = (to: string) => {
		if (cur && to !== cur.from) {
			const route = cur.route;
			legs.push({ routeId: route, mode: net.routes.find((r) => r.id === route)?.mode ?? 'subway', from: cur.from, to, stops: stopsOf(route, cur.from, to), minutes: 0, accept: [], reject: [] });
		}
		cur = null;
	};
	for (const [, code, at, ...d] of beats) {
		if (code === 'b') {
			const route = String(d[0]);
			// A part split off boarding the same line at the same station later: the same leg.
			if ((cur?.route === route && cur.from === at) || legs.some((g) => g.routeId === route && g.from === at)) continue;
			close(at);
			cur = { route, from: at };
		} else if (code === 'x' || code === 'o' || code === 'u' || code === 'd' || (code === 'a' && at === sh.contract.to)) close(at);
		else if (code === 'c') {
			const to = String(d[0]);
			close(at);
			if (!legs.some((g) => g.routeId === WALK && g.from === at && g.to === to))
				legs.push({ routeId: WALK, mode: 'walk', from: at, to, stops: [at, to], minutes: 0, accept: [], reject: [], ...(d[1] === 's' ? { shuttle: true } : {}) });
		}
	}
	if (cur) close(sh.contract.to);
	return legs;
}

/** "2:14 pm": a beat's clock time in the city's own zone. */
export const beatClock = (l: Pick<StoryLine, 't'>, zone?: string) => clockWords(l.t, zone);

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
