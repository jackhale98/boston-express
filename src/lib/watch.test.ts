import { describe, expect, it } from 'vitest';
import { problems, type Seen } from '../../scripts/audit/watch-check.ts';

const NOON = Date.parse('2026-12-24T12:00:00-05:00');
const MIN = 60_000;
/** The live game on an ordinary day, as /health gives it, with whatever a case changes. */
function seen(change: (s: any) => void = () => {}, now = NOON): Seen {
	const s = {
		now,
		site: true,
		health: {
			lastRun: now - 5000,
			at: now - 5000,
			alertsAt: now - 30_000,
			vehicles: 260,
			predictions: { vehicles: 117 },
			writes: { failed: 0 },
			dataError: '',
			stats: { error: '' },
			nyc: { at: now - 15_000, alertsAt: now - 30_000, vehicles: 800, railroads: { lirr: 53, metroNorth: 40 }, buses: { asked: true, buses: 300 }, ferries: { NF: { source: 'live' }, SF: { source: 'timetable' } } }
		},
		dates: { boston: ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'], nyc: ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'] },
		almanac: '2026-12-22',
		runs: ['Deploy', 'City networks', 'Refresh Almanac data'].map((workflow) => ({ workflow, conclusion: 'success', at: now - 20 * 60 * MIN }))
	};
	change(s);
	return s as Seen;
}
const ids = (change?: (s: any) => void, now?: number) => problems(seen(change, now)).map((p) => p.id);

describe('the live watch', () => {
	it('says nothing on an ordinary day', () => expect(ids()).toEqual([]));

	it.each<[string, (s: any) => void, string]>([
		['the site is down', (s) => (s.site = false), 'site'],
		['the server is down', (s) => (s.health = null), 'server'],
		['the game has stopped', (s) => (s.health.lastRun -= 10 * MIN), 'tick'],
		['Boston’s feed has stopped', (s) => (s.health.at -= 15 * MIN), 'boston-feed'],
		['Boston has no trains by day', (s) => (s.health.vehicles = 0), 'boston-feed'],
		['New York’s feed has stopped', (s) => (s.health.nyc.at -= 15 * MIN), 'nyc-feed'],
		['a railroad has gone', (s) => (s.health.nyc.railroads.metroNorth = 0), 'nyc-mnr'],
		['the buses have gone', (s) => (s.health.nyc.buses.buses = 0), 'nyc-buses'],
		['some of Boston’s lines have had no live data for a while', (s) => Object.assign(s.health, { silent: ['CR-Lowell'], silentSince: NOON - 30 * MIN }), 'boston-silent'],
		['some of New York’s have not', (s) => Object.assign(s.health.nyc, { silent: ['nyc:A'], silentSince: NOON - 30 * MIN }), 'nyc-silent'],
		['the daily copies keep failing', (s) => (s.health.upkeep = { done: {}, failing: { backups: { tries: 3 } } }), 'backups'],
		['a save failed', (s) => (s.health.writes = { failed: 2, failedAt: NOON - MIN }), 'saves'],
		['a timetable is running out', (s) => (s.dates.boston = ['2026-12-22', '2026-12-23', '2026-12-24']), 'dates-boston'],
		['the Almanac is old', (s) => (s.almanac = '2026-12-15'), 'almanac'],
		['a nightly job failed', (s) => (s.runs[1].conclusion = 'failure'), 'run-City networks'],
		['a nightly job has stopped starting', (s) => (s.runs[2].at -= 4 * 86_400_000), 'run-Refresh Almanac data']
	])('notices when %s', (_, change, id) => expect(ids(change)).toEqual([id]));

	it('gives a frozen line, or a copy that failed once, time to come right by itself', () =>
		expect(
			ids((s) => {
				Object.assign(s.health.nyc, { silent: ['nyc:A'], silentSince: NOON - 10 * MIN });
				Object.assign(s.health, { silent: [], silentSince: 0, upkeep: { done: {}, failing: { backups: { tries: 1 } } } });
			})
		).toEqual([]));

	it('isn’t troubled by the small hours, a missed night, or a deploy overtaken by the next', () => {
		const night = Date.parse('2026-12-24T03:00:00-05:00');
		expect(
			ids((s) => {
				s.health.vehicles = 0;
				s.health.predictions.vehicles = 0;
				s.health.nyc.railroads = { lirr: 0, metroNorth: 0 };
				s.health.nyc.ferries.NF.source = 'none';
				s.health.writes = { failed: 2, failedAt: night - 5 * 60 * MIN };
			}, night)
		).toEqual([]);
		expect(ids((s) => (s.dates.nyc = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']))).toEqual([]);
		expect(ids((s) => s.runs.unshift({ workflow: 'Deploy', conclusion: 'cancelled', at: NOON }))).toEqual([]);
		expect(ids((s) => s.runs.unshift({ workflow: 'Deploy', conclusion: 'success', at: NOON }, { workflow: 'Deploy', conclusion: 'failure', at: NOON - MIN }))).toEqual([]);
	});
});
