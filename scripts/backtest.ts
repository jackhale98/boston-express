// Backtest the job card's chance of missing full pay against what the trains really did.
//
//   node scripts/backtest.ts <city> <test day trips.json> <earlier day trips.json>...
//
// Trip files are the Dispatcher's recorded trips (route_id, direction, stops as JSON), as D1 returns them.
// The earlier days are folded into the measured history, as the Dispatcher does each night; the test day is
// then replayed: at sampled moments, cargo is ready at a station, the route the card would offer is planned
// for that moment, and its chance of running past its estimate plus some spare minutes is worked out from
// what was known then. Then the recorded trains of the test day carry it: the first train of the leg's lines
// that really called at the station after it was ready and went on to the leg's end, then the next. The
// report sets the chances given against how often the replays really ran over (calibration), with the
// Brier score, for the published records alone, the measured history, and the history with the last hour.
import { readFileSync } from 'node:fs';
import type { Network } from '../src/lib/netbuild.ts';
import { buildGraph, legRouteIds, legTiming, options, WALK, type RouteOption } from '../src/lib/game/routing.ts';
import { emptyStats, foldDay, measureTrip, missChance, runningNow, useDelayStats, useRunning, type RecordedTrip } from '../src/lib/game/delays.ts';
import { haversineKm } from '../src/lib/geo.ts';
import { headway, runMinutes, bandAt } from '../src/lib/schedule.ts';

const [CITY, TEST, ...TRAIN] = process.argv.slice(2);
if (!CITY || !TEST || !TRAIN.length) throw new Error('usage: backtest.ts <city> <test.json> <train.json>...');
const SAMPLES = Number(process.env.SAMPLES ?? 800);
const HANDLING = 3;
const SPARES = [0, 3, 6, 10];

const readTrips = (p: string): RecordedTrip[] => {
	const j = JSON.parse(readFileSync(p, 'utf8'));
	const rows = (Array.isArray(j) ? j[0] : j).results as { route_id: string; direction: number; stops: string }[];
	return rows.map((r) => ({ route_id: r.route_id, direction: r.direction, stops: JSON.parse(r.stops) }));
};
const dayOfFile = (p: string) => /(\d{4}-\d{2}-\d{2})/.exec(p)?.[1] ?? p;

const raw = JSON.parse(readFileSync(`static/data/cities/${CITY}/network.json`, 'utf8')) as Network;
const schedule = JSON.parse(readFileSync(`static/data/cities/${CITY}/schedule.json`, 'utf8'));
const net = { ...raw, schedule } as Network;
// Building the graph loads the network's timetable, as the app and the Dispatcher do.
const graph = buildGraph(net);

// ---------- what was known before the test day ----------
let history = emptyStats();
for (const f of TRAIN) history = foldDay(history, dayOfFile(f), readTrips(f));

// ---------- the test day, as the trains really ran it ----------
const test = readTrips(TEST);
/**
 * Each trip's trusted stretch: station -> when it was there (epoch s). At its first station a train is on the
 * record from when its trip was assigned, often long before it leaves: there it leaves the timetable's run
 * time before reaching the next.
 */
const runs = test
	.map((t) => {
		const stops = (measureTrip(t)?.stops ?? []).map(([s, x]) => [s, x] as [string, number]);
		if (stops.length >= 2) {
			const hop = runMinutes(t.route_id, stops[0][0], stops[1][0], undefined, t.direction);
			if (hop !== null) stops[0][1] = Math.max(stops[0][1], stops[1][1] - Math.round(hop * 60));
		}
		return { t, at: new Map(stops) };
	})
	.filter((r) => r.at.size >= 2);
/** Calls at a station by line and direction, soonest first: which trips called there and when. */
const calls = new Map<string, { at: number; run: number }[]>();
runs.forEach((r, i) => {
	for (const [st, at] of r.at) {
		const k = `${r.t.route_id}|${r.t.direction}|${st}`;
		(calls.get(k) ?? calls.set(k, []).get(k)!).push({ at, run: i });
	}
});
for (const v of calls.values()) v.sort((a, b) => a.at - b.at);

/** When the cargo really reaches the end of the route if ready at `ready` (ms), or null if the records don't say. */
function replay(o: RouteOption, ready: number, trace?: string[], flags?: { disrupted?: boolean }): number | null {
	let t = ready;
	for (let i = 0; i < o.legs.length; i++) {
		const l = o.legs[i];
		if (i > 0) t += HANDLING * 60_000;
		if (l.routeId === WALK) {
			t += l.minutes * 60_000;
			continue;
		}
		const dir = l.accept[0]?.direction ?? 0;
		let best: number | null = null;
		for (const id of legRouteIds(l)) {
			for (const c of calls.get(`${id}|${dir}|${l.from}`) ?? []) {
				if (c.at * 1000 < t) continue;
				if (c.at * 1000 > t + 90 * 60_000) break;
				const end = runs[c.run].at.get(l.to);
				// The train must go on to the leg's end (not the other branch, not a train that turned short).
				if (end && end > c.at) {
					if (best === null || end * 1000 < best) best = end * 1000;
					break;
				}
			}
		}
		if (best === null) return null;
		if (flags) {
			let board = 0;
			for (const id of legRouteIds(l)) for (const c of calls.get(`${id}|${dir}|${l.from}`) ?? []) if (c.at * 1000 >= t && runs[c.run].at.get(l.to) && (!board || c.at * 1000 < board)) { board = c.at * 1000; break; }
			const h = headway(l.routeId, l.from, l.to, bandAt(t));
			if (h && h <= 15 && (board - t) / 60_000 > Math.max(20, 3 * h)) flags.disrupted = true;
		}
		if (trace) {
			const est = legTiming(l, t);
			let board = 0;
			for (const id of legRouteIds(l)) for (const c of calls.get(`${id}|${dir}|${l.from}`) ?? []) if (c.at * 1000 >= t && runs[c.run].at.get(l.to) && (!board || c.at * 1000 < board)) { board = c.at * 1000; break; }
			trace.push(`${l.routeId} wait ${((board - t) / 60_000).toFixed(1)} (est ${est.wait.toFixed(1)}) ride ${((best - board) / 60_000).toFixed(1)} (est ${est.ride.toFixed(1)})`);
		}
		t = best;
	}
	return t;
}

/** The last hour as it was known at a moment: trips as far as they'd got by then. */
function lastHourAt(at: number) {
	const sec = at / 1000;
	const sofar = test.map((t) => ({ ...t, stops: t.stops.filter(([, x]) => x <= sec) })).filter((t) => t.stops.length >= 3);
	return runningNow(sofar, at);
}

// ---------- sampling ----------
let seed = 12345;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const railModes = new Set(['subway', 'light', 'commuter']);
const stations = [...new Set(runs.filter((r) => railModes.has(net.routes.find((x) => x.id === r.t.route_id)?.mode ?? '')).flatMap((r) => [...r.at.keys()]))].filter((s) => net.stations[s]);
const times = runs.flatMap((r) => [...r.at.values()]);
const first = times.reduce((a, b) => Math.min(a, b), Infinity) * 1000 + 60 * 60_000;
const last = times.reduce((a, b) => Math.max(a, b), -Infinity) * 1000 - 120 * 60_000;
console.log(`${CITY}: test ${dayOfFile(TEST)}, ${runs.length} trips; history ${history.days.join(', ')}; ${stations.length} stations; ${new Date(first).toISOString()} to ${new Date(last).toISOString()}`);

type Row = { p: Record<string, number>; miss: boolean; over: number; disrupted: boolean };
const rows: Row[] = [];
const variants = {
	published: () => {
		useDelayStats(emptyStats());
		useRunning(null);
	},
	history: () => {
		useDelayStats(history);
		useRunning(null);
	},
	'history + last hour': (at: number) => {
		useDelayStats(history);
		useRunning(lastHourAt(at));
	}
} as Record<string, (at: number) => void>;

let tries = 0;
let unreplayed = 0;
while (rows.length < SAMPLES * SPARES.length && tries++ < SAMPLES * 20) {
	const a = stations[Math.floor(rand() * stations.length)];
	const b = stations[Math.floor(rand() * stations.length)];
	const sa = net.stations[a],
		sb = net.stations[b];
	const km = haversineKm(sa.lat, sa.lon, sb.lat, sb.lon);
	if (a === b || km < 2 || km > 15) continue;
	const at = Math.round(first + rand() * (last - first));
	const o = options(net, graph, a, b, { handlingMinutes: HANDLING, at }).find((x) => x.service === 'standard');
	if (!o || o.legs.every((l) => l.routeId === WALK)) continue;
	const flags: { disrupted?: boolean } = {};
	const end = replay(o, at, undefined, flags);
	if (end === null) {
		unreplayed++;
		continue;
	}
	const took = (end - at) / 60_000;
	if (process.env.SHOW && took - o.minutes > Number(process.env.SHOW)) {
		const trace: string[] = [];
		replay(o, at, trace);
		console.log(`  over ${Math.round(took - o.minutes)} at ${new Date(at).toISOString().slice(11, 16)}Z, est ${o.minutes}: ${o.legs.map((l) => `${l.routeId} ${l.from}>${l.to}`).join(' | ')}\n    ${trace.join('\n    ')}`);
	}
	for (const spare of SPARES) {
		const p: Record<string, number> = {};
		for (const [name, use] of Object.entries(variants)) {
			use(at);
			p[name] = missChance(o, spare, { at, handling: HANDLING, samples: 400 });
		}
		rows.push({ p, miss: took > o.minutes + spare, over: took - o.minutes, disrupted: !!flags.disrupted });
	}
}

// ---------- the report ----------
const disrupted = rows.filter((r, i) => i % SPARES.length === 0 && r.disrupted).length;
console.log(`${disrupted} of ${rows.length / SPARES.length} replays met a frequent line not running for a long spell (a suspension or diversion the card would know from the alerts): left out below.`);
const kept = rows.filter((r) => !r.disrupted);
rows.length = 0;
rows.push(...kept);
const routesDone = rows.length / SPARES.length;
const overs = rows.filter((_, i) => i % SPARES.length === 0).map((r) => r.over).sort((x, y) => x - y);
const q = (f: number) => overs[Math.floor(f * (overs.length - 1))].toFixed(1);
console.log(`${routesDone} routes replayed (${unreplayed} not in the records). Real time minus the estimate, minutes: 10% ${q(0.1)}, median ${q(0.5)}, 90% ${q(0.9)}`);
console.log(`Ran over by more than the spare: ${SPARES.map((s, k) => `${s} min ${Math.round((100 * rows.filter((r, i) => i % SPARES.length === k && r.miss).length) / routesDone)}%`).join(', ')}`);
for (const name of Object.keys(variants)) {
	const brier = rows.reduce((acc, r) => acc + (r.p[name] - (r.miss ? 1 : 0)) ** 2, 0) / rows.length;
	const bins = [0, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 1.01];
	const cells: string[] = [];
	for (let i = 0; i < bins.length - 1; i++) {
		const inBin = rows.filter((r) => r.p[name] >= bins[i] && r.p[name] < bins[i + 1]);
		if (inBin.length < 8) continue;
		const said = inBin.reduce((acc, r) => acc + r.p[name], 0) / inBin.length;
		const was = inBin.filter((r) => r.miss).length / inBin.length;
		cells.push(`said ${Math.round(said * 100)}% was ${Math.round(was * 100)}% (${inBin.length})`);
	}
	console.log(`\n${name}: Brier ${brier.toFixed(3)}\n  ${cells.join('\n  ')}`);
}
