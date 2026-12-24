// Balance simulator. Replays synthetic days of trains (realistic headways, random delays, injected
// suspensions and elevator outages) through the real engine, with simple bots for player strategies.
// Run: node scripts/sim/run.ts [days]
import { bookingJobs, bookingOffers, bookingUsed, branchContracts, dailyBoard, liveContracts, mailOffers, rescueContracts, rushJobs, starterContract } from '../../src/lib/game/contracts.ts';
import { AGENCY, branchCost, type BranchRoom, MILESTONES } from '../../src/lib/game/company.ts';
import { quotedPay, totalRent } from '../../src/lib/game/engine/pay.ts';
import { pieceState, piecesIn, SHOWPIECES } from '../../src/lib/game/hq/showpieces.ts';
import { ROOMS } from '../../src/lib/game/hq/rooms.ts';
import { progressOf } from '../../src/lib/game/engine/progress.ts';
import {
	BALANCE,
	HQ,
	moveCost,
	moveOpen,
	porterShare,
	WINDOW,
	PORTER_SHARE,
	EARLY,
	LATE as LATE_PAY,
	basePay,
	careerProfit,
	careerRank,
	newGame,
	perks,
	optionsForContract,
	gaugedOptions,
	onTimeBonus,
	settle,
	slots,
	depotUsed,
	isHeadquarters,
	upgradeCost,
	UPGRADES,
	type AlertView,
	type Contract,
	type Ctx,
	type GameEvent,
	type GameState,
	type RouteOption,
	type VehicleView
} from '../../src/lib/game/engine.ts';
import { BOSTON } from '../../src/lib/game/city/boston.ts';
import { NEW_YORK } from '../../src/lib/game/city/nyc.ts';
import { readFileSync } from 'node:fs';
import type { Network } from '../../src/lib/netbuild.ts';
import { bostonClock, kindTier, levelTier, tierIn, tierIndex, unlocked, upgradeTier, weekOf, withTier, type UpgradeKey } from '../../src/lib/game/meta.ts';

/**
 * By default the simulator plays Boston's pack on a synthetic Boston-shaped city. CITY=nyc plays New York's
 * pack on New York's real network (static/data/cities/nyc/network.json), with the same synthetic trains.
 */
const SIM = process.env.CITY ?? 'boston';
const CITY = SIM === 'nyc' ? NEW_YORK : BOSTON;
import { isCityRail } from '../../src/lib/netbuild.ts';
import { buildGraph, legMinutes, WAIT } from '../../src/lib/game/routing.ts';
import { haversineKm } from '../../src/lib/geo.ts';
import { cityNet } from './city.ts';
import { scheduleDay, useNetwork, vehiclesAt } from './trains.ts';

const DAYS = Number(process.argv[2] ?? 14);
// Window tuning to try: WIN_MUL=0.95 WIN_ADD=2 PORTER_SHARE=0.5 EARLY_BONUS=0.1 (see engine/tuning.ts).
// RULES=2: the second balance (class rates, posted deadlines, the services' own rules, the new upgrade prices).
if (process.env.RULES) BALANCE.rules = Number(process.env.RULES) as 1 | 2;
if (process.env.WIN_MUL) WINDOW.mul = Number(process.env.WIN_MUL);
if (process.env.WIN_ADD) WINDOW.add = Number(process.env.WIN_ADD);
if (process.env.PORTER_SHARE) PORTER_SHARE.share = Number(process.env.PORTER_SHARE);
if (process.env.EARLY_BONUS) EARLY.bonus = Number(process.env.EARLY_BONUS);
if (process.env.LATE_DROP) LATE_PAY.drop = Number(process.env.LATE_DROP);
/** OLDROOM=0: no free first branch on the move into the company's own building (engine/building.ts). */
if (process.env.OLDROOM === '0') HQ.oldRoom = false;
/** MOVE=0: the bots never buy the move downtown; MOVE=save: they save for it, opening no branch until it's bought. */
const MOVE = process.env.MOVE !== '0';
const SAVE_FOR_MOVE = process.env.MOVE === 'save';
/** PIECES=0: the bots buy no showpieces; otherwise, at headquarters, they go for the next showpiece or the next branch, whichever costs less. */
const PIECES = process.env.PIECES !== '0';
/** AGENCY=0: the bots make no branch an agency; AGENCY=baggage: with baggage rooms, otherwise freight desks. */
const AGENCIES = process.env.AGENCY !== '0';
const AGENCY_ROOM: BranchRoom = process.env.AGENCY === 'baggage' ? 'baggage' : 'desk';
/** LATE=1 adds a short last-call session just before the trains stop. */
const LATE = process.env.LATE === '1';
/** AWAY=20-26 skips every session on those days (1-based), to see what a week away does to a company. */
const AWAY = (process.env.AWAY ?? '').split('-').map(Number);
const away = (day: number) => AWAY.length === 2 && day >= AWAY[0] && day <= AWAY[1];
/**
 * The real network and its real timetable where we have them (New York's network is in the repo; Boston's
 * is built daily in CI into static/data/cities/boston, the same file the app and the Dispatcher load), so trains run as the timetable has them and run late
 * as often as each line's record says. SYNTH=1 (or a missing file) plays the synthetic city instead.
 */
const readJson = (p: string) => {
	try {
		return JSON.parse(readFileSync(p, 'utf8'));
	} catch {
		return null;
	}
};
const realNet: Network | null =
	process.env.SYNTH === '1' ? null : SIM === 'nyc' ? readJson('static/data/cities/nyc/network.json') : readJson('static/data/cities/boston/network.json');
const realSchedule = realNet ? readJson(`static/data/cities/${SIM}/schedule.json`) : null;
const net: Network = realNet ? { ...realNet, ...(realSchedule ? { schedule: realSchedule } : {}) } : cityNet();
const REAL = !!realNet;
if (REAL) useNetwork(net);
/** Lines that lose a stretch on bad days, the station whose elevator fails, and the line a charter goes to. */
const TROUBLE = SIM === 'nyc' ? ['nyc:A', 'nyc:4', 'nyc:L', 'nyc:7'] : REAL ? ['Red', 'Orange', 'Blue', 'Green-D'] : ['Red', 'Orange', 'Blue', 'Green'];
const LIFT = SIM === 'nyc' ? 'nyc:127' : REAL ? 'place-dwnxg' : 'Dtx';
const CHARTER = SIM === 'nyc' ? 'nyc:A' : 'Red';
const graph = buildGraph(net);
const START = Date.parse('2026-12-14T10:00:00Z'); // Monday 05:00 Boston

function rng(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// ---------- bots ----------
/** standard: plays as most people do, the quickest standard-service route every time, no thought for risk. */
/** careful: thinks it over: weighs each way's chance of making the window (its risk and its spare minutes) against its price. */
/**
 * How a thinking player reads the cards: the cheapest way that leaves six minutes in hand
 * (DIAG runs: that is nearly always enough, fewer is a coin toss weighted to on time), else the one with most in hand.
 * value: the minutes in hand of the way it would take.
 */
function carefulPick(opts: RouteOption[], c: Contract, state?: GameState) {
	const spare = (o: RouteOption) => c.windowMin - (state ? porterShare(state, o, state.city) : 0) - o.minutes;
	const comfy = opts.filter((o) => spare(o) >= 6).sort((a, b) => a.tariff - b.tariff);
	const o = comfy[0] ?? [...opts].sort((a, b) => spare(b) - spare(a))[0];
	return { o, value: spare(o) };
}
/**
 * thinking: a player who weighs each way's odds, as the card shows them: what it pays on time, less what its chance of
 * missing the deadline costs, less its tariff.
 */
function thinkingPick(s: GameState, ctx: Ctx, c: Contract, live: AlertView[]): RouteOption | null {
	const g = gaugedOptions(s, ctx, c, live);
	if (!g.options.length) return null;
	const pay = quotedPay(s, ctx, c, { alerts: live });
	const lost = 1 - (1 - LATE_PAY.drop - 0.05) / (1 + onTimeBonus(s.upgrades.telegraph));
	const worth = g.options.map((o, i) => pay * (1 - lost * g.gauges[i].miss) - o.tariff);
	return g.options[worth.indexOf(Math.max(...worth))];
}
/** DIAG=1: each job's promised minutes and window as taken, to set against how it really went. */
const predicted = new Map<string, { service: string; minutes: number; legs: number; window: number; risk: number }>();
function diag(s: GameState) {
	const by = new Map<string, { n: number; late: number; over: number[] }>();
	for (const l of s.ledger) {
		const p = predicted.get(l.contractId);
		if (!p) continue;
		for (const k of [p.service, `${p.legs} leg${p.legs > 1 ? 's' : ''}`]) {
			const g = by.get(k) ?? by.set(k, { n: 0, late: 0, over: [] }).get(k)!;
			g.n++;
			if (!l.onTime) g.late++;
			g.over.push(l.minutes - p.minutes);
		}
	}
	const spareBy = new Map<string, { n: number; ok: number }>();
	for (const l of s.ledger) {
		const p = predicted.get(l.contractId);
		if (!p) continue;
		const sp = p.window - p.minutes;
		const k = sp < 0 ? '<0' : sp < 3 ? '0-3' : sp < 6 ? '3-6' : sp < 10 ? '6-10' : sp < 15 ? '10-15' : '15+';
		const kr = `${k} risk${p.risk < 0.1 ? '<.1' : p.risk < 0.2 ? '<.2' : '.2+'}`;
		for (const kk of [k, kr]) {
			const g = spareBy.get(kk) ?? spareBy.set(kk, { n: 0, ok: 0 }).get(kk)!;
			g.n++;
			if (l.onTime) g.ok++;
		}
	}
	const worst = s.ledger
		.filter((l) => predicted.has(l.contractId))
		.map((l) => ({ l, over: l.minutes - predicted.get(l.contractId)!.minutes }))
		.sort((a, b) => b.over - a.over)
		.slice(0, 8);
	for (const { l, over } of worst) console.log(`  worst +${Math.round(over)} min: ${l.routes.join('>')} ${l.from}->${l.to}`);
	for (const [k, g] of [...spareBy].sort()) console.log(`  spare ${k}: ${g.n} jobs, ${Math.round((100 * g.ok) / g.n)}% on time`);
	for (const [k, g] of by) {
		const o = [...g.over].sort((a, b) => a - b);
		console.log(`  diag ${k}: ${g.n} jobs, ${Math.round((100 * g.late) / g.n)}% late; actual minus promised: median ${Math.round(o[o.length >> 1])}, 90th ${Math.round(o[Math.floor(o.length * 0.9)])}`);
	}
}
type Strategy = 'thinking' | 'fastest' | 'cheapest' | 'safest' | 'value' | 'standard' | 'careful' | 'economy' | 'priority';
const PRIORITY: Record<Strategy, UpgradeKey[]> = {
	thinking: ['depot', 'porters', 'telegraph', 'wagons', 'cold', 'insurance', 'hoist', 'charters'],
	fastest: ['porters', 'depot', 'telegraph', 'wagons', 'charters', 'cold', 'hoist', 'insurance'],
	cheapest: ['depot', 'porters', 'charters', 'insurance', 'wagons', 'telegraph', 'cold', 'hoist'],
	safest: ['insurance', 'porters', 'depot', 'wagons', 'hoist', 'telegraph', 'cold', 'charters'],
	value: ['depot', 'porters', 'telegraph', 'wagons', 'cold', 'insurance', 'hoist', 'charters'],
	standard: ['depot', 'porters', 'telegraph', 'wagons', 'cold', 'insurance', 'hoist', 'charters'],
	careful: ['depot', 'porters', 'telegraph', 'wagons', 'cold', 'insurance', 'hoist', 'charters'],
	economy: ['depot', 'porters', 'telegraph', 'wagons', 'cold', 'insurance', 'hoist', 'charters'],
	priority: ['depot', 'porters', 'telegraph', 'wagons', 'cold', 'insurance', 'hoist', 'charters']
};
function pickOption(st: Strategy, opts: RouteOption[], c: Contract, state?: GameState): RouteOption {
	const by = (f: (o: RouteOption) => number) => [...opts].sort((a, b) => f(a) - f(b))[0];
	if (st === 'fastest') return by((o) => o.minutes);
	if (st === 'cheapest') return by((o) => o.tariff);
	// The card's safest: the shortlist names it by the gauge's chance of missing full pay (missChanceOf), not the
	// planner's rough risk. Where every way is as safe, the quickest.
	if (st === 'safest') return by((o) => (/safest/.test(o.label ?? '') ? 0 : 1e6) + o.minutes);
	if (st === 'careful') return carefulPick(opts, c, state).o;
	// Restricted players: one service every time, on the way the standard player would take.
	if (st === 'standard' || st === 'economy' || st === 'priority') {
		const std = opts.filter((o) => o.service === 'standard');
		const way = [...(std.length ? std : opts)].sort((a, b) => a.minutes - b.minutes)[0];
		const same = (o: RouteOption) => o.legs.map((l) => `${l.routeId}:${l.from}>${l.to}`).join('|') === way.legs.map((l) => `${l.routeId}:${l.from}>${l.to}`).join('|');
		return opts.find((o) => o.service === st && same(o)) ?? way;
	}
	return by((o) => -(basePay(c, CITY) * (o.minutes <= c.windowMin ? 1.2 : 0.7) * (1 - o.risk * 0.6) - o.tariff));
}

interface Result {
	strategy: Strategy;
	firstPayMin: number | null;
	firstUpgradeMin: number | null;
	tierDays: (number | null)[];
	cash: number[];
	deliveries: number;
	onTime: number;
	profit: number;
	upgrades: Record<string, number>;
	mailRuns?: number;
	mailProfit?: number;
	byKind?: Record<string, string>;
	news: { day: number; what: string }[];
	branches: number[];
	upkeep: number;
	medals: number;
	milestones: string[];
	events: number;
	rescues?: number;
	career?: string;
	/** Long contracts: signed, finished, lapsed, bonuses paid, and each finished one's loads (on time of total). */
	bookings: { signed: number; done: number; lapsed: number; bonus: number; loadPay: number; detail: string[] };
	spentOnGoals: number;
	lateTaken: string[];
	/** Per day: delivery profit, spent on upgrades, spent on branches, rent and closures. */
	daily: { profit: number; upgrades: number; branches: number; pieces: number; rent: number; closed: number }[];
	/** By mode used: jobs, on time, profit. */
	modes: Record<string, { n: number; onTime: number; profit: number }>;
	/** Choices made per session (jobs taken + things bought), and sessions with nothing to do. */
	decisions: number[];
	/** The day the move downtown was bought, if it was. */
	movedDay?: number;
	idleSessions: number;
}

function play(st: Strategy, seed: number): Result {
	const r = rng(seed);
	let s: GameState = newGame(START, CITY.id);
	const ctx = (now: number): Ctx => ({ city: CITY, net, graph, now });
	const res: Result = {
		strategy: st,
		firstPayMin: null,
		firstUpgradeMin: null,
		tierDays: Array(CITY.ladder.length).fill(null),
		cash: [],
		deliveries: 0,
		onTime: 0,
		profit: 0,
		upgrades: {},
		news: [],
		branches: [],
		upkeep: 0,
		medals: 0,
		milestones: [],
		events: 0,
		spentOnGoals: 0,
		lateTaken: [],
		bookings: { signed: 0, done: 0, lapsed: 0, bonus: 0, loadPay: 0, detail: [] },
		daily: [],
		modes: {},
		decisions: [],
		idleSessions: 0
	};
	const modeOf = new Map<string, string>();
	const serviceOf = new Map<string, string>();
	const seen = { tier: 0, branches: 0, medals: 0, milestones: 0, upgrades: 0, pieces: 0 };
	// What a job is worth to the player: its pay, and for a long contract's load a share of the bonus too.
	const worth = (c: Contract) => {
		const b = c.booking ? s.bookings?.find((x) => x.offer.id === c.booking) : undefined;
		return basePay(c, CITY) + (b ? b.offer.bonus / b.offer.loads : 0);
	};
	let logSeen = 0;
	// Long-contract outcomes, read from the log after every settle (it keeps only its last 80 lines).
	const readLog = (now: number) => {
		const d = Math.floor((now - START) / 86_400_000);
		for (const e of [...s.log].reverse()) {
			if (e.id <= logSeen) continue;
			if (e.code === 'booking-done') {
				res.bookings.done++;
				res.bookings.bonus += Number(/Bonus \$(\d+)/.exec(e.text)?.[1] ?? 0);
				res.bookings.detail.push(`d${d + 1} ${/all (\d+) loads/.exec(e.text)?.[1]} loads, ${/, (\d+) on time/.exec(e.text)?.[1]} on time`);
			}
			if (e.code === 'booking-lapsed') {
				res.bookings.lapsed++;
				res.bookings.detail.push(`d${d + 1} lapsed (${/with (\d+ of \d+)/.exec(e.text)?.[1]})`);
			}
		}
		logSeen = s.logSeq;
	};
	const apply = (ev: GameEvent, now: number) => {
		try {
			s = settle(s, ev, ctx(now));
			readLog(now);
			return true;
		} catch {
			return false;
		}
	};
	for (let d = 0; d < DAYS; d++) {
		const dayStart = START + d * 86_400_000;
		const today = { profit: 0, upgrades: 0, branches: 0, pieces: 0, rent: 0, closed: 0 };
		const sessionChoices = new Map<number, number>();
		const runs = scheduleDay(dayStart, r);
		const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(dayStart + 3600_000));
		const board = dailyBoard(net, graph, day);
		const starter = starterContract(net, graph, day);
		// Disruptions: most days lose a stretch of one line for one to three hours (real suspensions and shuttle
		// diversions are common and often long); some days an elevator fails. DISRUPT=old keeps the earlier
		// half the days, 45 minutes, for comparison.
		const alerts: { a: AlertView; from: number; to: number }[] = [];
		const oldTrouble = process.env.DISRUPT === 'old';
		if (r() < (oldTrouble ? 0.5 : 0.7)) {
			const line = TROUBLE[Math.floor(r() * 4)];
			const pat = net.patterns.find((p) => p.routeId === line)!;
			const i = 1 + Math.floor(r() * (pat.stops.length - 3));
			const from = dayStart + (2 + r() * 14) * 3600_000;
			const long = oldTrouble ? 45 : 60 + r() * 120;
			alerts.push({ a: { id: `s${d}`, effect: r() < 0.5 ? 'SUSPENSION' : 'SHUTTLE', severity: 7, routes: [line], stops: pat.stops.slice(i, i + 3), short: 'Service suspended', lifecycle: 'NEW' }, from, to: from + long * 60_000 });
		}
		if (r() < 0.3) alerts.push({ a: { id: `e${d}`, effect: 'ELEVATOR_CLOSURE', severity: 3, routes: [], stops: [LIFT], short: 'Elevator out', lifecycle: 'NEW' }, from: dayStart, to: dayStart + 86_400_000 });
		const sessions = away(d + 1)
			? []
			: [
			[dayStart + 3 * 3600_000, dayStart + 3.67 * 3600_000], // 8:00 to 8:40
			[dayStart + 13 * 3600_000, dayStart + 13.75 * 3600_000], // 18:00 to 18:45
			...(LATE ? [[dayStart + 18.9 * 3600_000, dayStart + 19.3 * 3600_000]] : []) // 11:54 pm to 12:18 am: last call
		];
		const lateSession = LATE ? (sessions[2] ?? null) : null;
		// Every 20 s while the player is at the screen, every minute otherwise: a train in transit is
		// still caught leaving its stop, so the coarser step only blurs timings a little.
		const step = (t: number) => (sessions.some(([a, b]) => t >= a - 60_000 && t < b) ? 20_000 : 60_000);
		for (let now = dayStart; now < dayStart + 20 * 3600_000; now += step(now)) {
			const live = alerts.filter((x) => now >= x.from && now < x.to).map((x) => x.a);
			const blocked = new Set(live.filter((a) => a.effect === 'SUSPENSION' && !a.stops.length).flatMap((a) => a.routes));
			const vs = vehiclesAt(runs, now, blocked).filter((v) => !live.some((a) => (a.effect === 'SUSPENSION' || a.effect === 'SHUTTLE') && a.routes.includes(v.routeId) && v.stop && a.stops.includes(v.stop)));
			const paidBefore = s.ledger.length;
			const cashBefore = s.cash,
				branchesBefore = s.branches.length;
			apply({ type: 'tick', vehicles: vs, alerts: live }, now);
			for (const l of s.ledger.slice(paidBefore)) {
				today.profit += l.payout - l.tariff;
				const m = l.kind === 'mail' ? 'mail' : (modeOf.get(l.contractId) ?? 'rail');
				const e = (res.modes[m] ??= { n: 0, onTime: 0, profit: 0 });
				e.n++;
				e.onTime += l.onTime ? 1 : 0;
				e.profit += l.payout - l.tariff;
				// And by service, big consignments apart: which the player chose, and how it went.
				const sv = serviceOf.get(l.contractId);
				if (sv) {
					const f = (res.modes[sv] ??= { n: 0, onTime: 0, profit: 0 });
					f.n++;
					f.onTime += l.onTime ? 1 : 0;
					f.profit += l.payout - l.tariff;
				}
			}
			// What the tick took that deliveries didn't give: rent (and fittings sold if a branch closed).
			const paidIn = s.ledger.slice(paidBefore).reduce((a, l) => a + l.payout, 0);
			if (s.cash < cashBefore + paidIn) today.rent += cashBefore + paidIn - s.cash;
			if (s.branches.length < branchesBefore) today.closed += branchesBefore - s.branches.length;
			if (!paidBefore && s.ledger.length) res.firstPayMin = Math.round((now - START) / 60_000);
			const inSession = sessions.some(([a, b]) => now >= a && now < b);
			if (!inSession || (now - dayStart) % (5 * 60_000) !== 0) continue;
			const sessionIx = sessions.findIndex(([a, b]) => now >= a && now < b);
			const choose = () => sessionChoices.set(sessionIx, (sessionChoices.get(sessionIx) ?? 0) + 1);
			// Act: reroute anything held, buy upgrades, take work. The simulated company works only its home city, so its
			// levels are `s.upgrades` (levels.ts) and its upgrades sell at the home price.
			for (const sh of s.shipments) if (sh.status === 'active' && sh.stranded) apply({ type: 'reroute', shipmentId: sh.id, avoidRoutes: live.flatMap((a) => a.routes) }, now);
			for (const k of PRIORITY[st]) {
				if (upgradeTier(CITY, k) > tierIn(s, CITY) || s.upgrades[k] >= UPGRADES[k].max || levelTier(CITY, k, s.upgrades[k]) > tierIn(s, CITY)) continue;
				const cost = upgradeCost(k, s.upgrades[k]);
				if (s.cash - cost >= 40 && apply({ type: 'buy', upgrade: k }, now)) {
					today.upgrades += cost;
					choose();
					res.firstUpgradeMin ??= Math.round((now - START) / 60_000);
					break;
				}
			}
			// Long game: open branch offices once most upgrades are bought.
			const upgradesLeft = PRIORITY[st].filter((k) => levelTier(CITY, k, s.upgrades[k]) <= tierIn(s, CITY) && s.upgrades[k] < UPGRADES[k].max).length;
			// The move downtown first, once it is offered and most upgrades are bought, keeping a reserve for rent.
			if (MOVE && upgradesLeft <= 3 && moveOpen(s, CITY) && s.cash - moveCost(CITY) >= 250 + 3 * totalRent(s) && apply({ type: 'move' }, now)) {
				res.movedDay = d + 1;
				res.spentOnGoals += moveCost(CITY);
				today.branches += moveCost(CITY);
				choose();
			}
			const piece = PIECES
				? ROOMS.filter((r) => pieceState(s, CITY, r.id).is === 'open').sort((a, b) => SHOWPIECES[a.id].price - SHOWPIECES[b.id].price)[0]
				: undefined;
			const forPiece = !!piece && SHOWPIECES[piece.id].price <= branchCost(s.branches.length);
			if (forPiece && s.cash - SHOWPIECES[piece.id].price >= 250 + 3 * totalRent(s) && apply({ type: 'fit-out', room: piece.id }, now)) {
				res.spentOnGoals += SHOWPIECES[piece.id].price;
				today.pieces += SHOWPIECES[piece.id].price;
				choose();
			}
			if (unlocked(CITY, tierIn(s, CITY), 'branches') && upgradesLeft <= 3 && !forPiece && !(SAVE_FOR_MOVE && moveOpen(s, CITY))) {
				const cost = branchCost(s.branches.length);
				const reserve = 250 + 3 * totalRent(s, CITY.id);
				// An agency once another branch costs as much: the branch its own jobs use most.
				const plain = s.branches.filter((b) => !b.room && !isHeadquarters(s, b));
				const uses = (at: string) => s.ledger.filter((l) => l.from === at || l.to === at).length;
				const best = AGENCIES && cost >= AGENCY.price ? plain.sort((a, b) => uses(b.station) - uses(a.station))[0] : undefined;
				if (best) {
					if (s.cash - AGENCY.price >= reserve && apply({ type: 'branch-room', station: best.station, room: AGENCY_ROOM }, now)) {
						res.spentOnGoals += AGENCY.price;
						today.branches += AGENCY.price;
						choose();
					}
				} else if (s.cash - cost >= reserve) {
					const owned = new Set(s.branches.map((b) => b.station));
					const counts = new Map<string, number>();
					for (const l of s.ledger) for (const x of [l.from, l.to]) if (x) counts.set(x, (counts.get(x) ?? 0) + 1);
					const cands = Object.values(net.stations)
						.filter((x) => !owned.has(x.id) && x.routes.some((rt) => isCityRail(net.routes.find((q) => q.id === rt)?.mode ?? 'bus')))
						.sort((a, b) => b.routes.length * 50 + (counts.get(b.id) ?? 0) - (a.routes.length * 50 + (counts.get(a.id) ?? 0)));
					const pickAt = st === 'cheapest' ? cands[cands.length - 1] : cands[0];
					if (pickAt && apply({ type: 'open-branch', station: pickAt.id }, now)) {
						res.spentOnGoals += cost;
						today.branches += cost;
						choose();
					}
				}
			}
			if (s.upgrades.charters && !s.charterLine) apply({ type: 'charter', routeId: CHARTER }, now);
			if (unlocked(CITY, tierIn(s, CITY), 'rules') && !s.rules.reroute) apply({ type: 'rules', rules: { reroute: true, liftOut: true, crowdLimit: 70 } }, now);
			if (unlocked(CITY, tierIn(s, CITY), 'mail')) for (const o of mailOffers(net, graph, weekOf(day))) apply({ type: 'sign-mail', offer: o }, now);
			// A long contract whenever there's room: the biggest bonus among those it may carry.
			if (process.env.BOOK !== '0') {
				const held = s.bookings?.length ?? 0;
				const offers = bookingOffers(net, graph, weekOf(day))
					.filter((o) => kindTier(CITY, o.kind) <= tierIn(s, CITY) && !bookingUsed(s, o.id))
					.sort((a, b) => b.bonus - a.bonus);
				if (offers[0] && held < (unlocked(CITY, tierIn(s, CITY), 'rules') ? 2 : 1) && apply({ type: 'sign-booking', offer: offers[0] }, now)) res.bookings.signed++;
			}
			const rescues = rescueContracts(net, graph, day, live);
			const free = slots(s.upgrades.depot) + perks(s).depot - depotUsed(s, CITY.id);
			if (free <= 0) continue;
			const { hour } = bostonClock(now);
			const liveJobs = liveContracts(net, graph, day, live, vs, now);
			const branchJobs = branchContracts(net, graph, day, s);
			// RUSH=0 leaves the rush jobs out, to compare with the balance before them.
			const rush = process.env.RUSH === '0' ? [] : rushJobs(net, graph, day, now);
			const loads = process.env.BOOK === '0' ? [] : bookingJobs(s, CITY.id, day);
			const avail = [...(s.ledger.length === 0 && starter ? [starter] : []), ...loads, ...rescues, ...rush, ...liveJobs, ...branchJobs, ...board]
				.filter(
					(c) =>
						!s.taken.includes(c.id) &&
						kindTier(CITY, c.kind) <= tierIn(s, CITY) &&
						(!c.needs || s.upgrades[c.needs.upgrade] >= c.needs.level) &&
						(!c.hours || (hour >= c.hours[0] && hour < c.hours[1])) &&
						(!c.open || (now >= c.open[0] && now <= c.open[1]))
				)
				.sort((a, b) => worth(b) - worth(a));
			if (st === 'careful') {
				// Looks over the best few jobs and takes the one worth most once its odds are counted.
				const looked = avail.slice(0, 6).map((c) => ({ c, opts: optionsForContract(s, ctx(now), c, live) })).filter((x) => x.opts.length);
				// Passes over a job with no way to make it in time while a better-timed one is on the board.
				const ranked = looked.map((x) => ({ c: x.c, ...carefulPick(x.opts, x.c, s) }));
				const fine = ranked.filter((r) => r.value >= 3);
				avail.splice(0, avail.length, ...(fine.length ? fine : ranked).map((r) => r.c));
			}
			for (const c of avail) {
				const opts = optionsForContract(s, ctx(now), c, live);
				if (!opts.length) continue;
				const o = (st === 'thinking' && thinkingPick(s, ctx(now), c, live)) || pickOption(st, opts, c, s);
				if (o.tariff > s.cash) continue;
				if (apply({ type: 'accept', contract: c, option: o, alerts: live }, now)) {
					if (process.env.DIAG) predicted.set(c.id, { service: o.service, minutes: o.minutes, legs: o.legs.length, window: s.shipments.find((x) => x.contract.id === c.id)?.window ?? c.windowMin, risk: o.risk });
					choose();
					modeOf.set(c.id, o.legs.some((l) => l.mode === 'ferry') ? 'boat' : o.legs.some((l) => l.mode === 'bus') ? 'bus' : 'rail');
					serviceOf.set(c.id, `${c.consignment ? 'big ' : ''}${o.service ?? 'standard'}`);
				if (lateSession && now >= lateSession[0]) res.lateTaken.push(c.id);
				break;
			}
			}
		}
		res.cash.push(s.cash);
		res.branches.push(s.branches.length);
		res.daily.push(today);
		for (let i = 0; i < sessions.length; i++) {
			const n = sessionChoices.get(i) ?? 0;
			res.decisions.push(n);
			if (!n) res.idleSessions++;
		}
		res.tierDays.forEach((v, i) => {
			if (v === null && tierIn(s, CITY) >= i) res.tierDays[i] = d + 1;
		});
		const ups = Object.values(s.upgrades).reduce((a, b) => a + b, 0);
		const news: string[] = [];
		if (tierIn(s, CITY) > seen.tier) news.push(`tier ${tierIn(s, CITY)}`);
		if (ups > seen.upgrades) news.push(`${ups - seen.upgrades} upgrade${ups - seen.upgrades > 1 ? 's' : ''}`);
		if (s.branches.length > seen.branches) news.push(`${s.branches.length - seen.branches} branch${s.branches.length - seen.branches > 1 ? 'es' : ''}`);
		if (s.medals.length > seen.medals) news.push(`medal ${s.medals.map((m) => m.routeId).slice(seen.medals).join('+')}`);
		if (s.milestones.length > seen.milestones) news.push(`milestone ${s.milestones.slice(seen.milestones).map((m) => m.id).join('+')}`);
		const fitted = piecesIn(s, CITY.id).length;
		if (fitted > seen.pieces) news.push(`showpiece ${fitted}`);
		seen.pieces = fitted;
		if (news.length) res.news.push({ day: d + 1, what: news.join(', ') });
		Object.assign(seen, { tier: tierIn(s, CITY), upgrades: ups, branches: s.branches.length, medals: s.medals.length, milestones: s.milestones.length });
	}
	const board = s.ledger.filter((l) => l.kind !== 'mail');
	res.deliveries = board.length;
	res.onTime = board.filter((l) => l.onTime).length;
	res.mailRuns = s.ledger.length - board.length;
	res.mailProfit = s.ledger.filter((l) => l.kind === 'mail').reduce((a, l) => a + l.payout - l.tariff, 0);
	res.byKind = Object.fromEntries(
		[...new Set(board.map((l) => l.kind))].map((k) => {
			const ks = board.filter((l) => l.kind === k);
			return [k, `${Math.round((100 * ks.filter((l) => l.onTime).length) / ks.length)}% of ${ks.length}`];
		})
	);
	res.profit = s.ledger.reduce((a, l) => a + l.payout - l.tariff, 0);
	res.upgrades = { ...s.upgrades };
	res.upkeep = totalRent(s);
	res.medals = s.medals.length;
	res.rescues = progressOf(s).rescues;
	res.career = careerRank(careerProfit(s)).rank.name;
	res.milestones = s.milestones.map((m) => m.id);
	res.events = s.ledger.filter((l) => l.event).length;
	if (process.env.DIAG) {
		console.log(`  [${st}] promised against actual:`);
		diag(s);
	}
	const lateRows = s.ledger.filter((l) => res.lateTaken.includes(l.contractId));
	if (res.lateTaken.length)
		console.log(
			`  [${st}] last-call jobs: ${res.lateTaken.length} taken, ${lateRows.length} delivered, ${lateRows.filter((l) => l.onTime).length} on time, profit $${lateRows.reduce((a, l) => a + l.payout - l.tariff, 0)}, minutes ${lateRows.map((l) => l.minutes).join(' ')}`
		);
	return res;
}

// How real are the route choices? Sample the board's contracts over a fortnight.
{
	const s0 = newGame(START, CITY.id);
	let n = 0,
		multi = 0,
		cheapFast = 0,
		cheapFastSafe = 0,
		cheapMissesWindow = 0;
	const tSpread: number[] = [],
		mSpread: number[] = [];
	for (let d = 0; d < 14; d++) {
		const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(START + d * 86_400_000 + 3600_000));
		for (const c of dailyBoard(net, graph, day)) {
			const o = optionsForContract(s0, { city: CITY, net, graph, now: START }, c);
			if (!o.length) continue;
			n++;
			if (o.length < 2) continue;
			multi++;
			const cheap = [...o].sort((a, b) => a.tariff - b.tariff || a.minutes - b.minutes)[0];
			const fast = Math.min(...o.map((x) => x.minutes)),
				safe = Math.min(...o.map((x) => x.risk));
			if (cheap.minutes === fast) cheapFast++;
			if (cheap.minutes === fast && cheap.risk === safe) cheapFastSafe++;
			if (cheap.minutes > c.windowMin) cheapMissesWindow++;
			tSpread.push(Math.max(...o.map((x) => x.tariff)) - Math.min(...o.map((x) => x.tariff)));
			mSpread.push(Math.max(...o.map((x) => x.minutes)) - Math.min(...o.map((x) => x.minutes)));
		}
	}
	const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
	const pct = (x: number) => `${Math.round((100 * x) / Math.max(1, multi))}%`;
	console.log(
		`Route choice over ${n} board contracts: ${multi} offer a choice; cheapest is also fastest ${pct(cheapFast)}, also fastest and safest ${pct(cheapFastSafe)}; cheapest misses the full-pay window ${pct(cheapMissesWindow)}; median spread $${med(tSpread)} and ${med(mSpread)} min.\n`
	);
}

// The same, for a company holding the Street routes and Harbor charters, over the whole board.
{
	const s0 = withTier(newGame(START, CITY.id), CITY, SIM === 'boston' ? tierIndex(CITY, 'harbor') : CITY.ladder.length - 1);
	let n = 0,
		multi = 0,
		cheapFast = 0,
		viaBus = 0,
		viaBoat = 0;
	const kinds = new Map<string, number>();
	for (let d = 0; d < 14; d++) {
		const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(START + d * 86_400_000 + 3600_000));
		for (const c of dailyBoard(net, graph, day)) {
			const o = optionsForContract(s0, { city: CITY, net, graph, now: START + 3 * 3600_000 }, c);
			if (!o.length) continue;
			n++;
			kinds.set(c.kind, (kinds.get(c.kind) ?? 0) + 1);
			if (o.some((x) => x.legs.some((l) => l.mode === 'bus'))) viaBus++;
			if (o.some((x) => x.legs.some((l) => l.mode === 'ferry'))) viaBoat++;
			if (o.length < 2) continue;
			multi++;
			const cheap = [...o].sort((a, b) => a.tariff - b.tariff || a.minutes - b.minutes)[0];
			if (cheap.minutes === Math.min(...o.map((x) => x.minutes))) cheapFast++;
		}
	}
	console.log(
		`With boats and buses: ${n} board contracts, ${multi} offer a choice; cheapest is also fastest ${Math.round((100 * cheapFast) / Math.max(1, multi))}%; a bus option on ${viaBus}, a boat option on ${viaBoat}; street jobs ${kinds.get('street') ?? 0}, harbor jobs ${kinds.get('harbor') ?? 0}.\n`
	);
}

const strategies = (process.env.STRATS ?? 'fastest,cheapest,safest,value').split(',') as Strategy[];
const SEEDS = (process.env.SEEDS ?? '11,23').split(',').map(Number);
console.log(
	`Simulating ${DAYS} days in ${CITY.name}, ${SEEDS.length} seeds per strategy, on ${REAL ? `the real network${net.schedule ? ' and timetable' : ''}` : 'the synthetic city'}. Sessions 8:00-8:40 and 18:00-18:45 Eastern.\n`
);
for (const st of strategies) {
	const rs = SEEDS.map((seed) => play(st, seed));
	const avg = (f: (r: Result) => number) => Math.round(rs.reduce((a, r) => a + f(r), 0) / rs.length);
	const firstPay = rs.map((r) => (r.firstPayMin === null ? 'none' : `${r.firstPayMin - 180} min`)).join(', ');
	const firstUp = rs.map((r) => (r.firstUpgradeMin === null ? 'none' : `${r.firstUpgradeMin - 180} min`)).join(', ');
	console.log(`== ${st}`);
	console.log(`  first payout after first session start: ${firstPay}`);
	console.log(`  first upgrade after first session start: ${firstUp}`);
	console.log(`  day each tier was reached (seed 1): ${rs[0].tierDays.map((d, i) => `T${i}:${d ?? '-'}`).join(' ')}`);
	console.log(`  board deliveries ${avg((r) => r.deliveries)}, on time ${avg((r) => (100 * r.onTime) / Math.max(1, r.deliveries))}%, mail runs ${avg((r) => r.mailRuns ?? 0)} for $${avg((r) => r.mailProfit ?? 0)}, profit $${avg((r) => r.profit)}, cash $${avg((r) => r.cash[r.cash.length - 1])}`);
	console.log(`  on time by kind (seed 1): ${JSON.stringify(rs[0].byKind)}`);
	console.log(`  cash by day (seed 1): ${rs[0].cash.join(' ')}`);
	console.log(`  upgrades (seed 1): ${JSON.stringify(rs[0].upgrades)}`);
	const r0 = rs[0];
	console.log(`  branches by day (seed 1): ${r0.branches.join(' ')}; upkeep now $${r0.upkeep}/day; spent on branches, the move and showpieces $${r0.spentOnGoals}`);
	console.log(`  career rank ${r0.career}; rescues ${r0.rescues}`);
	const bk = r0.bookings;
	console.log(
		`  long contracts: ${bk.signed} signed, ${bk.done} finished, ${bk.lapsed} lapsed, bonuses $${bk.bonus}; ${bk.detail.join('; ')}`
	);
	console.log(`  medals ${r0.medals}; live jobs done ${r0.events}; milestones ${r0.milestones.length}/${MILESTONES.length}: ${r0.milestones.join(' ')}`);
	const late = r0.news.filter((n) => n.day > 10);
	const lateGaps = late.map((n, i) => n.day - (i ? late[i - 1].day : 10));
	console.log(`  days with something new: ${r0.news.length} of ${DAYS}; after day 10 longest gap ${Math.max(0, ...lateGaps, DAYS - (late.at(-1)?.day ?? 10))} days`);
	console.log(`  news (seed 1): ${r0.news.map((n) => `d${n.day} ${n.what}`).join('; ')}`);
	const wk = (xs: number[]) => Array.from({ length: Math.ceil(xs.length / 7) }, (_, w) => Math.round(xs.slice(w * 7, w * 7 + 7).reduce((a, b) => a + b, 0) / Math.min(7, xs.length - w * 7)));
	// The move downtown's price: a week of the income at the charter that offers it (audit/09).
	const at = CITY.ladder.findIndex((t) => t.features?.includes('headquarters'));
	if (at >= 0)
		for (const [i, r] of rs.entries()) {
			const d0 = r.tierDays[at];
			const week = d0 ? r.daily.slice(d0 - 1, d0 + 6) : [];
			const perDay = week.length ? Math.round(week.reduce((a, x) => a + x.profit - x.rent, 0) / week.length) : 0;
			console.log(
				`  at the move (seed ${SEEDS[i]}): ${CITY.ladder[at].name} on day ${d0 ?? '-'}, then $${perDay} a day for ${week.length} days (a week $${perDay * 7}); price $${moveCost(CITY)}; bought on day ${r.movedDay ?? '-'}`
			);
		}
	console.log(`  per day, week by week (seed 1): profit ${wk(r0.daily.map((x) => x.profit)).join(' ')} | upgrades ${wk(r0.daily.map((x) => x.upgrades)).join(' ')} | branches ${wk(r0.daily.map((x) => x.branches)).join(' ')} | showpieces ${wk(r0.daily.map((x) => x.pieces)).join(' ')} | rent ${wk(r0.daily.map((x) => x.rent)).join(' ')}`);
	console.log(`  branches closed for rent (seed 1): ${r0.daily.reduce((a, x) => a + x.closed, 0)}${AWAY.length === 2 ? `; cash before/after away: $${r0.cash[AWAY[0] - 2]} / $${r0.cash[AWAY[1] - 1]}, branches ${r0.branches[AWAY[0] - 2]} / ${r0.branches[AWAY[1] - 1]}` : ''}`);
	console.log(`  by mode (seed 1): ${Object.entries(r0.modes).map(([m, e]) => `${m} ${e.n} jobs, ${Math.round((100 * e.onTime) / e.n)}% on time, $${Math.round(e.profit / e.n)} each`).join('; ')}`);
	const dec = r0.decisions;
	console.log(`  choices per session (seed 1): median ${[...dec].sort((a, b) => a - b)[Math.floor(dec.length / 2)]}, sessions with nothing to do ${r0.idleSessions} of ${dec.length}\n`);
}
void WAIT;
