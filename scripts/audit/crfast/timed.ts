// Audit 11 section 7: Commuter Rail timed by the player, and with the subway down. For each in-town job where an
// in-town Commuter Rail way exists (find.ts), every minute the job can be taken is tried: every way (the planner's
// and the FORCE railroad ways) is re-timed for that minute (replanOption), accepted by the engine (tariff, posted
// deadline, any allowance for trouble in force) and played out on D1 timing, railroads by their actual next train
// (EXACT). Then: the minute that makes the railroad way best, the best other way at that same minute, and the best
// other way at its own best minute, each played out again on fresh draws (NFINAL) so the pick isn't flattered.
// SCEN: none | parallel (each job's parallel subway stretch suspended) | shuttle (the same stretch on replacement
// buses, the engine's shuttle handling). Simulator only, today's rules.
//   OUT=timed.json SCEN=none node scripts/audit/crfast/timed.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { C, CITY, E, P, PACK, Rt, S, STAGES, company, ctxAt, crLegs, crTown, graph, legsKey, localHour, modeClass, net, playOut, seedOf, takeable, waysAt } from './setup.ts';
const JOBS = JSON.parse(readFileSync(process.env.JOBS ?? 'crjobs.json', 'utf8'));
const SCEN = process.env.SCEN ?? 'none';
const STEP = Number(process.env.STEP ?? 1);
const NSCAN = Number(process.env.NSCAN ?? 80);
const NFINAL = Number(process.env.NFINAL ?? 1000);
const FIRST = Number(process.env.FIRST ?? 6),
	LAST = Number(process.env.LAST ?? 22);

// The subway stretch running beside each job's railroad leg, and the way it is shut. The ends still see trains from
// outside the stretch (AlertView.ends), as the MBTA's own alerts do.
const STRETCH: Record<string, { route: string; stops: string[]; label: string }> = {
	'red-porter-park': { route: 'Red', stops: ['place-portr', 'place-harsq', 'place-cntsq', 'place-knncl', 'place-chmnl', 'place-pktrm'], label: 'Red, Porter–Park Street' },
	'orange-dtx-jackson': { route: 'Orange', stops: ['place-dwnxg', 'place-chncl', 'place-tumnl', 'place-bbsta', 'place-masta', 'place-rugg', 'place-rcmnl', 'place-jaksn'], label: 'Orange, Downtown Crossing–Jackson Square' },
	'orange-bb-fh': { route: 'Orange', stops: ['place-bbsta', 'place-masta', 'place-rugg', 'place-rcmnl', 'place-jaksn', 'place-sbmnl', 'place-grnst', 'place-forhl'], label: 'Orange, Back Bay–Forest Hills' }
};
// Which stretch is parallel to each job's railroad leg (by the railroad leg's ends).
const parallelOf = (crKey: string) =>
	/CR-Fitchburg/.test(crKey) ? 'red-porter-park' : /place-sstat>place-forhl|place-forhl>place-sstat|place-sstat>place-bbsta/.test(crKey) ? 'orange-dtx-jackson' : 'orange-bb-fh';

/** The replacement buses for a stretch: each hop twice the train's scheduled minutes plus a minute at the stop, a bus every 6 minutes. */
function shuttleFor(route: string, stops: string[]) {
	const hops: number[] = [];
	for (let i = 0; i < stops.length - 1; i++) {
		const e = (graph[stops[i]] ?? []).find((x: any) => x.routeId === route && x.to === stops[i + 1]);
		hops.push(Math.round(2 * (e?.minutes ?? 2) + 1));
	}
	const back = [...stops].reverse();
	const hopsBack: number[] = [];
	for (let i = 0; i < back.length - 1; i++) {
		const e = (graph[back[i]] ?? []).find((x: any) => x.routeId === route && x.to === back[i + 1]);
		hopsBack.push(Math.round(2 * (e?.minutes ?? 2) + 1));
	}
	return [
		{ stops, hops, headway: 6 },
		{ stops: back, hops: hopsBack, headway: 6 }
	];
}
function alertsFor(stretch: string | null): { alerts: any[]; shuttles: any[] } {
	if (!stretch || SCEN === 'none' || CITY !== 'boston') return { alerts: [], shuttles: [] };
	const x = STRETCH[stretch];
	const a: any = { id: `audit-${stretch}`, effect: SCEN === 'shuttle' ? 'SHUTTLE' : 'SUSPENSION', severity: 7, routes: [x.route], stops: x.stops, ends: [x.stops[0], x.stops[x.stops.length - 1]], short: 'Service suspended', lifecycle: 'ONGOING' };
	if (SCEN === 'shuttle') a.shuttle = shuttleFor(x.route, x.stops);
	return { alerts: [a], shuttles: a.shuttle ?? [] };
}

/** The job as posted, from its board (or its rush slot). */
function contractOf(f: any) {
	const board = C.dailyBoard(net, graph, f.day);
	const c = board.find((x: any) => x.id === f.job);
	if (c) return c;
	const k = Number(/#rush(\d+)$/.exec(f.job)![1]);
	return C.rushJob(net, graph, f.day, k);
}
/** The minutes it can be taken: a rush job's open hour, a job's hours, or FIRST to LAST on its day. */
function minutesOf(c: any, day: string): number[] {
	const out: number[] = [];
	const a = c.open ? c.open[0] : Date.parse(`${day}T00:00:00-05:00`) + FIRST * 3600_000;
	const b = c.open ? c.open[1] : Date.parse(`${day}T00:00:00-05:00`) + LAST * 3600_000;
	for (let t = a; t <= b; t += STEP * 60_000) if (takeable(c, t)) out.push(t);
	return out;
}
const hhmm = (t: number) => {
	const h = localHour(t);
	return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
};

const pairs = new Map<string, any>();
for (const f of JOBS) pairs.set(`${f.stage}|${f.job}`, f);
const results: any[] = [];
for (const [k, f] of pairs) {
	if (process.env.ONLY && !k.includes(process.env.ONLY)) continue;
	const t0 = Date.now();
	const c = contractOf(f);
	const st = STAGES[f.stage];
	const mins = minutesOf(c, f.day);
	const stretch = CITY === 'boston' ? parallelOf(f.cr[0]) : null;
	const { alerts, shuttles } = alertsFor(stretch);
	const s = company(st, mins[0]);
	// Every way it might go, found at the half hours over its hours (and at its first minute).
	const ways = new Map<string, any>();
	for (let i = 0; i < mins.length; i += Math.max(1, Math.round(30 / STEP))) {
		const ctx = ctxAt(mins[i], shuttles);
		for (const o of waysAt(s, ctx, c, alerts)) {
			const key = `${o.service}|${legsKey(o.legs)}`;
			if (!ways.has(key)) ways.set(key, { legs: o.legs, service: o.service ?? 'standard', forced: !!o.forced, key });
		}
	}
	const W = [...ways.values()];
	// Each minute: every way's expected profit, on common draws (the way's own seed) so minutes compare fairly.
	const perMin: { t: number; cr: { ev: number; key: string } | null; other: { ev: number; key: string } | null }[] = [];
	const evalAll = (t: number, n: number, salt: number, filter: (w: any) => boolean) => {
		const ctx = ctxAt(t, shuttles);
		const out: any[] = [];
		// A way replanOption can't rebuild (the harbor job's boat-and-railroad way): the planner's own, found at this minute.
		let planned: Map<string, any> | null = null;
		for (const w of W) {
			if (!filter(w)) continue;
			let o = P.replanOption(s, ctx, c, w, alerts);
			if (!o) {
				planned ??= new Map(waysAt(s, ctx, c, alerts).map((x: any) => [`${x.service}|${legsKey(x.legs)}`, x]));
				o = planned.get(w.key);
			}
			if (!o) continue;
			const r = playOut(s, ctx, c, o, alerts, n, seedOf(o.legs) + salt);
			if (!r) continue;
			out.push({ ...r, key: w.key, forced: w.forced, svc: w.service, cls: modeClass(o.legs), cr: crLegs(o.legs).length > 0, crTown: crTown(o.legs), min: o.minutes, legs: o.legs });
		}
		return out;
	};
	for (const t of mins) {
		const xs = evalAll(t, NSCAN, 0, () => true);
		const best = (ys: any[]) => (ys.length ? ys.reduce((a, b) => (b.ev > a.ev ? b : a)) : null);
		const cr = best(xs.filter((x) => x.crTown));
		const other = best(xs.filter((x) => !x.cr));
		perMin.push({ t, cr: cr && { ev: cr.ev, key: cr.key }, other: other && { ev: other.ev, key: other.key } });
	}
	const withCR = perMin.filter((m) => m.cr);
	if (!withCR.length) {
		results.push({ stage: f.stage, job: f.job, kind: f.kind, from: c.from, to: c.to, scen: SCEN, stretch, noCR: true, minutes: perMin.length, ways: W.length });
		console.error(k, 'no CR way runs', (Date.now() - t0) / 1000);
		continue;
	}
	const tCR = withCR.reduce((a, b) => (b.cr!.ev > a.cr!.ev ? b : a));
	const withOther = perMin.filter((m) => m.other);
	const tOther = withOther.length ? withOther.reduce((a, b) => (b.other!.ev > a.other!.ev ? b : a)) : null;
	// Fresh draws at the chosen minutes: the railroad way chosen, and every other way (the best of them).
	const salt = 7919;
	const strip = (x: any) => x && { ev: x.ev, pay: x.pay, on: x.on, p50: x.p50, p90: x.p90, tariff: x.tariff, win: x.win, allowance: x.allowance, svc: x.svc, cls: x.cls, key: x.key, forced: x.forced, min: x.min };
	const bestOf = (ys: any[]) => (ys.length ? ys.reduce((a, b) => (b.ev > a.ev ? b : a)) : null);
	const crAt = evalAll(tCR.t, NFINAL, salt, (w) => w.key === tCR.cr!.key)[0];
	const otherSame = bestOf(evalAll(tCR.t, NFINAL, salt, (w) => !crLegs(w.legs).length));
	// Would the card offer it then: is the railroad way on the job's shortlist at that minute?
	let crShown = false;
	try {
		crShown = E.optionsForContract(s, ctxAt(tCR.t, shuttles), c, alerts, false).some((o: any) => `${o.service}|${legsKey(o.legs)}` === tCR.cr!.key);
	} catch {}
	const otherOwn = tOther ? bestOf(evalAll(tOther.t, NFINAL, salt, (w) => !crLegs(w.legs).length)) : null;
	// The railroad train it is timed for: the legs walked through at their expected times (the subway's usual
	// wait, the railroad's next scheduled train), and how long the cargo is expected to stand on its platform.
	const go = P.gaugeOptions(s, tCR.t, { service: crAt.svc }, alerts, c.crates, PACK.timezone);
	let tt = tCR.t,
		dep: number | null = null,
		platform: number | null = null,
		crFrom = '';
	for (let i = 0; i < crAt.legs.length; i++) {
		const l = crAt.legs[i];
		tt += ((i > 0 ? go.handling : 0) + Rt.doorMinutes(l, crAt.svc)) * 60_000;
		if (l.routeId === Rt.WALK) {
			tt += l.minutes * 60_000;
			continue;
		}
		const tm = crAt.svc === 'priority' ? Rt.boardTiming(l, tt, 'priority') : Rt.legTiming(l, tt);
		if (dep === null && l.mode === 'commuter') {
			dep = tt + tm.wait * 60_000;
			platform = tm.wait;
			crFrom = net.stations[l.from]?.name;
		}
		tt += (tm.wait + tm.ride) * 60_000;
	}
	results.push({
		stage: f.stage,
		job: f.job,
		kind: f.kind,
		from: c.from,
		to: c.to,
		fromName: net.stations[c.from]?.name,
		toName: net.stations[c.to]?.name,
		V: E.jobValue(c),
		scen: SCEN,
		stretch,
		minutes: perMin.length,
		ways: W.length,
		crWays: W.filter((w) => crTown(w.legs)).length,
		forcedCR: W.filter((w) => crTown(w.legs) && w.forced).length,
		tCR: hhmm(tCR.t),
		tOther: tOther && hhmm(tOther.t),
		band: S.BANDS[S.bandAt(tCR.t, PACK.timezone)].id,
		crBoard: `${crFrom} ${dep ? hhmm(dep) : '?'}`,
		crLeadMin: dep ? Math.round((dep - tCR.t) / 60_000) : null,
		crPlatformMin: platform === null ? null : Math.round(platform),
		crShown,
		cr: strip(crAt),
		otherSame: strip(otherSame),
		otherOwn: strip(otherOwn),
		// Share of the minutes it can be taken where the best railroad way beats every other way then (scan draws).
		crWinsShare: perMin.filter((m) => m.cr && (!m.other || m.cr.ev > m.other.ev)).length / perMin.length,
		crRunsShare: withCR.length / perMin.length,
		crBeatsOwnBest: perMin.filter((m) => m.cr && tOther && m.cr.ev > tOther.other!.ev).length
	});
	console.error(k, SCEN, `${((Date.now() - t0) / 1000).toFixed(0)}s`, 'ways', W.length, 'CR at', hhmm(tCR.t), Math.round(crAt.ev), 'other same', otherSame && Math.round(otherSame.ev), 'other own', tOther && hhmm(tOther.t), otherOwn && Math.round(otherOwn.ev));
}
const out = process.env.OUT ?? 'timed.json';
writeFileSync(out, JSON.stringify(results, null, 1));
console.log('pairs', results.length, '->', out);
