// Where things are along the rails: the stretch of a line's real path between two stations, a leg's whole path, and
// a train's place on it. The map draws a shipment's way, what it has ridden and the train carrying it from this one
// sum, so the three always meet. Pure functions, in kilometres on a flat plan of the city.
import type { Network } from './netbuild';
import type { Vehicle } from './feed';

/** [lng, lat] */
export type Pt = [number, number];

/** A path with the distance along it at each point (km). */
export interface Track {
	pts: Pt[];
	at: number[];
	length: number;
	/** The distance along it at each of the leg's stations. */
	stops: number[];
}

/** A station this far from a line's drawn path (km) isn't on it: the stretch is drawn straight instead. */
const REACH = 0.45;
/** A stretch this many times longer than the straight way is the wrong way round a loop or a branch. */
const WINDING = 3;

function scale(lat: number) {
	return { kx: 111.32 * Math.cos((lat * Math.PI) / 180), ky: 110.57 };
}
function km(a: Pt, b: Pt): number {
	const { kx, ky } = scale(a[1]);
	return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * ky);
}
function measure(pts: Pt[]): number[] {
	const at = [0];
	for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + km(pts[i - 1], pts[i]));
	return at;
}
interface Hit {
	along: number;
	off: number;
}
/** The nearest place to `p` on each run of the path that comes within reach of it (a path may pass twice). */
function hits(pts: Pt[], at: number[], p: Pt, reach: number): Hit[] {
	const { kx, ky } = scale(p[1]);
	const out: Hit[] = [];
	let best: Hit | null = null;
	for (let i = 1; i < pts.length; i++) {
		const ax = (pts[i - 1][0] - p[0]) * kx,
			ay = (pts[i - 1][1] - p[1]) * ky,
			dx = (pts[i][0] - pts[i - 1][0]) * kx,
			dy = (pts[i][1] - pts[i - 1][1]) * ky;
		const l2 = dx * dx + dy * dy;
		const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
		const off = Math.hypot(ax + t * dx, ay + t * dy);
		if (off <= reach) {
			if (!best || off < best.off) best = { along: at[i - 1] + t * (at[i] - at[i - 1]), off };
		} else if (best) {
			out.push(best);
			best = null;
		}
	}
	if (best) out.push(best);
	return out;
}
/** The point a distance along a path. */
export function pointAt(t: Pick<Track, 'pts' | 'at'>, along: number): Pt {
	const { pts, at } = t;
	if (along <= 0) return pts[0];
	let i = 1;
	while (i < at.length - 1 && at[i] < along) i++;
	const f = at[i] > at[i - 1] ? Math.min(1, (along - at[i - 1]) / (at[i] - at[i - 1])) : 0;
	return [pts[i - 1][0] + f * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + f * (pts[i][1] - pts[i - 1][1])];
}
/** The part of a path between two distances along it, from the first to the second (either way round). */
export function cut(t: Pick<Track, 'pts' | 'at'>, from: number, to: number): Pt[] {
	const [lo, hi] = from <= to ? [from, to] : [to, from];
	const mid = t.pts.filter((_, i) => t.at[i] > lo && t.at[i] < hi);
	const out = [pointAt(t, lo), ...mid, pointAt(t, hi)];
	return from <= to ? out : out.reverse();
}
/** How far along a path a point is, looking only between two distances. */
export function alongOf(t: Track, p: Pt, lo = 0, hi = t.length): Hit {
	const pts = cut(t, lo, hi);
	const h = hits(pts, measure(pts), p, Infinity)[0] ?? { along: 0, off: Infinity };
	return { along: Math.min(hi, lo + h.along), off: h.off };
}

const sections = new WeakMap<Network, Map<string, Pt[]>>();
const lengths = new WeakMap<object, number[]>();
/** The way a line runs between two stations: along its drawn path, or straight where that doesn't reach both. */
export function section(net: Network, routeId: string, from: string, to: string): Pt[] {
	const a = net.stations[from],
		b = net.stations[to];
	if (!a || !b) return [];
	let known = sections.get(net);
	if (!known) sections.set(net, (known = new Map()));
	const key = `${routeId}|${from}|${to}`;
	let out = known.get(key);
	if (out) return out;
	const pa: Pt = [a.lon, a.lat],
		pb: Pt = [b.lon, b.lat];
	const straight = km(pa, pb);
	let best = Infinity;
	for (const shape of net.shapes[routeId] ?? []) {
		let at = lengths.get(shape);
		if (!at) lengths.set(shape, (at = measure(shape)));
		const ha = hits(shape, at, pa, REACH),
			hb = ha.length ? hits(shape, at, pb, REACH) : [];
		for (const x of ha)
			for (const y of hb) {
				const long = Math.abs(x.along - y.along);
				if (long > straight * WINDING + 0.5 || long < straight * 0.4) continue;
				// The stretch that passes closest to both stations, the shorter of two alike.
				const cost = (x.off + y.off) * 4 + long;
				if (cost < best) {
					best = cost;
					out = cut({ pts: shape, at }, x.along, y.along);
				}
			}
	}
	known.set(key, (out ??= [pa, pb]));
	return out;
}
/** A leg's whole path, station by station, out to the station itself at each end where that stands off the track. */
export function trackOf(net: Network, routeId: string, stops: string[]): Track | null {
	const pts: Pt[] = [];
	const marks: number[] = [];
	const ids = stops.filter((id) => net.stations[id]);
	if (ids.length < 2) return null;
	for (let i = 1; i < ids.length; i++) {
		const s = section(net, routeId, ids[i - 1], ids[i]);
		if (i === 1) marks.push(0);
		pts.push(...(pts.length && km(pts[pts.length - 1], s[0]) < 0.002 ? s.slice(1) : s));
		marks.push(pts.length - 1);
	}
	const [first, last] = [net.stations[ids[0]], net.stations[ids[ids.length - 1]]].map((s): Pt => [s.lon, s.lat]);
	if (km(first, pts[0]) > 0.01) {
		pts.unshift(first);
		for (let i = 1; i < marks.length; i++) marks[i]++;
	}
	if (km(last, pts[pts.length - 1]) > 0.01) marks[marks.length - 1] = pts.push(last) - 1;
	const at = measure(pts);
	return { pts, at, length: at[at.length - 1], stops: marks.map((i) => at[i]) };
}
/**
 * How far along a leg its train is. The words beside the map say which stations it is between, so it is placed there:
 * at the platform when it is stopped, and otherwise at the point of that stretch nearest to where it was reported.
 */
export function rideAlong(t: Track, stops: string[], v: Pick<Vehicle, 'lat' | 'lon' | 'status' | 'stop'>): number {
	const k = v.stop ? stops.indexOf(v.stop) : -1;
	if (k < 0 || t.stops.length !== stops.length) return alongOf(t, [v.lon, v.lat]).along;
	if (v.status === 'STOPPED_AT' || k === 0) return t.stops[k];
	return alongOf(t, [v.lon, v.lat], t.stops[k - 1], t.stops[k]).along;
}
/** A train's place on its line's drawn path, between the stations it reports; as reported where it is off the line. */
export function onLine(net: Network, v: Pick<Vehicle, 'routeId' | 'lat' | 'lon' | 'stop' | 'prevStop' | 'status'>): Pt {
	const p: Pt = [v.lon, v.lat];
	if (!v.stop || !v.prevStop || v.stop === v.prevStop) return p;
	const pts = section(net, v.routeId, v.prevStop, v.stop);
	if (pts.length < 2) return p;
	const at = measure(pts);
	const t = { pts, at, length: at[at.length - 1], stops: [] };
	const h = alongOf(t, p);
	return h.off <= Math.max(0.25, t.length * 0.3) ? pointAt(t, h.along) : p;
}
