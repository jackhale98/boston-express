// Measured delays: folding recorded trips into histograms, and the chance of missing full pay from them.
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { clearSchedules, type Schedule, useSchedule } from '../schedule';
import { emptyStats, fallbackRun, foldDay, missChance, chanceWords, useDelayStats, RUN_EDGES, GAP_EDGES } from './delays';
import type { Leg } from './routing';

// The made-up feed: the Red Line A-B-C every 6 minutes on weekdays, 7 minutes end to end at midday.
const built = JSON.parse(
	execFileSync('node', ['scripts/cities/schedule.ts', 'boston', 'scripts/cities/fixtures/gtfs-mini:mbta'], { encoding: 'utf8', env: { ...process.env, SCHEDULE_TODAY: '2026-12-14' } })
) as Schedule;
const at = (iso: string) => Date.parse(iso);
afterEach(() => {
	clearSchedules();
	useDelayStats(emptyStats());
});

const leg: Leg = {
	routeId: 'Red',
	mode: 'subway',
	from: 'place-a',
	to: 'place-c',
	stops: ['place-a', 'place-b', 'place-c'],
	minutes: 7,
	accept: [{ routeId: 'Red', direction: 0, headsign: 'C', stops: ['place-a', 'place-b', 'place-c'] }],
	reject: []
};

/** A day of Red Line trips at midday, every `every` minutes, each taking `slow` times the timetable. */
function day(every: number, slow: number) {
	const start = at('2026-12-16T11:00:00-05:00') / 1000;
	return Array.from({ length: 30 }, (_, i) => {
		const t0 = start + i * every * 60;
		return { route_id: 'Red', direction: 0, stops: [['place-a', t0], ['place-b', t0 + 180 * slow], ['place-c', t0 + 420 * slow]] as [string, number][] };
	});
}

describe('measured delays', () => {
	it('folds a day of trips into run times against the timetable and gaps against its spacing', () => {
		useSchedule(built);
		const s = foldDay(emptyStats(), '2026-12-16', day(12, 1.3));
		const runs = s.r['Red|0'].run!.flat().reduce((a, b) => a + b, 0);
		expect(runs).toBe(30);
		// 1.3 times the timetable lands in the bin up to 1.4.
		const all = s.r['Red|0'].run!.reduce((acc, r) => acc.map((x, i) => x + r[i]), Array(RUN_EDGES.length + 1).fill(0));
		expect(all[RUN_EDGES.indexOf(1.4)]).toBe(30);
		// Trains every 12 minutes where the timetable says 6: twice the spacing.
		const gaps = s.r['Red|0'].gap!.reduce((acc, r) => acc.map((x, i) => x + r[i]), Array(GAP_EDGES.length + 1).fill(0));
		expect(gaps[GAP_EDGES.indexOf(2)]).toBeGreaterThan(20);
		// The same day again changes nothing; older days fade.
		expect(foldDay(s, '2026-12-16', day(12, 1.3))).toBe(s);
	});

	it('measures only the stretch of a record that keeps to its direction, after any wait at its first stop', () => {
		useSchedule(built);
		const start = at('2026-12-16T11:00:00-05:00') / 1000;
		const trips = Array.from({ length: 10 }, (_, i) => {
			const t0 = start + i * 600;
			// Stamped at B while still waiting at A; then a fair run to C, and the train's trip back joined on.
			return { route_id: 'Red', direction: 0, stops: [['place-a', t0], ['place-b', t0 + 20], ['place-c', t0 + 900], ['place-b', t0 + 1500]] as [string, number][] };
		});
		// The same stations listed backwards for this direction: no measure at all.
		const backwards = trips.map((t) => ({ ...t, stops: [...t.stops].reverse().map(([st], k) => [st, start + k * 240] as [string, number]) }));
		const s = foldDay(emptyStats(), '2026-12-16', [...trips, ...backwards]);
		// Nothing left that's long enough to time: no run, and certainly no turn at the end counted as one.
		expect(s.r['Red|0']?.run?.flat().reduce((a, b) => a + b, 0) ?? 0).toBe(0);
	});

	it('gives a slow, gappy line a higher chance of missing full pay, and more time in hand a lower one', () => {
		useSchedule(built);
		const now = at('2026-12-16T12:00:00-05:00');
		const o = { legs: [leg], minutes: 11 };
		useDelayStats(foldDay(emptyStats(), '2026-12-16', [...day(6, 1), ...day(6, 1).map((t) => ({ ...t, stops: t.stops.map(([s, x]) => [s, x + 1] as [string, number]) }))]));
		const steady = missChance(o, 3, { at: now, handling: 3 });
		useDelayStats(foldDay(emptyStats(), '2026-12-16', [...day(12, 1.5), ...day(12, 1.5)]));
		const rough = missChance(o, 3, { at: now, handling: 3 });
		expect(rough).toBeGreaterThan(steady);
		expect(missChance(o, 30, { at: now, handling: 3 })).toBeLessThan(rough);
		expect(chanceWords(0.01).text).toBe('Almost sure of full pay');
		expect(chanceWords(0.4)).toEqual({ text: '40% chance of missing full pay', level: 2 });
	});

	it('draws an unmeasured line’s rides about the estimate, which already runs at its measured pace', () => {
		// A dependable subway, a middling railroad and a bus: each averages the estimate itself, slow tail and all.
		for (const id of ['Red', 'CR-Fitchburg', '1']) {
			let x = 7;
			const r = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
			const n = 20_000;
			let sum = 0;
			let over = 0;
			for (let i = 0; i < n; i++) {
				const v = fallbackRun(id, r);
				sum += v;
				if (v > 1.25) over++;
			}
			expect(sum / n, id).toBeCloseTo(1, 2);
			expect(over, id).toBeGreaterThan(0);
		}
	});
});
