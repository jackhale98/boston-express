import { describe, expect, it } from 'vitest';
import { CYCLE_MS, LAG_MS, liveDelay, pullDue, pullEvery, type PullScene } from './cadence';

const NOW = Date.parse('2026-12-14T17:00:00Z');

describe('when to look at /live', () => {
	it('just after the server looks next', () => {
		expect(liveDelay(NOW + 15_000, NOW, true)).toBe(15_000 + LAG_MS);
		expect(liveDelay(NOW + 4_000, NOW, true)).toBe(4_000 + LAG_MS);
	});

	it('overnight, when the server looks every two minutes, waits that long too', () => {
		expect(liveDelay(NOW + 120_000, NOW, true)).toBe(120_000 + LAG_MS);
	});

	it('soon again when the server is a little late, then back to the plain cycle', () => {
		expect(liveDelay(NOW - 5_000, NOW, false)).toBe(3_000);
		expect(liveDelay(NOW - 60_000, NOW, false)).toBe(CYCLE_MS);
		// A new snapshot whose next look is already past (a stalled feed): the plain cycle, not a burst.
		expect(liveDelay(NOW - 5_000, NOW, true)).toBe(CYCLE_MS);
	});

	it('the plain cycle when the server says nothing (an older Dispatcher)', () => {
		expect(liveDelay(null, NOW, true)).toBe(CYCLE_MS);
	});
});

/** Cycles of /live every `cycle` ms for `minutes`, pulling when due; returns the times of the pulls (s from start). */
function run(minutes: number, scene: (t: number) => Omit<PullScene, 'quietMs'> & { stirredAt: number }, cycle = 15_000): number[] {
	const pulls: number[] = [];
	let last = -Infinity;
	for (let t = 0; t < minutes * 60_000; t += cycle) {
		const s = scene(t);
		if (pullDue(last, t, pullEvery({ visible: s.visible, cargo: s.cargo, quietMs: t - s.stirredAt }))) {
			pulls.push(t / 1000);
			last = t;
		}
	}
	return pulls;
}
const gaps = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);

describe('when to pull the company', () => {
	it('backs off while nothing happens: every cycle for two minutes, then every minute, then every two', () => {
		const pulls = run(20, () => ({ visible: true, cargo: false, stirredAt: 0 }));
		const g = gaps(pulls);
		expect(g.slice(0, 7).every((x) => x === 15)).toBe(true);
		expect(pulls.filter((t) => t >= 150 && t < 600).length).toBeLessThanOrEqual(8);
		expect(g.filter((x, i) => pulls[i] >= 600).every((x) => x === 120)).toBe(true);
		// 20 minutes: 8 in the first two, 8 in the next eight, 5 in the last ten (80 at the old 15 s).
		expect(pulls.length).toBe(21);
	});

	it('comes back to every cycle as soon as anything happens', () => {
		const pulls = run(20, (t) => ({ visible: true, cargo: false, stirredAt: t >= 15 * 60_000 ? 15 * 60_000 : 0 }));
		expect(gaps(pulls.filter((t) => t >= 900)).slice(0, 4)).toEqual([15, 15, 15, 15]);
		expect(pulls).toContain(900);
	});

	it('never backs off while cargo moves and the app is in view, however long the player only watches', () => {
		const pulls = run(30, () => ({ visible: true, cargo: true, stirredAt: 0 }));
		expect(pulls.length).toBe(120);
		expect(new Set(gaps(pulls))).toEqual(new Set([15]));
	});

	it('none while hidden', () => {
		expect(pullEvery({ visible: false, cargo: true, quietMs: 0 })).toBeNull();
		expect(pullDue(0, 1e12, null)).toBe(false);
	});

	it('a look a little early or late still counts as the cycle', () => {
		expect(pullDue(0, 13_500, pullEvery({ visible: true, cargo: true, quietMs: 0 }))).toBe(true);
		expect(pullDue(0, 58_000, pullEvery({ visible: true, cargo: false, quietMs: 5 * 60_000 }))).toBe(true);
		expect(pullDue(0, 45_000, pullEvery({ visible: true, cargo: false, quietMs: 5 * 60_000 }))).toBe(false);
	});
});
