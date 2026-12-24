import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bandAt, BANDS, clearSchedules, type Schedule, useSchedule, zoneOf } from '../schedule';
import { CITIES } from './meta';
import { conditions } from './meta';

const schedule = (city: string) => JSON.parse(readFileSync(new URL(`../../../static/data/cities/${city}/schedule.json`, import.meta.url), 'utf8')) as Schedule;
const at = (day: string) => Date.parse(`${day}T08:30:00-05:00`);
const rush = (day: string, city: string) => conditions(at(day), [], CITIES[city].timezone).some((c) => c.id === 'rush');

describe('each city keeps its own holidays', () => {
	afterEach(() => clearSchedules());

	it('no two cities share a zone name, which keeps their holidays apart', () => {
		const zones = Object.values(CITIES).map((c) => c.timezone);
		expect(new Set(zones).size).toBe(zones.length);
	});

	// Martin Luther King Day: New York runs Saturday's trains, Boston's subway a weekday's. The server holds both
	// cities at once and a phone may hold either or both, so the order they load in must not matter.
	it.each([[['boston', 'nyc']], [['nyc', 'boston']]])('reads one city by its own list with both loaded (%j)', (order) => {
		for (const c of order) useSchedule({ ...schedule(c), days: c === 'nyc' ? { '2027-01-18': 'saturday' } : { '2027-02-15': 'saturday' } });
		expect(rush('2027-01-18', 'boston')).toBe(true);
		expect(rush('2027-01-18', 'nyc')).toBe(false);
		expect(rush('2027-02-15', 'boston')).toBe(false);
		expect(rush('2027-02-15', 'nyc')).toBe(true);
		expect(BANDS[bandAt(at('2027-01-18'), zoneOf('Red'))].day).toBe('weekday');
		expect(BANDS[bandAt(at('2027-01-18'), zoneOf('nyc:1'))].day).toBe('saturday');
	});

	it('forgets a holiday its new timetable no longer has', () => {
		useSchedule({ ...schedule('boston'), days: { '2027-01-18': 'saturday' } });
		useSchedule({ ...schedule('boston'), days: {} });
		expect(rush('2027-01-18', 'boston')).toBe(true);
	});
});
