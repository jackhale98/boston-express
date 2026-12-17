// Balance simulator. Replays synthetic days of trains (realistic headways, random delays, injected
// suspensions and elevator outages) through the real engine, with simple bots for player strategies.
// Run: node scripts/sim/run.ts [days]
import { dailyBoard, mailOffers, rescueContracts, starterContract } from '../../src/lib/game/contracts.ts';
import {
	basePay,
	newGame,
	optionsForContract,
	settle,
	slots,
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
import { bostonClock, kindTier, upgradeTier, weekOf, type UpgradeKey } from '../../src/lib/game/meta.ts';
import { buildGraph, legMinutes, WAIT } from '../../src/lib/game/routing.ts';
import { haversineKm } from '../../src/lib/geo.ts';
import { cityNet } from './city.ts';
import { scheduleDay, vehiclesAt } from './trains.ts';

const DAYS = Number(process.argv[2] ?? 14);
const net = cityNet();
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
type Strategy = 'fastest' | 'cheapest' | 'safest' | 'value';
const PRIORITY: Record<Strategy, UpgradeKey[]> = {
	fastest: ['porters', 'depot', 'telegraph', 'wagons', 'charters', 'cold', 'hoist', 'insurance'],
	cheapest: ['depot', 'porters', 'charters', 'insurance', 'wagons', 'telegraph', 'cold', 'hoist'],
	safest: ['insurance', 'porters', 'depot', 'wagons', 'hoist', 'telegraph', 'cold', 'charters'],
	value: ['depot', 'porters', 'telegraph', 'wagons', 'cold', 'insurance', 'hoist', 'charters']
};
function pickOption(st: Strategy, opts: RouteOption[], c: Contract): RouteOption {
	const by = (f: (o: RouteOption) => number) => [...opts].sort((a, b) => f(a) - f(b))[0];
	if (st === 'fastest') return by((o) => o.minutes);
	if (st === 'cheapest') return by((o) => o.tariff);
	if (st === 'safest') return by((o) => o.risk);
	return by((o) => -(basePay(c) * (o.minutes <= c.windowMin ? 1.2 : 0.7) * (1 - o.risk * 0.6) - o.tariff));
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
	byKind?: Record<string, string>;
}

function play(st: Strategy, seed: number): Result {
	const r = rng(seed);
	let s: GameState = newGame(START);
	const ctx = (now: number): Ctx => ({ net, graph, now });
	const res: Result = { strategy: st, firstPayMin: null, firstUpgradeMin: null, tierDays: Array(7).fill(null), cash: [], deliveries: 0, onTime: 0, profit: 0, upgrades: {} };
	const apply = (ev: GameEvent, now: number) => {
		try {
			s = settle(s, ev, ctx(now));
			return true;
		} catch {
			return false;
		}
	};
	for (let d = 0; d < DAYS; d++) {
		const dayStart = START + d * 86_400_000;
		const runs = scheduleDay(dayStart, r);
		const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(dayStart + 3600_000));
		const board = dailyBoard(net, graph, day);
		const starter = starterContract(net, graph, day);
		// Disruptions: half of days lose a stretch of one line for 45 minutes; some days an elevator fails.
		const alerts: { a: AlertView; from: number; to: number }[] = [];
		if (r() < 0.5) {
			const line = ['Red', 'Orange', 'Blue', 'Green'][Math.floor(r() * 4)];
			const pat = net.patterns.find((p) => p.routeId === line)!;
			const i = 1 + Math.floor(r() * (pat.stops.length - 3));
			const from = dayStart + (2 + r() * 14) * 3600_000;
			alerts.push({ a: { id: `s${d}`, effect: r() < 0.5 ? 'SUSPENSION' : 'SHUTTLE', severity: 7, routes: [line], stops: pat.stops.slice(i, i + 3), short: 'Service suspended', lifecycle: 'NEW' }, from, to: from + 45 * 60_000 });
		}
		if (r() < 0.3) alerts.push({ a: { id: `e${d}`, effect: 'ELEVATOR_CLOSURE', severity: 3, routes: [], stops: ['Dtx'], short: 'Elevator out', lifecycle: 'NEW' }, from: dayStart, to: dayStart + 86_400_000 });
		const sessions = [
			[dayStart + 3 * 3600_000, dayStart + 3.67 * 3600_000], // 8:00 to 8:40
			[dayStart + 13 * 3600_000, dayStart + 13.75 * 3600_000] // 18:00 to 18:45
		];
		for (let now = dayStart; now < dayStart + 20 * 3600_000; now += 20_000) {
			const live = alerts.filter((x) => now >= x.from && now < x.to).map((x) => x.a);
			const blocked = new Set(live.filter((a) => a.effect === 'SUSPENSION' && !a.stops.length).flatMap((a) => a.routes));
			const vs = vehiclesAt(runs, now, blocked).filter((v) => !live.some((a) => (a.effect === 'SUSPENSION' || a.effect === 'SHUTTLE') && a.routes.includes(v.routeId) && v.stop && a.stops.includes(v.stop)));
			const paidBefore = s.ledger.length;
			apply({ type: 'tick', vehicles: vs, alerts: live }, now);
			if (!paidBefore && s.ledger.length) res.firstPayMin = Math.round((now - START) / 60_000);
			const inSession = sessions.some(([a, b]) => now >= a && now < b);
			if (!inSession || (now - dayStart) % (5 * 60_000) !== 0) continue;
			// Act: reroute anything held, buy upgrades, take work.
			for (const sh of s.shipments) if (sh.status === 'active' && sh.stranded) apply({ type: 'reroute', shipmentId: sh.id, avoidRoutes: live.flatMap((a) => a.routes) }, now);
			for (const k of PRIORITY[st]) {
				if (upgradeTier(k) > s.tier || s.upgrades[k] >= UPGRADES[k].max) continue;
				const cost = upgradeCost(k, s.upgrades[k]);
				if (s.cash - cost >= 40 && apply({ type: 'buy', upgrade: k }, now)) {
					res.firstUpgradeMin ??= Math.round((now - START) / 60_000);
					break;
				}
			}
			if (s.upgrades.charters && !s.charterLine) apply({ type: 'charter', routeId: 'Red' }, now);
			if (s.tier >= 5 && !s.rules.reroute) apply({ type: 'rules', rules: { reroute: true, liftOut: true, crowdLimit: 70 } }, now);
			if (s.tier >= 4) for (const o of mailOffers(net, graph, weekOf(day))) apply({ type: 'sign-mail', offer: o }, now);
			const rescues = rescueContracts(net, graph, day, live);
			const free = slots(s.upgrades.depot) - s.shipments.filter((x) => x.status === 'active' && x.contract.kind !== 'mail').length;
			if (free <= 0) continue;
			const { hour } = bostonClock(now);
			const avail = [...(s.ledger.length === 0 && starter ? [starter] : []), ...rescues, ...board]
				.filter((c) => !s.taken.includes(c.id) && kindTier(c.kind) <= s.tier && (!c.hours || (hour >= c.hours[0] && hour < c.hours[1])))
				.sort((a, b) => basePay(b) - basePay(a));
			for (const c of avail) {
				const opts = optionsForContract(s, ctx(now), c, live);
				if (!opts.length) continue;
				const o = pickOption(st, opts, c);
				if (o.tariff > s.cash) continue;
				if (apply({ type: 'accept', contract: c, option: o, alerts: live }, now)) break;
			}
		}
		res.cash.push(s.cash);
		res.tierDays.forEach((v, i) => {
			if (v === null && s.tier >= i) res.tierDays[i] = d + 1;
		});
	}
	const board = s.ledger.filter((l) => l.kind !== 'mail');
	res.deliveries = board.length;
	res.onTime = board.filter((l) => l.onTime).length;
	res.mailRuns = s.ledger.length - board.length;
	res.byKind = Object.fromEntries(
		[...new Set(board.map((l) => l.kind))].map((k) => {
			const ks = board.filter((l) => l.kind === k);
			return [k, `${Math.round((100 * ks.filter((l) => l.onTime).length) / ks.length)}% of ${ks.length}`];
		})
	);
	res.profit = s.ledger.reduce((a, l) => a + l.payout - l.tariff, 0);
	res.upgrades = { ...s.upgrades };
	return res;
}

const strategies: Strategy[] = ['fastest', 'cheapest', 'safest', 'value'];
const SEEDS = (process.env.SEEDS ?? '11,23').split(',').map(Number);
console.log(`Simulating ${DAYS} days, ${SEEDS.length} seeds per strategy. Sessions 8:00-8:40 and 18:00-18:45 Boston time.\n`);
for (const st of strategies) {
	const rs = SEEDS.map((seed) => play(st, seed));
	const avg = (f: (r: Result) => number) => Math.round(rs.reduce((a, r) => a + f(r), 0) / rs.length);
	const firstPay = rs.map((r) => (r.firstPayMin === null ? 'none' : `${r.firstPayMin - 180} min`)).join(', ');
	const firstUp = rs.map((r) => (r.firstUpgradeMin === null ? 'none' : `${r.firstUpgradeMin - 180} min`)).join(', ');
	console.log(`== ${st}`);
	console.log(`  first payout after first session start: ${firstPay}`);
	console.log(`  first upgrade after first session start: ${firstUp}`);
	console.log(`  day each tier was reached (seed 1): ${rs[0].tierDays.map((d, i) => `T${i}:${d ?? '-'}`).join(' ')}`);
	console.log(`  board deliveries ${avg((r) => r.deliveries)}, on time ${avg((r) => (100 * r.onTime) / Math.max(1, r.deliveries))}%, mail runs ${avg((r) => r.mailRuns ?? 0)}, profit $${avg((r) => r.profit)}, cash $${avg((r) => r.cash[r.cash.length - 1])}`);
	console.log(`  on time by kind (seed 1): ${JSON.stringify(rs[0].byKind)}`);
	console.log(`  cash by day (seed 1): ${rs[0].cash.join(' ')}`);
	console.log(`  upgrades (seed 1): ${JSON.stringify(rs[0].upgrades)}\n`);
}
void WAIT;
