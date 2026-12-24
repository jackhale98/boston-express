// The charter ladder's slow gates: good days, the Commission's logbook, probation on new cargo, the
// grandfathering of saves from before them, and charters stored by id.
import { afterAll, describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { NEW_YORK } from './city/nyc';
import type { CityPack } from './city/pack';
import { checkUpload, dayOf, ENGINE_VERSION, migrate, newGame, routeOptionsFor, settle, type AlertView, type Contract, type Ctx, type GameState, type LedgerEntry, type Shipment, type VehicleView } from './engine';
import { legBlocked } from './engine/movement';
import { backfill, charterReached, credit, dayNumber, deliveryOf, entriesAhead, logbookFor, recordDelivery, weekdayOf, type Delivery } from './engine/standing';
import { LOGBOOK, PROBATION_DAYS } from './engine/tuning';
import { fixtureNet } from './fixtures';
import { CITIES, chartersTo, heldIndex, reached, tierIn, tierIndex, withTier } from './meta';
import { buildGraph, options } from './routing';
import type { Standing } from './engine/types';

const net = fixtureNet();
const graph = buildGraph(net);
// Tuesday 15 December 2026, 11:00 in Boston.
const T0 = Date.parse('2026-12-15T16:00:00Z');
const min = (m: number) => T0 + m * 60_000;
const ctx = (now = T0, city: CityPack = BOSTON): Ctx => ({ city, net, graph, now });
const veh = (id: string, routeId: string, stop: string, extra: Partial<VehicleView> = {}): VehicleView => ({
	id,
	label: id,
	routeId,
	direction: 0,
	status: 'STOPPED_AT',
	stop,
	prevStop: null,
	headsign: '',
	carriages: [],
	...extra
});
let jobs = 0;
const contract = (over: Partial<Contract> = {}): Contract => ({
	id: `${over.day ?? '2026-12-15'}#${over.kind ?? 'parcels'}${++jobs}`,
	day: '2026-12-15',
	kind: 'parcels',
	goods: 'parcels',
	crates: 4,
	from: 'a1',
	to: 'a5',
	km: 3.3,
	bestMin: 20,
	windowMin: 34,
	rate: 1.6,
	...over
});
const byA = () => options(net, graph, 'a1', 'a5').find((o) => o.service === 'standard' && o.legs.every((l) => l.routeId === 'A'))!;
const at = (city: CityPack, id: string) => tierIndex(city, id);
const company = (tier: number, city: CityPack = BOSTON): GameState => ({ ...withTier(newGame(T0, city.id), city, tier), cash: 50_000 });

/** A delivery as the logbook sees it, on a service day, loaded at a local clock time. */
const d = (day: string, over: Partial<Delivery> = {}): Delivery => ({ day: dayNumber(day), kind: 'parcels', onTime: true, hand: false, routes: ['A'], minute: 12 * 60, weekday: weekdayOf(dayNumber(day)), ...over });
/** Count deliveries toward one entry; whether it is met afterwards. */
function feed(id: string, ds: Delivery[], st: Standing = {}): { st: Standing; met: boolean } {
	for (const x of ds) credit(st, [id], x);
	return { st, met: !!st.done?.includes(id) };
}
const times = (n: number, x: Delivery) => Array.from({ length: n }, () => x);

describe('good days', () => {
	it('count service days with an on-time delivery, once a day, never a late one or a mail run', () => {
		const st: Standing = {};
		credit(st, [], d('2027-01-11'));
		credit(st, [], d('2027-01-11'));
		credit(st, [], d('2027-01-12', { onTime: false }));
		credit(st, [], d('2027-01-13', { kind: 'mail' }));
		credit(st, [], d('2027-01-20'));
		expect(st.good).toEqual([2, dayNumber('2027-01-20')]);
	});

	it('follow the city’s own service day: until 4 am local it is still yesterday', () => {
		// 3:30 am in Boston on the 12th is the 11th's service day; 4:30 am is the 12th's.
		expect(dayOf(Date.parse('2027-01-12T08:30:00Z'), BOSTON.timezone)).toBe('2027-01-11');
		expect(dayOf(Date.parse('2027-01-12T09:30:00Z'), BOSTON.timezone)).toBe('2027-01-12');
		// The same moment in a city three hours behind is still the 11th until 4 am there.
		expect(dayOf(Date.parse('2027-01-12T09:30:00Z'), 'America/Los_Angeles')).toBe('2027-01-11');
		expect(dayOf(Date.parse('2027-01-12T12:30:00Z'), 'America/Los_Angeles')).toBe('2027-01-12');
	});

	it('read the load time on the city’s clock', () => {
		const LA: CityPack = { ...BOSTON, id: 'testla', name: 'Test LA', timezone: 'America/Los_Angeles' };
		CITIES[LA.id] = LA;
		try {
			const sh = (t: number) => ({ contract: contract({ day: dayOf(t, LA.timezone) }), acceptedAt: t, lots: [{ legs: [] }], onTime: true }) as unknown as Shipment;
			// 15:30 UTC on a Monday: 7:30 am in Los Angeles (the rush), 10:30 am in Boston (not).
			const t = Date.parse('2027-01-11T15:30:00Z');
			expect(deliveryOf(sh(t), LA)).toMatchObject({ minute: 7 * 60 + 30, weekday: 1 });
			expect(deliveryOf(sh(t), BOSTON)).toMatchObject({ minute: 10 * 60 + 30 });
		} finally {
			delete CITIES[LA.id];
		}
	});

	it('gate each charter from Street routes up, and cost nothing when missed', () => {
		expect(BOSTON.ladder.map((t) => t.days ?? 0)).toEqual([0, 0, 2, 4, 7, 10, 14, 18, 24]);
		expect(NEW_YORK.ladder.map((t) => t.days ?? 0)).toEqual([0, 0, 2, 4, 7, 10, 14, 18, 24]);
		const p = { deliveries: 50, onTime: 40, repTotal: 0, lines: 2, mailRuns: 0, rescues: 0, medals: 0 };
		expect(charterReached(BOSTON, p, {})).toBe(at(BOSTON, 'heavy'));
		expect(charterReached(BOSTON, p, { good: [3, 0] })).toBe(at(BOSTON, 'street'));
		// Days needn't run in a row: four good days a month apart are four.
		expect(charterReached(BOSTON, p, { good: [4, 0] })).toBe(at(BOSTON, 'perishables'));
	});
});

describe('the logbook', () => {
	it('keeps every entry’s numbers in one table, each asked for by one charter in each city', () => {
		for (const city of [BOSTON, NEW_YORK]) {
			const ids = city.ladder.flatMap((t) => t.logbook ?? []);
			expect(ids.sort()).toEqual(Object.keys(LOGBOOK).sort());
		}
		expect(BOSTON.ladder[at(BOSTON, 'mainline')].logbook).toEqual(['rush']);
		expect(NEW_YORK.ladder[at(NEW_YORK, 'trunk')].logbook).toEqual(['rush']);
	});

	it('the morning rush: one hand delivery, or 3 on time in the weekday rush on each of 3 weekdays', () => {
		const rush = (day: string, minute = 8 * 60) => d(day, { minute });
		// Monday, Tuesday, Wednesday 11 to 13 January 2027.
		expect(feed('rush', [d('2027-01-11', { hand: true, minute: 7 * 60 + 15 })]).met).toBe(true);
		expect(feed('rush', [d('2027-01-16', { hand: true, minute: 8 * 60 })]).met).toBe(false); // a Saturday
		expect(feed('rush', [d('2027-01-11', { hand: true, minute: 9 * 60 + 30 })]).met).toBe(false); // 9:30 is past it
		const three = [...times(3, rush('2027-01-11')), ...times(3, rush('2027-01-12')), ...times(2, rush('2027-01-13'))];
		const so = feed('rush', three);
		expect(so.met).toBe(false);
		expect(logbookFor({ standing: { boston: so.st } }, BOSTON, at(BOSTON, 'mainline'))[0]).toMatchObject({ have: 2, need: 3, unit: 'weekdays', done: false });
		expect(feed('rush', [d('2027-01-13', { onTime: false, minute: 8 * 60 })], so.st).met).toBe(false); // late ones don't count
		expect(feed('rush', [rush('2027-01-13')], so.st).met).toBe(true);
	});

	it('a weekend: one hand delivery, or 3 on time on each of 2 weekend days in 2 different weekends', () => {
		expect(feed('weekend', [d('2027-01-17', { hand: true })]).met).toBe(true); // Sunday
		expect(feed('weekend', [d('2027-01-15', { hand: true })]).met).toBe(false); // Friday
		const same = feed('weekend', [...times(3, d('2027-01-16')), ...times(3, d('2027-01-17'))]);
		expect(same.met).toBe(false); // Saturday and Sunday of one weekend
		expect(feed('weekend', times(2, d('2027-01-23')), same.st).met).toBe(false);
		expect(feed('weekend', [d('2027-01-23')], same.st).met).toBe(true);
	});

	it('the late shift: one hand delivery after 9 pm, or on time after 9 pm on 4 different days', () => {
		expect(feed('late', [d('2027-01-11', { hand: true, minute: 21 * 60 + 5 })]).met).toBe(true);
		expect(feed('late', [d('2027-01-11', { hand: true, minute: 20 * 60 + 59 })]).met).toBe(false);
		// Past midnight still counts, on the service day before.
		const days = ['2027-01-11', '2027-01-12', '2027-01-13'].map((x) => d(x, { minute: 22 * 60 }));
		const so = feed('late', [...days, d('2027-01-13', { minute: 23 * 60 })]);
		expect(so.met).toBe(false);
		expect(feed('late', [d('2027-01-14', { minute: 60 })], so.st).met).toBe(true);
	});

	it('through trouble: one hand delivery, or 5 on time through live alerts across 3 days', () => {
		expect(feed('trouble', [d('2027-01-11', { hand: true, trouble: true, onTime: false })]).met).toBe(true);
		expect(feed('trouble', [d('2027-01-11', { hand: true })]).met).toBe(false);
		const t = (day: string) => d(day, { trouble: true });
		const so = feed('trouble', [...times(4, t('2027-01-11')), t('2027-01-12')]);
		expect(so.met).toBe(false); // five, but on two days
		expect(feed('trouble', [t('2027-01-14')], so.st).met).toBe(true);
		expect(feed('trouble', [t('2027-01-11'), t('2027-01-12'), t('2027-01-13')]).met).toBe(false); // three days, but three
	});

	it('through trouble, again: on time through trouble on 5 days, at the desk only', () => {
		expect(LOGBOOK['trouble-again'].field).toBeUndefined();
		expect(feed('trouble-again', [d('2027-01-11', { hand: true, trouble: true })]).met).toBe(false);
		const days = ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14'].map((x) => d(x, { trouble: true }));
		const so = feed('trouble-again', days);
		expect(so.met).toBe(false);
		expect(feed('trouble-again', [d('2027-01-20', { trouble: true })], so.st).met).toBe(true);
	});

	it('know three lines: each line by hand once, or on 5 different days, mixed as it comes', () => {
		const st: Standing = {};
		credit(st, ['lines'], d('2027-01-11', { hand: true, routes: ['A'], onTime: false }));
		for (const day of ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15']) credit(st, ['lines'], d(day, { routes: ['B'], onTime: false }));
		for (const day of ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14']) credit(st, ['lines'], d(day, { routes: ['D'] }));
		expect(st.done).toBeUndefined();
		const row = logbookFor({ standing: { boston: st } }, BOSTON, at(BOSTON, 'rules')).find((x) => x.id === 'lines')!;
		expect(row).toMatchObject({ have: 2, need: 3, unit: 'lines', best: { route: 'D', days: 4, of: 5 } });
		credit(st, ['lines'], d('2027-01-14', { routes: ['D'] })); // the same day again: no new day
		expect(st.done).toBeUndefined();
		credit(st, ['lines'], d('2027-01-18', { routes: ['D'] }));
		expect(st.done).toEqual(['lines']);
		expect(st.log).toBeUndefined(); // the tally is dropped once met
	});

	it('the railroads: Commuter Rail on 4 different lines, each on a different day', () => {
		const cr = (day: string, ...routes: string[]) => d(day, { routes, onTime: false });
		expect(feed('railroads', [cr('2027-01-11', 'CR-W', 'CR-X', 'CR-Y', 'CR-Z')]).met).toBe(false); // one day
		expect(feed('railroads', [cr('2027-01-11', 'A'), cr('2027-01-12', 'B')]).st.log).toBeUndefined(); // no Commuter Rail
		// Two lines on the first day, then the first line again: both can still have a day of their own.
		const so = feed('railroads', [cr('2027-01-11', 'CR-W', 'CR-X'), cr('2027-01-12', 'CR-W'), cr('2027-01-13', 'CR-Y')]);
		expect(so.met).toBe(false);
		expect(logbookFor({ standing: { boston: so.st } }, BOSTON, at(BOSTON, 'rules')).find((x) => x.id === 'railroads')!.have).toBe(3);
		expect(feed('railroads', [cr('2027-01-14', 'nyc:CR-MN1')], so.st).met).toBe(true);
	});

	it('asks for an entry before the charter it gates, but not for charters already held', () => {
		expect(entriesAhead(BOSTON, at(BOSTON, 'perishables'), {})).toEqual(['rush', 'weekend', 'late', 'trouble', 'lines', 'railroads', 'trouble-again']);
		expect(entriesAhead(BOSTON, at(BOSTON, 'mail'), { done: ['lines'] })).toEqual(['railroads', 'trouble-again']);
		const p = { deliveries: 1000, onTime: 1000, repTotal: 100, lines: 20, mailRuns: 100, rescues: 5, medals: 5 };
		expect(charterReached(BOSTON, p, { good: [30, 0] })).toBe(at(BOSTON, 'perishables'));
		expect(charterReached(BOSTON, p, { good: [30, 0], done: ['rush', 'weekend', 'late'] })).toBe(at(BOSTON, 'harbor'));
		expect(charterReached(BOSTON, p, { good: [30, 0], done: Object.keys(LOGBOOK) })).toBe(at(BOSTON, 'rescue'));
		expect(charterReached(BOSTON, p, { good: [23, 0], done: Object.keys(LOGBOOK) })).toBe(at(BOSTON, 'rules'));
	});
});

describe('through trouble', () => {
	const delay: AlertView = { id: 'dl', effect: 'DELAY', severity: 5, routes: ['A'], stops: [], short: 'Delays', lifecycle: 'NEW' };
	const elsewhere: AlertView = { ...delay, id: 'dl2', routes: ['B'] };

	it('marks a job taken while its line runs late, and a rescue, from the start', () => {
		const s = settle(company(1), { type: 'accept', contract: contract(), option: byA(), alerts: [delay] }, ctx());
		expect(s.shipments[0].trouble).toBe(true);
		const calm = settle(company(1), { type: 'accept', contract: contract(), option: byA(), alerts: [elsewhere] }, ctx());
		expect(calm.shipments[0].trouble).toBeUndefined();
		const rescue = settle(company(1), { type: 'accept', contract: contract({ rescue: true }), option: byA(), alerts: [] }, ctx());
		expect(rescue.shipments[0].trouble).toBe(true);
	});

	it('marks cargo whose line runs into trouble on the way, and counts it on delivery', () => {
		let s = settle(company(1), { type: 'accept', contract: contract(), option: byA() }, ctx());
		s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a1')], alerts: [] }, ctx(min(1)));
		expect(s.shipments[0].trouble).toBeUndefined();
		s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a3', { status: 'IN_TRANSIT_TO' })], alerts: [delay] }, ctx(min(4)));
		expect(s.shipments[0].trouble).toBe(true);
		s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a5')], alerts: [] }, ctx(min(9)));
		expect(s.shipments[0].status).toBe('delivered');
		expect(s.shipments[0].onTime).toBe(true);
		expect(s.standing?.boston?.log?.trouble?.t).toEqual([1, dayNumber('2026-12-15'), 1, dayNumber('2026-12-15'), 1]);
	});

	describe('an alert about one train', () => {
		const late: AlertView = { ...delay, id: 'one', trains: true, trips: ['trip-9'] };
		const on = (id: string, stop: string, tripId: string, extra: Partial<VehicleView> = {}) => veh(id, 'A', stop, { tripId, ...extra });

		it('is no trouble for the rest of its line: not to take, nor to ride', () => {
			let s = settle(company(1), { type: 'accept', contract: contract(), option: byA(), alerts: [late] }, ctx());
			expect(s.shipments[0].trouble).toBeUndefined();
			s = settle(s, { type: 'tick', vehicles: [on('t1', 'a1', 'trip-1')], alerts: [late] }, ctx(min(1)));
			s = settle(s, { type: 'tick', vehicles: [on('t1', 'a3', 'trip-1')], alerts: [late] }, ctx(min(4)));
			expect(s.shipments[0].lots[0].state).toBe('riding');
			expect(s.shipments[0].trouble).toBeUndefined();
		});

		it('is trouble for cargo aboard that train', () => {
			let s = settle(company(1), { type: 'accept', contract: contract(), option: byA() }, ctx());
			s = settle(s, { type: 'tick', vehicles: [on('t9', 'a1', 'trip-9')], alerts: [] }, ctx(min(1)));
			expect(s.shipments[0].trouble).toBeUndefined();
			s = settle(s, { type: 'tick', vehicles: [on('t9', 'a2', 'trip-9')], alerts: [late] }, ctx(min(3)));
			expect(s.shipments[0].trouble).toBe(true);
		});

		it('and for cargo waiting where that train is the next one, but not with another ahead of it', () => {
			// Ready a stop along, with the named train still on its way.
			const taken = settle(company(1), { type: 'accept', contract: contract({ from: 'a2' }), option: byA() }, ctx());
			const lot = taken.shipments[0].lots[0];
			lot.at = lot.legs[0].from = 'a2';
			const coming = on('t9', 'a1', 'trip-9');
			const wait = (vehicles: VehicleView[]) => settle(structuredClone(taken), { type: 'tick', vehicles, alerts: [late] }, ctx(min(1))).shipments[0].trouble;
			expect(wait([coming])).toBe(true);
			expect(wait([coming, on('t1', 'a2', 'trip-1', { status: 'IN_TRANSIT_TO' })])).toBeUndefined();
		});

		it('blocks no line and closes no station', () => {
			for (const effect of ['STOP_CLOSURE', 'CANCELLATION', 'DETOUR', 'DELAY']) {
				const a: AlertView = { ...late, effect, stops: ['a1', 'a5'] };
				expect(legBlocked(byA().legs[0], [a])).toBeNull();
				expect(routeOptionsFor(company(1), ctx(), 'a1', 'a5', [a]).length).toBeGreaterThan(0);
			}
		});
	});

	it('marks a hand delivery by the leg the player is on', () => {
		const job: Contract = { ...contract({ id: 'carry:2026-12-15:a1:a5:0', kind: 'vip' }), carry: true };
		let s = settle(company(1), { type: 'accept', contract: job, option: byA(), alerts: [] }, ctx());
		s = settle(s, { type: 'check-in', shipmentId: s.shipments[0].id, station: 'a1' }, ctx(min(1)));
		s = settle(s, { type: 'tick', vehicles: [], alerts: [delay] }, ctx(min(3)));
		expect(s.shipments[0].trouble).toBe(true);
		s = settle(s, { type: 'check-in', shipmentId: s.shipments[0].id, station: 'a5' }, ctx(min(20)));
		expect(s.shipments[0].status).toBe('delivered');
		// Mail routes and Rules ask for nothing yet at Heavy freight; the field way of "through trouble" is met.
		expect(s.standing?.boston?.done).toContain('trouble');
		expect(s.log.some((e) => e.code === 'logbook' && /Through trouble/.test(e.text))).toBe(true);
	});
});

describe('probation on new cargo', () => {
	/** Accept a job and deliver it at once, by train on the A line. */
	function run(s: GameState, c: Contract, start: number): GameState {
		s = settle(s, { type: 'accept', contract: c, option: byA() }, ctx(start));
		s = settle(s, { type: 'tick', vehicles: [veh(`t${start}`, 'A', 'a1')], alerts: [] }, ctx(start + 60_000));
		return settle(s, { type: 'tick', vehicles: [veh(`t${start}`, 'A', 'a5')], alerts: [] }, ctx(start + 9 * 60_000));
	}

	it('puts what a new charter brings on probation, and nothing a company already carries', () => {
		const ledger: LedgerEntry[] = Array.from({ length: 8 }, (_, i) => ({ contractId: `x${i}`, day: '2026-12-14', kind: 'parcels', payout: 10, tariff: 1, minutes: 10, onTime: true, routes: ['A'] }));
		const s = settle({ ...company(0), ledger }, { type: 'catchup' }, ctx());
		expect(tierIn(s, BOSTON)).toBe(at(BOSTON, 'heavy'));
		expect(Object.keys(s.standing!.boston.prob!).sort()).toEqual(['bulk', 'fragile', 'heavy']);
		expect(s.log.find((e) => e.code === 'new-charter')!.text).toMatch(/on probation: one job of each kind at a time/);
		expect(s.standing!.boston.prob!.parcels).toBeUndefined();
	});

	it('takes one job of a kind on probation at a time, on the Dispatcher too, and graduates after 3 days', () => {
		let s = company(at(BOSTON, 'perishables'));
		s.standing = { boston: { prob: { vip: [0, -1] } } };
		s = settle(s, { type: 'accept', contract: contract({ kind: 'vip', day: '2026-12-15' }), option: byA() }, ctx());
		const second = contract({ kind: 'vip', day: '2026-12-15' });
		expect(() => settle(s, { type: 'accept', contract: second, option: byA() }, ctx(min(1)))).toThrow(/VIP express is on probation: one job at a time.*\(0 so far\)/);
		// The server checks the same, with its own copy of the job.
		const authority = { contract: (id: string) => (id === second.id ? second : undefined), mail: () => undefined, alerts: [] };
		expect(() => settle(s, { type: 'accept', contract: second, option: byA() }, { ...ctx(min(1)), authority })).toThrow(/on probation/);
		// Other kinds aren't held up.
		expect(settle(s, { type: 'accept', contract: contract({ kind: 'perishables' }), option: byA() }, ctx(min(1))).shipments).toHaveLength(2);
		// Delivered on time on three different days: a full licence.
		s = company(at(BOSTON, 'perishables'));
		s.standing = { boston: { prob: { vip: [0, -1] } } };
		s = run(s, contract({ kind: 'vip', day: '2026-12-15', windowMin: 60 }), T0);
		s = run(s, contract({ kind: 'vip', day: '2026-12-15', windowMin: 60 }), min(20)); // the same day: still one
		expect(s.standing!.boston.prob!.vip).toEqual([1, dayNumber('2026-12-15')]);
		s = run(s, contract({ kind: 'vip', day: '2026-12-16', windowMin: 60 }), min(40));
		s = run(s, contract({ kind: 'vip', day: '2026-12-17', windowMin: 60 }), min(60));
		expect(s.standing?.boston?.prob).toBeUndefined();
		expect(s.log.some((e) => e.code === 'licensed' && /VIP express/i.test(e.text))).toBe(true);
		s = settle(s, { type: 'accept', contract: contract({ kind: 'vip' }), option: byA() }, ctx(min(80)));
		s = settle(s, { type: 'accept', contract: contract({ kind: 'vip' }), option: byA() }, ctx(min(81)));
		expect(s.shipments.filter((x) => x.status === 'active')).toHaveLength(2);
		expect(PROBATION_DAYS).toBe(3);
	});

	it('is deterministic: the same events give the same company, standing and all', () => {
		const play = () => {
			let s = company(at(BOSTON, 'perishables'));
			s.standing = { boston: { prob: { vip: [0, -1] } } };
			s = run(s, contract({ id: 'det#1', kind: 'vip', day: '2026-12-15', windowMin: 60 }), T0);
			return run(s, contract({ id: 'det#2', kind: 'parcels', day: '2026-12-16', windowMin: 60 }), min(30));
		};
		const a = play();
		expect(a.standing?.boston?.good?.[0]).toBe(2);
		expect(play()).toEqual(a);
	});
});

describe('saves from before the slow gates (engine 11)', () => {
	const v11 = (tier: number, over: Record<string, unknown> = {}) => {
		const s: any = { ...newGame(T0), v: 11, tier, cash: 900, ...over };
		delete s.charters;
		return s;
	};
	const line = (day: string, over: Partial<LedgerEntry> = {}): LedgerEntry => ({ contractId: `${day}#1`, day, kind: 'parcels', payout: 30, tariff: 5, minutes: 20, onTime: true, routes: ['A'], ...over });

	it('keep every charter held, with no probation, however few good days they have', () => {
		for (const id of ['cartage', 'heavy', 'perishables', 'mail', 'rescue']) {
			const s = migrate(v11(at(BOSTON, id)), T0);
			expect(s.v).toBe(ENGINE_VERSION);
			expect(BOSTON.ladder[tierIn(s, BOSTON)].id).toBe(id);
			expect(s.charters).toEqual(chartersTo(BOSTON, at(BOSTON, id)));
			expect((s as any).tier).toBeUndefined();
			// Played on, a charter never goes back down.
			const after = settle(s, { type: 'catchup' }, ctx(min(5)));
			expect(tierIn(after, BOSTON)).toBe(at(BOSTON, id));
			expect(after.standing?.boston?.prob).toBeUndefined();
		}
	});

	it('map each city’s charter by its own ladder, and clamp one past the end to the last', () => {
		// New York's ladder had no Street routes then: Harbor was its fifth charter, Railroads its fourth.
		const ny = migrate({ ...v11(4), city: 'nyc' }, T0);
		expect(ny.charters.at(-1)).toBe('harbor');
		expect(migrate({ ...v11(42), city: 'nyc' }, T0).charters.at(-1)).toBe('rescue');
		const office = migrate(v11(at(BOSTON, 'rules'), { offices: { nyc: { tier: 3, openedAt: 0 } } }), T0);
		expect(office.offices.nyc.charters).toEqual(['cartage', 'heavy', 'street', 'perishables', 'trunk']);
		expect(tierIn(office, NEW_YORK)).toBe(at(NEW_YORK, 'trunk'));
		const past = migrate(v11(42), T0);
		expect(tierIn(past, BOSTON)).toBe(BOSTON.ladder.length - 1);
	});

	it('credit good days and logbook progress from the ledger and the shipments kept', () => {
		const days = ['2026-12-01', '2026-12-02', '2026-12-05', '2026-12-06', '2026-12-08'];
		const ledger = [
			...days.flatMap((x) => [line(x), line(x, { routes: ['B'] })]),
			line('2026-12-09', { onTime: false }),
			line('2026-12-10', { kind: 'mail' }),
			line('2026-12-10', { city: 'nyc', routes: ['nyc:A'] }),
			line('2026-12-07', { contractId: 'carry:2026-12-07:a1:a5:0', routes: ['D'], onTime: false })
		];
		// A finished shipment loaded at 8 am on a weekday, held by an alert on the way.
		const sh = {
			id: 'S7',
			contract: contract({ day: '2026-12-08' }),
			acceptedAt: Date.parse('2026-12-08T13:00:00Z'),
			tariff: 5,
			window: 30,
			payMul: 1,
			lots: [{ id: 'S7.1', crates: 4, legs: byA().legs, leg: 0, at: 'a5', state: 'delivered', readyAt: 0 }],
			status: 'delivered',
			payout: 40,
			onTime: true
		};
		const log = [{ id: 3, t: 0, code: 'held', kind: 'bad', text: 'held', shipment: 'S7' }];
		const s = migrate(v11(at(BOSTON, 'mail'), { ledger, shipments: [sh], log, offices: { nyc: { tier: 0, openedAt: 0 } } }), T0);
		const st = s.standing!.boston;
		expect(st.good).toEqual([5, dayNumber('2026-12-08')]); // late, mail and New York lines don't count here
		expect(st.prob).toBeUndefined();
		// Rules' entries: A and B on five days each; D by hand. Done.
		expect(st.done).toEqual(['lines']);
		// Rescue's "through trouble, again" from the held shipment.
		expect(st.log?.['trouble-again']?.t?.[0]).toBe(1);
		// Entries for charters already held aren't asked for.
		expect(st.log?.rush).toBeUndefined();
		expect(s.standing!.nyc.good).toEqual([1, dayNumber('2026-12-10')]);
		expect(s.log[0].text).toMatch(/credited from the ledger/);
	});

	it('a company climbing after the update meets the new gates', () => {
		const s = migrate(v11(at(BOSTON, 'perishables'), { ledger: Array.from({ length: 120 }, (_, i) => line('2026-12-14', { contractId: `x${i}` })), rep: { A: 60 } }), T0);
		const after = settle(s, { type: 'catchup' }, ctx(min(1)));
		// Counts for Mainline, but one good day and no morning rush yet.
		expect(tierIn(after, BOSTON)).toBe(at(BOSTON, 'perishables'));
		const ready = { ...after, standing: { boston: { good: [7, 0] as [number, number], done: ['rush'] } } };
		expect(tierIn(settle(ready, { type: 'catchup' }, ctx(min(2))), BOSTON)).toBe(at(BOSTON, 'mainline'));
	});

	it('is deterministic: the same save and time give the same company', () => {
		const old = v11(at(BOSTON, 'mail'), { ledger: ['2026-12-01', '2026-12-03'].map((x) => line(x)) });
		expect(migrate(structuredClone(old), T0)).toEqual(migrate(structuredClone(old), T0));
		const a: any = structuredClone(old);
		const b: any = structuredClone(old);
		a.charters = chartersTo(BOSTON, a.tier);
		b.charters = chartersTo(BOSTON, b.tier);
		backfill(a);
		backfill(b);
		expect(a.standing).toEqual(b.standing);
	});
});

describe('charters by id', () => {
	it('an inserted charter changes no charter a company holds, and an unknown id falls back to the highest kept', () => {
		const s = company(at(BOSTON, 'perishables'));
		const inserted: CityPack = {
			...BOSTON,
			ladder: [...BOSTON.ladder.slice(0, 2), { id: 'parcelpost', name: 'Parcel post', rule: 'x', need: { deliveries: 10 }, kinds: [], upgrades: [] }, ...BOSTON.ladder.slice(2)]
		};
		for (const id of s.charters) expect(reached(inserted, tierIn(s, inserted), id)).toBe(true);
		expect(inserted.ladder[tierIn(s, inserted)].id).toBe('perishables');
		// Mainline taken off the ladder: a company that held it keeps Perishables, the charter below.
		const removed: CityPack = { ...BOSTON, ladder: BOSTON.ladder.filter((t) => t.id !== 'mainline') };
		const m = company(at(BOSTON, 'mainline'));
		expect(removed.ladder[heldIndex(removed, m.charters)].id).toBe('perishables');
		// Reordered (Harbor before Mainline): a Harbor holder still holds Harbor and all below it.
		const swapped: CityPack = { ...BOSTON, ladder: [...BOSTON.ladder.slice(0, 4), BOSTON.ladder[5], BOSTON.ladder[4], ...BOSTON.ladder.slice(6)] };
		expect(swapped.ladder[tierIn(company(at(BOSTON, 'harbor')), swapped)].id).toBe('mainline');
		expect(heldIndex(BOSTON, ['nowhere'])).toBe(0);
		expect(heldIndex(BOSTON, [])).toBe(0);
	});

	it('rising keeps ids the ladder no longer has, so nothing held is lost', () => {
		expect(chartersTo(BOSTON, 1, ['cartage', 'gone'])).toEqual(['cartage', 'heavy', 'gone']);
		expect(chartersTo(BOSTON, 99)).toHaveLength(BOSTON.ladder.length);
	});

	it('an office opens on its city’s first charter, by id', () => {
		const s = settle(company(at(BOSTON, 'rules')), { type: 'open-office', at: 'nyc' }, ctx());
		expect(s.offices.nyc.charters).toEqual(['cartage']);
		expect(tierIn(s, NEW_YORK)).toBe(0);
	});
});

describe('uploads', () => {
	it('keep a well-formed standing and drop what isn’t', () => {
		const raw = {
			...newGame(T0),
			standing: {
				boston: { good: [3, 20500], done: ['rush', 'nonsense'], prob: { vip: [1, 20500], gold: [1, 1] }, log: { lines: { l: { A: [1, 2] }, h: { B: 1 } }, bogus: {} } },
				atlantis: { good: [9, 9] }
			}
		};
		const s = checkUpload(raw, T0);
		expect(s.standing).toEqual({ boston: { good: [3, 20500], done: ['rush'], prob: { vip: [1, 20500] }, log: { lines: { l: { A: [1, 2] }, h: { B: 1 } } } } });
		expect(checkUpload({ ...newGame(T0), standing: 'junk' }, T0).standing).toBeUndefined();
		expect(() => checkUpload({ ...newGame(T0), charters: [] }, T0)).toThrow(/charter is unknown/);
	});
});

describe('recorded as it happens', () => {
	it('counts a delivered shipment only in its own city, and only charters ahead', () => {
		const s = company(at(BOSTON, 'rescue'));
		const sh = { contract: contract(), acceptedAt: T0, lots: [{ legs: byA().legs }], onTime: true } as unknown as Shipment;
		expect(recordDelivery(s, sh)).toEqual({ met: [], licensed: [] });
		expect(s.standing?.boston).toEqual({ good: [1, dayNumber('2026-12-15')] });
		const none = newGame(T0);
		expect(recordDelivery(none, { ...sh, city: 'nyc' } as Shipment)).toEqual({ met: [], licensed: [] });
		expect(none.standing).toBeUndefined();
	});
});

afterAll(() => {
	delete CITIES.testla;
});
