import { afterEach, describe, expect, it } from 'vitest';
import { bandAt, BANDS, clearSchedules, DEFAULT_ZONE, setCityZone, useSchedule, zoneOf, zoneOffset, zoneOfCity, type Schedule } from '../schedule';
import { BOSTON } from './city/boston';
import { rushPostedAt, serviceDay } from './contracts';
import { afterNight, clockWords, dayOf, serviceOver } from './engine/clock';
import { bostonClock, conditions } from './meta';
import { rideFor } from './routing';

// A made-up western city: its clock runs three hours behind Boston's.
const LA = 'America/Los_Angeles';
const WEST = { ...BOSTON, id: 'west', timezone: LA };
setCityZone('west', LA);

const band = (t: number, zone?: string) => BANDS[bandAt(t, zone)].id;

describe('each city keeps its own clock', () => {
	// 8 am on a Wednesday in the west is 11 am in Boston.
	const westRush = Date.parse('2026-12-16T08:00:00-08:00');

	it('reads the hour, band and day in the city’s zone', () => {
		expect(bostonClock(westRush).hour).toBe(11);
		expect(bostonClock(westRush, LA).hour).toBe(8);
		expect(band(westRush)).toBe('weekday midday');
		expect(band(westRush, LA)).toBe('weekday morning rush');
		expect(conditions(westRush, [], LA).some((c) => c.id === 'rush')).toBe(true);
		expect(conditions(westRush, []).some((c) => c.id === 'rush')).toBe(false);
		// 2 am in Boston is still the evening before in the west, and the service day turns at 4 am local.
		const t = Date.parse('2026-12-17T02:00:00-05:00');
		expect(dayOf(t)).toBe('2026-12-16');
		expect(dayOf(Date.parse('2026-12-17T05:00:00-05:00'))).toBe('2026-12-17');
		expect(dayOf(Date.parse('2026-12-17T05:00:00-05:00'), LA)).toBe('2026-12-16');
		expect(serviceDay(Date.parse('2026-12-17T05:00:00-05:00'), LA)).toBe('2026-12-16');
		expect(clockWords(westRush, LA)).toBe('8 am');
		expect(clockWords(westRush)).toBe('11 am');
	});

	it('stops and restarts the trains by the city’s night, not Boston’s', () => {
		// 2 am Pacific is 5 am in Boston: Boston's trains are about to start, the west's have stopped.
		const t = Date.parse('2026-12-17T02:00:00-08:00');
		expect(serviceOver(t, BOSTON)).toBe(true);
		expect(serviceOver(t, WEST)).toBe(true);
		const late = Date.parse('2026-12-17T03:00:00-05:00'); // midnight in the west
		expect(serviceOver(late, BOSTON)).toBe(true);
		expect(serviceOver(late, WEST)).toBe(false);
		// Service restarts at 5:30 am local.
		expect(afterNight(t, WEST)).toBe(Date.parse('2026-12-17T05:30:00-08:00'));
	});

	it('posts the rush jobs from 6 am local', () => {
		expect(rushPostedAt('2026-12-16', 0, LA) - rushPostedAt('2026-12-16', 0)).toBe(3 * 3600_000);
		expect(bostonClock(rushPostedAt('2026-12-16', 0, LA), LA).hour).toBe(6);
	});

	describe('a city’s timetable', () => {
		const ones = Array.from({ length: 10 }, () => 1);
		const route = (city: string): Schedule => ({
			v: 1,
			city,
			dates: {},
			bands: [],
			r: {
				[`${city}-A`]: {
					pace: ones.map((x, i) => (i === 1 ? 1.25 : x)),
					d: { '0': { c: [{ s: ['a1', 'a2'], t: [0, 480] }], h: { a1: [6, 3, 4, 3, 6, 10, 8, 12, 15, 20] }, e: { a1: [300, 1470, 360, 1500, 420, 1410] } } }
				}
			}
		});
		afterEach(() => clearSchedules());

		it('is read in its own city’s time', () => {
			useSchedule(route('west'));
			useSchedule(route('boston'));
			expect(zoneOfCity('west')).toBe(LA);
			expect(zoneOfCity(undefined)).toBe(DEFAULT_ZONE);
			expect(zoneOf('west-A')).toBe(LA);
			expect(zoneOf('boston-A')).toBe(DEFAULT_ZONE);
			// The same moment is the west's morning rush (a quarter slower) and Boston's midday.
			expect(rideFor({ routeId: 'west-A', minutes: 8 }, westRush)).toBe(10);
			expect(rideFor({ routeId: 'boston-A', minutes: 8 }, westRush)).toBe(8);
		});
	});
});

describe('a zone’s clock from its offset', () => {
	it('reads the same date and time as asking Intl, across the clock changes, in zones off the hour too', () => {
		const zones = ['America/New_York', 'America/Los_Angeles', 'America/St_Johns', 'Asia/Kolkata', 'Australia/Lord_Howe', 'Europe/London'];
		// Every 7 minutes and 13 seconds through days around this year's and next year's changes.
		const spans = ['2026-03-07', '2026-10-31', '2026-11-01', '2027-03-13', '2027-04-03', '2027-10-02'].map((d) => Date.parse(`${d}T00:00:00Z`));
		for (const zone of zones) {
			const f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
			for (const start of spans)
				for (let at = start; at < start + 3 * 86_400_000; at += 433_000) {
					const p = Object.fromEntries(f.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
					const d = new Date(at + zoneOffset(at, zone));
					expect(d.toISOString().slice(0, 19), `${zone} ${new Date(at).toISOString()}`).toBe(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`);
				}
		}
	});
});
