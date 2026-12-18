// How much longer each line's trips really take than its timetable says, folded into the timetable file so
// the app and the Dispatcher both time trips (and post windows) by how the trains really run. The measure
// comes from every trip the Dispatcher recorded (GET /stats, built by src/lib/game/delays.ts): per line and
// part of the week, the median of recorded run time over timetabled run time. Where too few trips were seen,
// nothing is added and the timetable stands.
//
//   node scripts/cities/measured-pace.ts <city> <schedule.json> [dispatcher url]
import { readFileSync, writeFileSync } from 'node:fs';
import { BANDS } from '../../src/lib/schedule.ts';
import { RUN_EDGES, STATS_VERSION, type DelayStats } from '../../src/lib/game/delays.ts';

const [CITY, FILE, URL_ = 'https://boston-express.fonur.workers.dev'] = process.argv.slice(2);
if (!CITY || !FILE) throw new Error('usage: measured-pace.ts <city> <schedule.json> [dispatcher url]');
const MIN = 60;

const res = await fetch(`${URL_}/stats?city=${CITY}`, { signal: AbortSignal.timeout(30_000) });
if (!res.ok) throw new Error(`stats answered ${res.status}`);
const stats = (await res.json()) as DelayStats;
// A table folded an older way (the Dispatcher not yet updated) leaves the timetable's pace as it is.
if (stats.v !== STATS_VERSION) {
	console.log(`${CITY}: the Dispatcher's table is version ${stats.v}, not ${STATS_VERSION}; pace unchanged`);
	process.exit(0);
}
const sched = JSON.parse(readFileSync(FILE, 'utf8')) as { r: Record<string, { pace: number[]; m?: number[] }> };

/** The median of a histogram of ratios: the middle of the bin where half the trips are counted. */
function median(row: number[]): number | null {
	const n = row.reduce((a, b) => a + b, 0);
	if (n < MIN) return null;
	let acc = 0;
	for (let i = 0; i < row.length; i++) {
		acc += row[i];
		if (acc >= n / 2) {
			const lo = i === 0 ? RUN_EDGES[0] * 0.9 : RUN_EDGES[i - 1];
			const hi = i === RUN_EDGES.length ? RUN_EDGES[RUN_EDGES.length - 1] * 1.2 : RUN_EDGES[i];
			// Where in the bin the half falls.
			const into = row[i] ? (n / 2 - (acc - row[i])) / row[i] : 0.5;
			return lo + (hi - lo) * into;
		}
	}
	return null;
}

let lines = 0;
for (const [route, rs] of Object.entries(sched.r)) {
	const dirs = Object.entries(stats.r).filter(([k]) => k.startsWith(`${route}|`)).map(([, v]) => v.run).filter((x): x is number[][] => !!x);
	if (!dirs.length) continue;
	const byBand = BANDS.map((_, b) => dirs.reduce((acc, d) => acc.map((x, i) => x + (d[b]?.[i] ?? 0)), Array(RUN_EDGES.length + 1).fill(0) as number[]));
	const all = byBand.reduce((acc, r) => acc.map((x, i) => x + r[i]), Array(RUN_EDGES.length + 1).fill(0) as number[]);
	const whole = median(all);
	if (whole === null) continue;
	// Each part of the week its own where there's enough, else the line's whole week; kept to a sane range.
	rs.m = byBand.map((row) => Math.round(Math.min(1.6, Math.max(0.8, median(row) ?? whole)) * 100) / 100);
	lines++;
}
writeFileSync(FILE, JSON.stringify(sched));
console.error(`${CITY}: measured pace for ${lines} lines`);
