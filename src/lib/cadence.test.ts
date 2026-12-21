import { describe, expect, it } from 'vitest';
import { CYCLE_MS, LAG_MS, liveDelay } from './cadence';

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
