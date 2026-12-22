import { describe, expect, it } from 'vitest';
import { datesOnly, dayOnly, mergeBooks, type Book } from './book';

const noon = Date.parse('2026-12-18T17:00:00Z');
const at = (iso: string) => dayOnly(Date.parse(iso));

describe('dates in the ticket book', () => {
	it('keep the day in Boston and New York, and drop the time', () => {
		expect(at('2026-12-18T05:00:00Z')).toBe(noon); // midnight there
		expect(at('2026-12-18T15:12:07.123Z')).toBe(noon);
		expect(at('2026-12-19T04:59:59Z')).toBe(noon); // a minute to midnight
		expect(at('2026-12-19T05:00:00Z')).toBe(noon + 86_400_000);
		// In summer time too.
		expect(at('2026-07-04T03:59:00Z')).toBe(Date.parse('2026-07-03T17:00:00Z'));
		expect(at('2026-07-04T04:00:00Z')).toBe(Date.parse('2026-07-04T17:00:00Z'));
	});

	it('stay put once dated', () => {
		for (const iso of ['2026-03-08T07:00:00Z', '2026-11-01T06:00:00Z', '2026-12-31T23:59:00Z']) expect(at(new Date(at(iso)).toISOString())).toBe(at(iso));
	});

	it('are put on a book from before, whatever state it is in', () => {
		const old = { a: { station: 'a', firstAt: noon + 5000, visits: 2, trains: [{ label: '1501', routeId: 'Red', at: noon + 9000 }] }, b: null, c: { station: 'c', firstAt: noon } } as unknown as Book;
		expect(datesOnly(old)).toEqual({
			a: { station: 'a', firstAt: noon, visits: 2, trains: [{ label: '1501', routeId: 'Red', at: noon }] },
			c: { station: 'c', firstAt: noon, visits: 1, trains: [] }
		});
		expect(datesOnly(null)).toEqual({});
	});
});

describe('merging books', () => {
	const book = (trains: [string, number][], firstAt = noon, visits = 1): Book => ({ a: { station: 'a', firstAt, visits, trains: trains.map(([label, t]) => ({ label, routeId: 'Red', at: t })) } });

	it('counts one train on one day once, however many devices and times it comes back', () => {
		const phone = book([['1501', noon]]);
		const old = book([['1501', noon - 3_600_000]]); // the same ride, from an app that still sent the time
		const twice = mergeBooks(mergeBooks(phone, old), old);
		expect(twice.a.trains).toEqual([{ label: '1501', routeId: 'Red', at: noon }]);
	});

	it('keeps the first day, the most visits and the latest trains', () => {
		const m = mergeBooks(book([['1', noon]], noon, 3), book([['2', noon + 86_400_000]], noon - 86_400_000, 2));
		expect(m.a).toMatchObject({ firstAt: noon - 86_400_000, visits: 3 });
		expect(m.a.trains.map((t) => t.label)).toEqual(['2', '1']);
	});
});
