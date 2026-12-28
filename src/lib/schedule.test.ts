import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { bandAt, BANDS, clearSchedules, headway, hoursOf, MIDDAY, nextTrain, runMinutes, running, type Schedule, serviceByHour, serviceSpan, timetableAt, useSchedule } from './schedule';
import { conditions } from './game/meta';
import { serviceWords } from './servicehours';

// A small made-up feed (scripts/cities/fixtures/gtfs-mini): the Red Line A-B-C every 6 minutes on weekdays
// (12 after 10 pm, 10 on Saturdays), 10% slower in the morning rush; a frequent bus every 15 minutes on
// weekdays; and a local bus the game leaves out.
const built = JSON.parse(
	execFileSync('node', ['scripts/cities/schedule.ts', 'boston', 'scripts/cities/fixtures/gtfs-mini:mbta'], { encoding: 'utf8', env: { ...process.env, SCHEDULE_TODAY: '2026-12-14' } })
) as Schedule;
const at = (iso: string) => Date.parse(iso); // Eastern times below are written with their offset

afterEach(() => clearSchedules());

describe('the real timetable', () => {
	it('is read from the feed: run times, how often each line comes, first and last trains', () => {
		expect(Object.keys(built.r).sort()).toEqual(['77', 'CR-Test', 'Red']); // the local bus is left out
		const red = built.r.Red.d['0'];
		expect(red.c[0]).toMatchObject({ s: ['place-a', 'place-b', 'place-c'], t: [0, 180, 420] });
		expect(red.h['place-a']).toEqual([6, 6, 6, 6, 6, 12, 10, 15, 0, 0]);
		expect(built.r.Red.pace[1]).toBe(1.1); // the morning rush runs slower
		expect(red.e['place-a'].slice(0, 2)).toEqual([300, 1464]); // 5:00 am to 12:24 am
		expect(red.h['place-c']).toBeUndefined(); // nothing leaves from the end of the line
	});

	it('goes on as in its last weeks when a feed ends before the next one is out', () => {
		// The same feed cut off after Friday 25 December, a holiday on Saturday service, and read as of Thursday the 31st.
		const dir = mkdtempSync(join(tmpdir(), 'gtfs-ended-'));
		try {
			cpSync('scripts/cities/fixtures/gtfs-mini', dir, { recursive: true });
			writeFileSync(join(dir, 'calendar.txt'), readFileSync(join(dir, 'calendar.txt'), 'utf8').replaceAll('20991231', '20261225'));
			const ended = JSON.parse(
				execFileSync('node', ['scripts/cities/schedule.ts', 'boston', `${dir}:mbta`], { encoding: 'utf8', env: { ...process.env, SCHEDULE_TODAY: '2026-12-31' } })
			) as Schedule;
			// Weekdays and Saturdays are all still there, and the file says which real days they were read from.
			expect(ended.r.Red.d['0'].h).toEqual(built.r.Red.d['0'].h);
			expect(ended.dates.mbta).toEqual({ weekday: '2026-12-24', saturday: '2026-12-12' });
			// So are the next days' own trains: Friday 1 January by the last ordinary Friday, not by Christmas.
			const trains = (day: string) => Object.values(ended.r.Red.d).flatMap((d) => d.c).reduce((n, c) => n + (c.y?.[day]?.length ?? 0), 0);
			expect(trains('2027-01-01')).toBeGreaterThanOrEqual(trains('2026-12-31'));
			expect(trains('2026-12-31')).toBeGreaterThan(0);
			expect(trains('2027-01-02')).toBeGreaterThan(0);
			// It says nothing about holidays after its end.
			expect(Object.keys(ended.days ?? {}).filter((d) => d > '2026-12-25')).toEqual([]);
		} finally {
			rmSync(dir, { recursive: true });
		}
	});

	it('times the next few real dates by their own trains', () => {
		expect(built.on).toEqual(['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']);
		useSchedule(built);
		// Monday the 14th has an extra late train (1:40 am) that no usual weekday runs: that night runs later.
		expect(running('Red', 'place-a', 'place-c', at('2026-12-15T01:30:00-05:00'))?.open).toBe(true);
		expect(running('Red', 'place-a', 'place-c', at('2026-12-16T01:30:00-05:00'))?.open).toBe(false);
		// The day's own trains set how often it comes: every 6 minutes at midday, none left after the last.
		expect(headway('Red', 'place-a', 'place-b', MIDDAY, at('2026-12-14T12:00:00-05:00'))).toBe(6);
		expect(headway('Red', 'place-a', 'place-b', MIDDAY, at('2026-12-17T03:00:00-05:00'))).toBe(0);
		// The 13th is a Sunday, with no trains in this feed: closed, until Monday's first.
		const sun = running('Red', 'place-a', 'place-c', at('2026-12-13T12:00:00-05:00'));
		expect(sun?.open).toBe(false);
		expect(new Date((sun as { resumes: number }).resumes).toISOString()).toBe('2026-12-14T10:00:00.000Z');
	});

	it('knows Fridays run later into the night than other weekdays', () => {
		// The feed's one Friday-only train leaves A at 1:20 am; other weekdays end at 12:24 am.
		expect(built.r.Red.d['0'].e['place-a']).toEqual([300, 1464, 300, 1470, -1, -1, 300, 1520]);
		useSchedule(built);
		expect(running('Red', 'place-a', 'place-c', at('2026-12-19T01:00:00-05:00'))?.open).toBe(true); // Friday night
		expect(running('Red', 'place-a', 'place-c', at('2026-12-18T01:00:00-05:00'))?.open).toBe(false); // Thursday night
	});

	it('reads each line from a day of its usual service, and knows the holidays', () => {
		// The 19th is a diverted Saturday (only A to B): the next Saturday is read instead.
		expect(built.dates.mbta.saturday).toBe('2026-12-26');
		expect(built.r.Red.d['0'].h['place-b'][BANDS.findIndex((b) => b.id === 'saturday')]).toBe(10);
		// Christmas runs the Saturday timetable.
		expect(built.days?.['2026-12-25']).toBe('saturday');
		useSchedule(built);
		expect(BANDS[bandAt(at('2026-12-25T12:00:00-05:00'))].id).toBe('saturday');
		expect(BANDS[bandAt(at('2026-12-24T12:00:00-05:00'))].id).toBe('weekday midday');
		// 2 to 4 am is still the night before.
		expect(BANDS[bandAt(at('2026-12-19T03:00:00-05:00'))].id).toBe('weekday night');
	});

	it('never makes a rush hour of a holiday every agency runs Sunday service on, whatever the timetable says', () => {
		clearSchedules();
		const kind = (day: string) => BANDS[bandAt(at(`${day}T12:00:00-05:00`))].id;
		for (const day of ['2026-12-25', '2027-01-01', '2027-05-31', '2026-05-25', '2026-07-04', '2026-09-07', '2027-09-06', '2026-11-26', '2027-11-25'])
			expect(kind(day), day).toBe('sunday');
		// The days either side, and the Mondays and Thursdays that only look like them.
		for (const day of ['2026-12-24', '2026-12-31', '2027-05-24', '2027-09-13', '2026-11-19', '2027-01-18']) expect(kind(day), day).toBe('weekday midday');
		expect(conditions(at('2026-12-25T08:30:00-05:00')).map((c) => c.id)).toEqual([]);
		expect(conditions(at('2026-12-24T08:30:00-05:00')).map((c) => c.id)).toEqual(['rush']);
	});

	it('times runs and waits by the band of the week', () => {
		useSchedule(built);
		expect(runMinutes('Red', 'place-a', 'place-c')).toBe(7);
		expect(runMinutes('Red', 'place-a', 'place-c', 1)).toBeCloseTo(7.7);
		expect(runMinutes('Red', 'place-c', 'place-a')).toBeNull(); // not listed that way
		expect(headway('Red', 'place-a', 'place-b', MIDDAY)).toBe(6);
		expect(headway('Red', 'place-a', 'place-b', BANDS.findIndex((b) => b.id === 'sunday'))).toBe(0); // no Sunday service
		expect(headway('Green-B', 'x', 'y', MIDDAY)).toBeNull();
	});

	it('knows which band a moment is in, the small hours counting as the night before', () => {
		expect(BANDS[bandAt(at('2026-12-16T08:00:00-05:00'))].id).toBe('weekday morning rush'); // a Wednesday
		expect(BANDS[bandAt(at('2026-12-16T12:00:00-05:00'))].id).toBe('weekday midday');
		expect(BANDS[bandAt(at('2026-12-19T01:30:00-05:00'))].id).toBe('weekday night'); // Friday night, after midnight
		expect(BANDS[bandAt(at('2026-12-19T14:00:00-05:00'))].id).toBe('saturday');
		expect(BANDS[bandAt(at('2026-12-21T00:30:00-05:00'))].id).toBe('sunday night');
	});

	it('gives the first and last departures of the service day', () => {
		useSchedule(built);
		const span = serviceSpan('Red', 'place-a', 'place-b', at('2026-12-16T23:00:00-05:00'))!;
		expect(new Date(span.last).toISOString()).toBe('2026-12-17T05:24:00.000Z'); // 12:24 am Eastern
		expect(serviceSpan('Red', 'place-a', 'place-b', at('2026-12-20T12:00:00-05:00'))).toBeNull(); // Sunday: none
	});

	it('keeps a railroad train by train: the wait is until the next one, the ride its own time', () => {
		useSchedule(built);
		const t = nextTrain('CR-Test', 'place-x', 'place-y', at('2026-12-16T07:00:00-05:00'))!;
		expect(new Date(t.dep).toISOString()).toBe('2026-12-16T12:15:00.000Z'); // the 7:15
		expect((t.arr - t.dep) / 60_000).toBe(25);
		// After the last train, the first of the next service day: Saturday's 10:00.
		const late = nextTrain('CR-Test', 'place-x', 'place-y', at('2026-12-19T00:30:00-05:00'))!; // Friday night
		expect(new Date(late.dep).toISOString()).toBe('2026-12-19T15:00:00.000Z');
		// The 11:50 pm still counts from 11:40.
		expect(new Date(nextTrain('CR-Test', 'place-x', 'place-y', at('2026-12-16T23:40:00-05:00'))!.dep).toISOString()).toBe('2026-12-17T04:50:00.000Z');
		expect(nextTrain('Red', 'place-a', 'place-b', at('2026-12-16T07:00:00-05:00'))).toBeNull(); // the subway comes every few minutes
	});

	it('lists a station\'s departures from the timetable alone, for when nothing live can be had', () => {
		useSchedule(built);
		// The railroad train by train, within the window asked about.
		const from = at('2026-12-16T07:00:00-05:00');
		const cr = timetableAt('CR-Test', 'place-x', from, from + 3 * 3600_000);
		expect(cr).toHaveLength(1);
		expect(cr[0].every).toBeNull();
		expect(new Date(cr[0].deps[0]).toISOString()).toBe('2026-12-16T12:15:00.000Z'); // the 7:15
		expect(cr[0].deps.every((d) => d >= from && d <= from + 3 * 3600_000)).toBe(true);
		// The subway as how often it comes, and until when; nothing from the end of the line.
		const noon = at('2026-12-16T12:00:00-05:00');
		const red = timetableAt('Red', 'place-a', noon, noon + 3 * 3600_000);
		expect(red).toMatchObject([{ dir: 0, to: 'place-c', every: 6, deps: [] }]);
		expect(new Date(red[0].last!).toISOString()).toBe('2026-12-17T05:24:00.000Z');
		expect(timetableAt('Red', 'place-c', noon, noon + 3600_000).filter((r) => r.dir === 0)).toEqual([]);
		// Sunday, when this Red Line doesn't run: when it starts again.
		const sun = timetableAt('Red', 'place-a', at('2026-12-20T12:00:00-05:00'), at('2026-12-20T15:00:00-05:00'));
		expect(sun[0].every).toBe(0);
		expect(new Date(sun[0].resumes!).toISOString()).toBe('2026-12-21T10:00:00.000Z');
	});

	it("counts only a branch's own trains in the wait for it", () => {
		useSchedule({
			...built,
			r: {
				Fork: {
					pace: [],
					d: {
						'0': {
							c: [
								{ s: ['t', 'j', 'ash'], t: [0, 60, 120], w: 30 },
								{ s: ['t', 'j', 'brn'], t: [0, 60, 180], w: 10 }
							],
							h: { t: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3] },
							e: {}
						}
					}
				}
			}
		});
		expect(headway('Fork', 't', 'j', MIDDAY)).toBe(3); // every train
		expect(headway('Fork', 't', 'ash', MIDDAY)).toBe(4); // three in four
		expect(headway('Fork', 't', 'brn', MIDDAY)).toBe(12); // one in four
	});

	it('names bus stops by the station the network snaps them to', () => {
		const stop = '9001';
		const bus = { ...built, r: { Bus: { pace: [], d: { '0': { c: [{ s: [stop, 'p2', 'place-b'], t: [0, 60, 300] }], h: { [stop]: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10] }, e: { [stop]: [300, 1400, -1, -1, -1, -1] } } } } } } as Schedule;
		useSchedule(bus, { [stop]: 'place-a', 'place-b': 'place-b' });
		expect(runMinutes('Bus', 'place-a', 'place-b')).toBe(5);
		expect(headway('Bus', 'place-a', 'place-b', MIDDAY)).toBe(10);
		expect(runMinutes('Bus', stop, 'place-b')).toBeNull(); // by its own id it is no longer a station
	});
});

// The lookups are remembered (by minute, by calendar day, by timetable) so a trip can be played out thousands of times
// a card: the answers must be exactly what working them out afresh gives, in any order, and new as soon as the
// timetables change.
describe('the remembered lookups', () => {
	// Every 37 minutes and some seconds across a week that has real dates, a Friday night and a Sunday.
	const moments = Array.from({ length: 300 }, (_, k) => at('2026-12-12T00:00:00-05:00') + k * (37 * 60_000 + 13_457));
	const ask = (t: number) => ({
		band: bandAt(t),
		red: running('Red', 'place-a', 'place-c', t),
		span: serviceSpan('Red', 'place-a', 'place-b', t),
		redEvery: headway('Red', 'place-a', 'place-b', bandAt(t), t),
		redBand: headway('Red', 'place-a', 'place-b', bandAt(t)),
		bus: headway('77', 's1', 's2', bandAt(t), t),
		busRuns: running('77', 's1', 's2', t),
		cr: nextTrain('CR-Test', 'place-x', 'place-y', t),
		crRuns: running('CR-Test', 'place-x', 'place-y', t)
	});

	it('answer as if worked out afresh, whatever was asked before', () => {
		// Afresh: the timetable loaded again before each question, which forgets everything remembered.
		const fresh = moments.map((t) => {
			clearSchedules();
			useSchedule(built);
			return ask(t);
		});
		clearSchedules();
		useSchedule(built);
		expect(moments.map(ask)).toEqual(fresh);
		// Backwards, and again with everything remembered, and a second into the same minutes.
		expect([...moments].reverse().map(ask).reverse()).toEqual(fresh);
		expect(moments.map(ask)).toEqual(fresh);
		clearSchedules();
		useSchedule(built);
		const later = moments.map((t) => t + 1000);
		const afresh = later.map((t) => {
			clearSchedules();
			useSchedule(built);
			return ask(t);
		});
		clearSchedules();
		useSchedule(built);
		moments.forEach(ask);
		expect(later.map(ask)).toEqual(afresh);
	});

	it('read the trains of a stopping order in the order listed, as ever', () => {
		// Listed in order, the next is found by halving; a list out of order is read from the start, as before.
		const railroad = (x: number[]) =>
			({ ...built, on: undefined, r: { Rail: { pace: [], d: { '0': { c: [{ s: ['p', 'q'], t: [0, 1200], x: [x, [], []] }], h: {}, e: {} } } } } }) as Schedule;
		const wed = (hhmm: string) => at(`2026-12-16T${hhmm}:00-05:00`);
		useSchedule(railroad([470, 530, 600]));
		expect(nextTrain('Rail', 'p', 'q', wed('07:40'))!.dep).toBe(wed('07:50'));
		expect(nextTrain('Rail', 'p', 'q', wed('08:51'))!.dep).toBe(wed('10:00'));
		expect(nextTrain('Rail', 'p', 'q', wed('07:50'))!.dep).toBe(wed('07:50'));
		useSchedule(railroad([530, 470, 600]));
		expect(nextTrain('Rail', 'p', 'q', wed('07:40'))!.dep).toBe(wed('08:50'));
	});

	it('count a line’s departures from a station by the hour, each way, with the first and last', () => {
		useSchedule(built);
		// A listed Monday, train by train: every 6 minutes at noon, and the extra late train at 1:40 am.
		const listed = serviceByHour('Red', 'place-a', at('2026-12-14T12:00:00-05:00'))![0];
		expect(listed.counts[12]).toBe(10);
		expect(listed.counts[3]).toBe(0);
		expect([listed.first, listed.last]).toEqual([300, 1540]);
		// A Wednesday far off, from how often they come: 5:00 am to 12:24 am.
		const usual = serviceByHour('Red', 'place-a', at('2027-02-03T12:00:00-05:00'))![0];
		expect(usual.counts[12]).toBe(10);
		expect(usual.counts[23]).toBe(5);
		expect([usual.first, usual.last]).toEqual([300, 1464]);
		expect(usual.at).toEqual([]); // no times to quote
		expect(serviceByHour('Red', 'place-c', at('2026-12-14T12:00:00-05:00'))![0].first).toBe(-1); // the end of the line
		expect(serviceByHour('Blue', 'place-a', at('2026-12-14T12:00:00-05:00'))).toBeNull();
		// The two ways are told apart.
		expect(hoursOf([[0, 600], [1, 725], [1, 710]]).map((d) => [d.first, d.last, d.counts[12]])).toEqual([[600, 600, 0], [710, 725, 1]]);
	});

	it('say an hour of it in words', () => {
		const every = (gap: number, from: number, to: number) => hoursOf(Array.from({ length: Math.floor((to - from) / gap) + 1 }, (_, i) => [0, from + i * gap] as [number, number]))[0];
		const day = every(6, 300, 1464);
		expect(serviceWords(day, 5).text).toBe('from 5:00 am');
		expect(serviceWords(day, 12).text).toBe('every 6 min');
		expect(serviceWords(day, 0).text).toBe('until 12:24 am');
		expect(serviceWords(day, 2).text).toBe('done for today');
		// A line that never stops has no first or last.
		const night = every(20, 240, 1679);
		expect(serviceWords(night, 4).text).toBe('every 20 min');
		expect(serviceWords(night, 3).text).toBe('every 20 min');
		// One or two an hour, by the clock; between trains, the next.
		expect(serviceWords(every(60, 330, 1300), 12).text).toBe('12:30 pm');
		expect(serviceWords(every(30, 324, 1300), 12).text).toBe('12:24, 12:54');
		expect(serviceWords(every(180, 310, 1300), 12).text).toBe('next 2:10 pm');
	});

	it('are forgotten when a new timetable comes in', () => {
		useSchedule(built);
		const noon = at('2026-12-16T12:00:00-05:00');
		expect(headway('Red', 'place-a', 'place-b', MIDDAY)).toBe(6);
		expect(headway('Red', 'place-a', 'place-b', MIDDAY, noon)).toBe(6);
		expect(running('Red', 'place-a', 'place-c', at('2026-12-16T01:30:00-05:00'))?.open).toBe(false);
		// The same lines, every 9 minutes, all night, no real dates.
		const red = built.r.Red.d['0'];
		const next = {
			...built,
			on: undefined,
			r: { ...built.r, Red: { ...built.r.Red, d: { ...built.r.Red.d, '0': { ...red, h: { ...red.h, 'place-a': red.h['place-a'].map(() => 9) }, e: { ...red.e, 'place-a': [0, 1440, 0, 1440, 0, 1440] } } } } }
		} as Schedule;
		useSchedule(next);
		expect(headway('Red', 'place-a', 'place-b', MIDDAY)).toBe(9);
		expect(headway('Red', 'place-a', 'place-b', MIDDAY, noon)).toBe(9);
		expect(running('Red', 'place-a', 'place-c', at('2026-12-16T01:30:00-05:00'))?.open).toBe(true);
		// And the holidays with it: Christmas is a Saturday's timetable only once a schedule says so.
		clearSchedules();
		expect(BANDS[bandAt(at('2026-12-25T12:00:00-05:00'))].id).toBe('sunday');
		useSchedule(built);
		expect(BANDS[bandAt(at('2026-12-25T12:00:00-05:00'))].id).toBe('saturday');
	});
});
