import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { recordTotals, type MonthRecord } from './history';

const month = (m: string, o: Partial<MonthRecord>): MonthRecord => ({
	month: m, days: 30, partial: false, trips: 30000, stops: 300000, share: 0.8, cars: 500, lines: {},
	busiest: [['place-pktrm', 1000]], slow: [], elevator_hours: 10, elevator_top: null, ...o
});

describe('recordTotals', () => {
	it('sums the record and weights timekeeping by trips', () => {
		const r = recordTotals([
			month('2025-01', { trips: 10000, share: 0.9 }),
			month('2025-02', { trips: 30000, share: 0.7, days: 28 }),
			month('2025-03', { trips: 20000, share: 0.6, partial: true, days: 10 }),
			month('2025-04', { trips: 300000, share: 0.8 })
		])!;
		expect(r.since).toBe('2025-01');
		expect(r.trips).toBe(360000);
		expect(r.days).toBe(98);
		expect(r.share).toBeCloseTo((10000 * 0.9 + 30000 * 0.7 + 20000 * 0.6 + 300000 * 0.8) / 360000);
		// A month far above the usual count is a fault in the archive, not the busiest month.
		expect(r.busiestMonth?.month).toBe('2025-02');
		// A partial month never counts as best or worst.
		expect(r.best?.month).toBe('2025-01');
		expect(r.worst?.month).toBe('2025-02');
		expect(r.elevatorHours).toBe(40);
	});
	it('picks the busiest station only among stations that led most of the record', () => {
		const r = recordTotals([
			month('2025-01', { busiest: [['a', 900], ['b', 2000]] }),
			month('2025-02', { busiest: [['a', 950]] }),
			month('2025-03', { busiest: [['a', 1000]] })
		])!;
		expect(r.busiestStation?.[0]).toBe('a');
	});
	it('reads the real record', () => {
		let file: { months: MonthRecord[] };
		try {
			file = JSON.parse(readFileSync('static/data/history/months.json', 'utf8'));
		} catch {
			return;
		}
		const r = recordTotals(file.months)!;
		console.log(JSON.stringify({ ...r, best: [r.best?.month, r.best?.share], worst: [r.worst?.month, r.worst?.share], busiestMonth: [r.busiestMonth?.month, Math.round(r.busiestMonth!.trips / r.busiestMonth!.days)] }));
		expect(r.months).toBeGreaterThan(0);
	});
});
