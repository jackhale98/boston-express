import { describe, expect, it } from 'vitest';
import { checkData, type CityData } from '../../scripts/audit/data-check.ts';

const TODAY = '2026-12-24';
/** A small New York: eight subway lines, both railroads, two ferries, a bus. */
function city(o: { without?: RegExp; trips?: Record<string, number>; on?: string[]; weekday?: string; noStation?: string } = {}): CityData {
	const lines = [
		...['1', '2', '3', '4', 'A', 'C', 'E', 'G'].map((n) => ({ id: `nyc:${n}`, name: n, mode: 'subway', trips: 300 })),
		...['LI1', 'LI2', 'LI3'].map((n) => ({ id: `nyc:CR-${n}`, name: n, mode: 'commuter', trips: 200 })),
		{ id: 'nyc:CR-MN1', name: 'Hudson', mode: 'commuter', trips: 400 },
		{ id: 'nyc:NF-ER', name: 'East River', mode: 'ferry', trips: 120 },
		{ id: 'nyc:SF-SIF', name: 'Staten Island Ferry', mode: 'ferry', trips: 110 },
		{ id: 'nyc:B-M15', name: 'M15', mode: 'bus', trips: 500 }
	].filter((l) => !o.without?.test(l.id));
	const stations = Object.fromEntries(lines.flatMap((l) => [`${l.id}-a`, `${l.id}-b`]).map((id) => [id, { id, name: id }]));
	const patterns = lines.map((l) => ({ routeId: l.id, direction: 0, stops: [`${l.id}-a`, `${l.id}-b`] }));
	if (o.noStation) delete stations[o.noStation];
	return {
		network: { routes: lines, stations, patterns },
		schedule: {
			v: 1,
			city: 'nyc',
			dates: { subway: { weekday: o.weekday ?? TODAY } },
			on: o.on ?? ['2026-12-23', TODAY, '2026-12-25'],
			bands: [],
			r: Object.fromEntries(lines.map((l) => [l.id, { pace: [], d: { '0': { c: [{ s: [], t: [], w: [0, 1, 2].map(() => o.trips?.[l.id] ?? l.trips) }], h: {}, e: {} } } }]))
		}
	} as unknown as CityData;
}
const verdict = (o: Parameters<typeof city>[0]) => checkData(city(), city(o), TODAY);

describe('the check on a night’s files before they are published', () => {
	it('passes an ordinary night, and a first build', () => {
		expect(verdict({})).toEqual({ refuse: [], note: [] });
		expect(checkData(null, city(), TODAY).refuse).toEqual([]);
		expect(verdict({ trips: { 'nyc:1': 270 } })).toEqual({ refuse: [], note: [] });
	});

	it.each([
		['the railroads', /CR-/, /Long Island Rail Road.*gone/],
		['Metro-North, one line of the test city', /CR-MN/, /Metro-North.*gone/],
		['the Staten Island Ferry, which is one line', /SF-/, /Staten Island Ferry.*gone/],
		['a quarter of the subway', /nyc:[12]$/, /2 of the subway's 8 lines/]
	])('refuses a night without %s', (_, without, says) => {
		expect(verdict({ without }).refuse.join('\n')).toMatch(says);
	});

	it('lets one line go, and says so', () => {
		const v = verdict({ without: /nyc:G$/ });
		expect(v.refuse.filter((r) => !/stations/.test(r))).toEqual([]);
		expect(v.note.join()).toMatch(/subway: G gone/);
	});

	it('refuses a timetable cut short or counted twice, but not a winter ferry timetable', () => {
		const subway = (n: number) => Object.fromEntries(['1', '2', '3', '4', 'A', 'C', 'E', 'G'].map((l) => [`nyc:${l}`, n]));
		expect(verdict({ trips: subway(150) }).refuse.join()).toMatch(/subway: 1200 trips on a weekday, 2400 before \(-50%\)/);
		expect(verdict({ trips: subway(600) }).refuse).toHaveLength(3);
		expect(verdict({ trips: { 'nyc:NF-ER': 60 } })).toMatchObject({ refuse: [], note: [expect.stringMatching(/NYC Ferry/), expect.anything(), expect.anything()] });
		expect(verdict({ trips: { 'nyc:NF-ER': 0 } }).refuse).toHaveLength(3);
	});

	it('refuses a timetable that has run out, or that names a station it lacks', () => {
		expect(verdict({ on: ['2026-12-20', '2026-12-21'] }).refuse.join()).toMatch(/no real trains for 2026-12-24/);
		expect(verdict({ weekday: '2026-11-30' }).refuse.join()).toMatch(/has run out/);
		expect(verdict({ noStation: 'nyc:1-a' }).refuse.join()).toMatch(/aren't there/);
		expect(checkData(null, { network: { routes: [], stations: {}, patterns: [] }, schedule: { r: {} } } as unknown as CityData, TODAY).refuse).toHaveLength(1);
	});
});
