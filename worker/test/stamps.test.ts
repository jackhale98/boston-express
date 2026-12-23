import { describe, expect, it } from 'vitest';
import type { Network } from '../../src/lib/netbuild';
import { capBook, cleanBook, MAX_BOOK_TRAINS, MAX_STAMPS, MAX_TRAINS_PER_STAMP, mergeStamps, stampableStations } from '../src/stamps';
import { makeDispatcher } from './support/harness';

/** Noon in Boston: what any moment of that day is kept as. */
const T = Date.parse('2026-12-18T17:00:00Z');
const DAY = 86_400_000;
const net = (stations: [string, string[]][], routes: [string, string][]) =>
	({
		routes: routes.map(([id, mode]) => ({ id, mode })),
		stations: Object.fromEntries(stations.map(([id, r]) => [id, { id, name: id, lat: 0, lon: 0, routes: r }]))
	}) as unknown as Network;
const boston = net(
	[
		['place-pktrm', ['Red', 'Green-B']],
		['place-sstat', ['Red', 'CR-Worcester']],
		['Boat-Hingham', ['Boat-F1']],
		['1234', ['39']],
		['place-crtst', ['741']],
		['17091', ['741']],
		['place-wtrsq', ['39']]
	],
	[
		['Red', 'subway'],
		['Green-B', 'light'],
		['CR-Worcester', 'commuter'],
		['Boat-F1', 'ferry'],
		['39', 'bus'],
		['741', 'bus']
	]
);
const known = (id: string) => stampableStations(boston).has(id);
const stamp = (station: string, over: Record<string, unknown> = {}) => ({ station, firstAt: T, visits: 1, trains: [], ...over });

describe('ticket book from a device', () => {
	it('takes stations on a railway, a ferry or the Silver Line, not bus stops or made-up ids', () => {
		expect([...stampableStations(boston)].sort()).toEqual(['Boat-Hingham', 'place-crtst', 'place-pktrm', 'place-sstat']);
		const book = cleanBook({ 'place-pktrm': stamp('place-pktrm'), '1234': stamp('1234'), 'place-fake': stamp('place-fake'), 'Boat-Hingham': stamp('Boat-Hingham') }, known, true);
		expect(Object.keys(book).sort()).toEqual(['Boat-Hingham', 'place-pktrm']);
	});

	it('drops malformed entries and trains, and keeps the app shape', () => {
		const book = cleanBook(
			{
				'place-pktrm': stamp('place-pktrm', {
					visits: 3.7,
					extra: 'x'.repeat(10_000),
					trains: [{ label: '1501', routeId: 'Red', at: T }, { label: 7, routeId: 'Red', at: T }, { label: '1502', routeId: 'Red', at: 'soon' }, null, { label: 'x'.repeat(500), routeId: 'Red', at: T }]
				}),
				'place-sstat': stamp('place-pktrm'), // names another station
				'Boat-Hingham': { station: 'Boat-Hingham', firstAt: 'yesterday' }
			},
			known,
			true
		);
		expect(book).toEqual({ 'place-pktrm': { station: 'place-pktrm', firstAt: T, visits: 3, trains: [{ label: '1501', routeId: 'Red', at: T }] } });
		for (const bad of [null, 'book', 42, [stamp('place-pktrm')]]) expect(cleanBook(bad, known, true)).toEqual({});
	});

	it('keeps the latest 20 trains per station, and visits in range', () => {
		const trains = Array.from({ length: 50 }, (_, i) => ({ label: String(i), routeId: 'Red', at: T + i * 1000 }));
		const book = cleanBook({ 'place-pktrm': stamp('place-pktrm', { trains, visits: 1e12 }) }, known, true);
		expect(book['place-pktrm'].trains).toHaveLength(MAX_TRAINS_PER_STAMP);
		expect(book['place-pktrm'].trains[0].label).toBe('49');
		expect(book['place-pktrm'].visits).toBe(100_000);
	});

	it('keeps the day of a visit, never the time', () => {
		const late = Date.parse('2026-12-19T04:50:00Z'); // 11:50 pm on the 18th in Boston
		const book = cleanBook({ 'place-pktrm': stamp('place-pktrm', { firstAt: late, trains: [{ label: '1501', routeId: 'Red', at: T - 5 * 3_600_000 }] }) }, known, true);
		expect(book['place-pktrm']).toMatchObject({ firstAt: T, trains: [{ at: T }] });
	});

	it('refuses a book with more stations than there are', () => {
		const huge = Object.fromEntries(Array.from({ length: MAX_STAMPS + 1 }, (_, i) => [`s${i}`, stamp(`s${i}`)]));
		expect(cleanBook(huge, () => true, true)).toEqual({});
	});

	it('caps the trains across the whole book, oldest first', () => {
		const book = Object.fromEntries(
			Array.from({ length: 300 }, (_, s) => [`s${s}`, { station: `s${s}`, firstAt: T, visits: 1, trains: Array.from({ length: 20 }, (_, i) => ({ label: `${s}-${i}`, routeId: 'Red', at: T + s * 100 + i })) }])
		);
		const capped = capBook(book);
		const all = Object.values(capped).flatMap((x) => x.trains);
		expect(all).toHaveLength(MAX_BOOK_TRAINS);
		expect(Math.min(...all.map((t) => t.at))).toBeGreaterThan(T + 49 * 100);
		expect(Object.keys(capped)).toHaveLength(300);
	});
});

describe('merging stamps', () => {
	it('keeps the union and the merge rules, dropping only what is not a station', () => {
		const have = { stamps: ['place-pktrm'], book: { 'place-pktrm': stamp('place-pktrm', { visits: 4, trains: [{ label: '1501', routeId: 'Red', at: T }] }) } };
		const sent = {
			stamps: ['place-pktrm', 'place-sstat', 'place-fake', 42, '1234'],
			book: { 'place-pktrm': stamp('place-pktrm', { firstAt: T - DAY - 1000, visits: 2, trains: [{ label: '1600', routeId: 'Red', at: T + DAY + 5 }] }), 'place-fake': stamp('place-fake') }
		};
		const out = mergeStamps(have, sent, known);
		expect(out.stamps.sort()).toEqual(['place-pktrm', 'place-sstat']);
		expect(out.book['place-pktrm']).toEqual({ station: 'place-pktrm', firstAt: T - DAY, visits: 4, trains: [{ label: '1600', routeId: 'Red', at: T + DAY }, { label: '1501', routeId: 'Red', at: T }] });
		expect(out.book['place-fake']).toBeUndefined();
	});

	it("never drops a stamp the company already holds, even if its station leaves the network", () => {
		const have = { stamps: ['place-gone'], book: { 'place-gone': stamp('place-gone') } };
		const out = mergeStamps(have, { stamps: ['place-gone2'], book: { 'place-gone2': stamp('place-gone2') } }, known);
		expect(out.stamps).toEqual(['place-gone']);
		expect(Object.keys(out.book)).toEqual(['place-gone']);
	});

	it("keeps the company's own stamps while their city's network loads, but takes nothing new unchecked", () => {
		const loading = () => null;
		const out = mergeStamps({ stamps: ['nyc:101'], book: { 'nyc:101': stamp('nyc:101') } }, { stamps: ['nyc:103'], book: { 'nyc:103': stamp('nyc:103') } }, loading);
		expect(out.stamps).toEqual(['nyc:101']);
		expect(Object.keys(out.book)).toEqual(['nyc:101']);
	});
});

describe('the Dispatcher', () => {
	it('checks stamps against each city by its prefix', () => {
		const { priv } = makeDispatcher();
		priv.net = boston;
		priv.nyc.net = net([['nyc:101', ['nyc:1']]], [['nyc:1', 'subway']]);
		expect(priv.stampable('place-pktrm')).toBe(true);
		expect(priv.stampable('1234')).toBe(false);
		expect(priv.stampable('nyc:101')).toBe(true);
		expect(priv.stampable('nyc:999')).toBe(false);
		expect(priv.stampable('paris:louvre')).toBe(false);
		priv.nyc.net = null;
		expect(priv.stampable('nyc:101')).toBeNull();
		const out = priv.stampsFrom(null, { stamps: ['place-pktrm', 'nyc:101', 'nowhere'], book: { 'place-sstat': stamp('place-sstat') } });
		expect(out.stamps.sort()).toEqual(['place-pktrm', 'place-sstat']);
	});
});
