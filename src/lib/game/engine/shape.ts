// The size and shape of an uploaded company: everything the server's tick reads or works through for it. The tick
// goes through every company, so a list a thousand times longer than play can make it, or a crate count that isn't
// a number, mustn't get in. The limits are several times what the longest game holds.
import { CARGO } from './tuning.ts';
import type { GameState, MailRoute } from './types.ts';

const MOST = {
	shipments: 200,
	active: 60,
	lots: 60,
	/** Lots on their way over all the shipments. */
	moving: 400,
	legs: 24,
	stops: 300,
	accept: 400,
	mail: 8,
	bookings: 40,
	branches: 80,
	ledger: 20_000,
	log: 1000,
	taken: 5000,
	served: 5000,
	medals: 1000,
	milestones: 1000,
	objectivesDone: 1000,
	/** Minutes of a trip's margin, and beats of its story. */
	margin: 5000,
	story: 1000
};
/** Mail runs leave every four to six hours. */
const MAIL_EVERY = { least: 60, most: 24 * 60 };
const DAY_MS = 86_400_000;

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const within = (x: unknown, lo: number, hi: number): x is number => isNum(x) && x >= lo && x <= hi;
const isId = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 200;
const ids = (x: unknown, most: number) => Array.isArray(x) && x.length <= most && x.every((i) => typeof i === 'string' && i.length <= 200);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
/** Left out (saves from before the field), or as it should be. */
const maybe = (x: unknown, ok: (x: unknown) => boolean) => x === undefined || x === null || ok(x);

const legOk = (l: unknown) =>
	isObj(l) &&
	isId(l.routeId) &&
	isId(l.from) &&
	isId(l.to) &&
	ids(l.stops, MOST.stops) &&
	within(l.minutes, 0, 10_000) &&
	maybe(l.reject, (r) => ids(r, MOST.accept)) &&
	maybe(l.accept, (a) => Array.isArray(a) && a.length <= MOST.accept && a.every((x) => isObj(x) && isId(x.routeId) && ids(x.stops, MOST.stops)));

const LOT_STATES = new Set<unknown>(['waiting', 'riding', 'handling', 'delivered']);
const lotOk = (l: unknown) =>
	isObj(l) &&
	LOT_STATES.has(l.state) &&
	within(l.crates, 0, 10_000) &&
	Array.isArray(l.legs) &&
	l.legs.length <= MOST.legs &&
	l.legs.every(legOk) &&
	Number.isInteger(l.leg) &&
	within(l.leg, 0, l.legs.length) &&
	maybe(l.readyAt, isNum) &&
	maybe(l.boardedAt, isNum) &&
	maybe(l.silent, isNum) &&
	maybe(l.rideMinutes, (m) => within(m, 0, 10_000)) &&
	maybe(l.seen, (x) => ids(x, MOST.stops)) &&
	maybe(l.passed, (x) => ids(x, MOST.stops)) &&
	maybe(l.missed, (x) => isObj(x) && isId(x.at) && ids(x.trains, MOST.stops));

const contractOk = (c: unknown) =>
	isObj(c) &&
	isId(c.id) &&
	typeof c.kind === 'string' &&
	Object.hasOwn(CARGO, c.kind) &&
	isId(c.from) &&
	isId(c.to) &&
	maybe(c.via, isId) &&
	within(c.crates, 0, 10_000) &&
	within(c.rate, 0, 100_000) &&
	within(c.windowMin, 0, 100_000);

const shipmentOk = (sh: unknown) =>
	isObj(sh) &&
	isId(sh.id) &&
	contractOk(sh.contract) &&
	(sh.status === 'active' || sh.status === 'delivered') &&
	isNum(sh.acceptedAt) &&
	isNum(sh.tariff) &&
	isNum(sh.window) &&
	within(sh.payMul, 0, 100) &&
	Array.isArray(sh.lots) &&
	sh.lots.length <= MOST.lots &&
	sh.lots.every(lotOk) &&
	maybe(sh.margin, (m) => Array.isArray(m) && m.length <= MOST.margin) &&
	maybe(sh.story, (b) => Array.isArray(b) && b.length <= MOST.story);

const mailOk = (m: unknown) =>
	isObj(m) &&
	isId(m.id) &&
	isId(m.from) &&
	isId(m.to) &&
	within(m.crates, 1, 1000) &&
	within(m.everyMin, MAIL_EVERY.least, MAIL_EVERY.most) &&
	within(m.rate, 0, 100_000) &&
	isNum(m.nextAt) &&
	Number.isInteger(m.runs);

/** Throws with a plain reason when the company is bigger than play makes one, or something the tick reads is damaged. */
export function checkShape(s: GameState, now: number): void {
	const bad = (why: string): never => {
		throw new Error(why);
	};
	for (const key of ['shipments', 'mail', 'branches', 'ledger', 'log', 'taken', 'served', 'medals', 'milestones', 'objectivesDone'] as const)
		if (s[key].length > MOST[key]) bad(`it holds too many ${key}`);
	if (s.bookings !== undefined && (!Array.isArray(s.bookings) || s.bookings.length > MOST.bookings || !s.bookings.every((b) => isObj(b) && isObj(b.offer) && isId((b.offer as { id?: unknown }).id)))) bad('a long contract is damaged');
	if (!s.shipments.every(shipmentOk)) bad('a shipment is damaged');
	const active = s.shipments.filter((sh) => sh.status === 'active');
	if (active.length > MOST.active || active.reduce((n, sh) => n + sh.lots.length, 0) > MOST.moving) bad('it has too much cargo on its way');
	if (!s.mail.every(mailOk)) bad('a mail route is damaged');
	if (new Set(s.mail.map((m) => m.id)).size < s.mail.length) bad('it runs a mail route twice');
	// Runs missed long ago aren't made up, and none is booked days ahead.
	for (const m of s.mail as MailRoute[]) if (Math.abs(m.nextAt - now) > DAY_MS) m.nextAt = now;
}
