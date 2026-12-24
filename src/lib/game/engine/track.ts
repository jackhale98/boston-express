// On track or not, and where the cargo is right now.
import type { Network } from '../../network.svelte';
import { cityPack } from '../meta.ts';
import { type Leg, WALK, boardTiming, doorMinutes, estimateMinutes, lastTrains, legTiming, rideFor, serviceNow } from '../routing.ts';
import { lastTrainsMinute, NIGHT_END, activeMinutes, bostonMinute, clockWords, endOfServiceWords, lastCall, serviceOver } from './clock.ts';
import { changeMinutes } from './movement.ts';
import { payAt } from './pay.ts';
import { routeOptionsFor } from './planning.ts';
import { beat } from './story.ts';
import { cap, log, name, routeName } from './text.ts';
import { etaSpread, handlingMinutes } from './tuning.ts';
import { levelsIn } from './levels.ts';
import type { AlertView, Ctx, GameState, Lot, Shipment, VehicleView } from './types.ts';

// ---------- on track or not ----------

export type Track = 'ontrack' | 'close' | 'late' | 'stranded' | 'night' | 'lastcall';

export interface Projection {
	status: Track;
	etaMin: number; // central estimate, minutes from now until the last crate arrives
	lowMin: number; // the range the telegraph can vouch for
	highMin: number;
	spareMin: number; // window minus projected total; negative means over
	pay: number; // projected payout at the central estimate
	fullPay: number; // what it would pay on time
	live: boolean; // live train predictions were used
	/** Set while the trains are stopped for the night: the projection is from the morning restart. */
	resumesAt?: number;
	/** Racing the last trains: minutes to spare before service ends (negative: it won't make it). */
	endSpareMin?: number;
	/** Tonight's end of service, in words. */
	endWords?: string;
	/** The leg whose last train will have gone by the time the cargo gets to it (an index into that lot's legs), and when its next one leaves. */
	missed?: { lot: string; leg: number; resumesAt: number };
}



/**
 * Project the delivery from the live state: where each lot is, how much of its current leg is left,
 * the legs after it, handling at each change, and live arrival predictions when the telegraph has them.
 * `predicted` maps a lot id to a predicted arrival time (ms): for a lot aboard a train, the train's at the end of
 * its current leg; for one on the platform or changing, its next train's there (game/predicted.ts). Only the app
 * passes it, for the card: the engine's own projection (checkTrack) goes without, so settling stays deterministic.
 */
export function projection(
	s: GameState,
	sh: Shipment,
	now: number,
	vehicles: Record<string, VehicleView> = {},
	predicted: Record<string, number> = {}
): Projection {
	const change = changeMinutes(s, sh);
	// At a change before a leg: the porters' time and, for economy, its turn at the door (and any cut-off).
	const handling = (l: Leg) => change + doorMinutes(l, sh.service);
	let eta = 0;
	let live = false;
	// Cargo aboard a train with changes still to make: the rest of its way, from when it can board the next.
	const onward: { legs: Lot['legs']; at: number; lot: string; from: number }[] = [];
	for (const lot of sh.lots) {
		if (lot.state === 'delivered') continue;
		const legs = lot.legs.slice(lot.leg);
		const cur = legs[0];
		let m = 0;
		// With no live data for its line, reckoned from when there last was some: it is caught up from there.
		const at = lot.silent ?? now;
		// A hand delivery the player hasn't said which train it's on: taken as on the platform since the pickup,
		// waiting for its first train, not as already aboard one.
		const onFoot = lot.state === 'riding' && lot.vehicleId === 'messenger';
		if (lot.state === 'riding' && !onFoot) {
			const p = s.upgrades.telegraph >= 1 ? predicted[lot.id] : undefined;
			if (p) {
				m += Math.max(0, (p - at) / 60_000);
				live = true;
			} else if (lot.vehicleId === 'cart') {
				m += Math.max(0, (lot.rideMinutes ?? cur.minutes) - (at - (lot.boardedAt ?? at)) / 60_000);
			} else {
				const v = lot.vehicleId ? vehicles[lot.vehicleId] : undefined;
				const i = v?.stop ? cur.stops.indexOf(v.stop) : -1;
				const hops = cur.stops.length - 1;
				// The leg's run time at this hour's pace (rush-hour traffic, night running), as the timetable has it,
				// counted down minute by minute from boarding. Where the train says where it is, the count is kept within
				// a stop of that: a train held between stations shows as late, without the estimate jumping at each stop.
				const ride = rideFor(cur, lot.boardedAt ?? at);
				const left = Math.max(0, ride - (at - (lot.boardedAt ?? at)) / 60_000);
				if (i >= 0 && hops > 0) {
					const hop = ride / hops;
					const byPlace = hop * (hops - i + (v!.status === 'STOPPED_AT' ? 0 : 0.5));
					m += Math.min(byPlace + hop, Math.max(byPlace - hop, left));
				} else m += left;
			}
			if (legs.length > 1) onward.push({ legs: legs.slice(1), at: at + (m + handling(legs[1])) * 60_000, lot: lot.id, from: lot.leg + 1 });
		} else {
			if (lot.state === 'handling') m += Math.max(0, (lot.readyAt - at) / 60_000);
			// On the platform since it was ready: the rest of the wait for its train, not a fresh one every tick.
			const waited = onFoot ? Math.max(0, (at - (lot.boardedAt ?? at)) / 60_000) : lot.state === 'waiting' ? Math.max(0, (at - lot.readyAt) / 60_000) : 0;
			const from = at + m * 60_000;
			const t = boardTiming(cur, from, sh.service, waited);
			// With the telegraph, the next train it can board as the agency predicts it, in place of the timetable's wait
			// (economy still lets the packed ones go by). Not for a priority railroad train held for it, which goes at once.
			const p = s.upgrades.telegraph >= 1 && !onFoot ? predicted[lot.id] : undefined;
			const base = p !== undefined ? legTiming(cur, from, waited).wait : 0;
			if (p !== undefined && !(sh.service === 'priority' && t.wait === 0 && base > 0)) {
				m += Math.max(0, (p - from) / 60_000 + t.wait - base) + t.ride;
				live = true;
			} else m += t.wait + t.ride;
		}
		// The rest by the timetable of the hour each leg starts (a railroad's by its next train).
		for (const l of legs.slice(1)) {
			m += handling(l);
			const t = boardTiming(l, at + m * 60_000, sh.service);
			m += t.wait + t.ride;
		}
		m = Math.max(0, m - (now - at) / 60_000);
		eta = Math.max(eta, m);
	}
	const elapsed = activeMinutes(sh, now);
	const spread = etaSpread(s.upgrades.telegraph) * (live ? 0.6 : 1);
	let spare = sh.window - (elapsed + eta);
	let pay = payAt(s, sh, elapsed + eta).pay;
	// The trains have stopped, or the cargo's next train has stopped running for the night.
	const city = cityPack(sh.city ?? s.city);
	const m = bostonMinute(now, city.timezone);
	const waiting = sh.lots.filter((l) => l.state === 'waiting' || l.state === 'handling');
	const waitingOn = new Set(waiting.map((l) => l.legs[l.leg].routeId));
	const anyVehicles = Object.keys(vehicles).length > 0;
	const lastGone =
		!city.allNight &&
		m >= lastTrainsMinute(now, city.timezone) &&
		m < NIGHT_END &&
		anyVehicles &&
		waitingOn.size > 0 &&
		[...waitingOn].every((r) => r !== WALK && !Object.values(vehicles).some((v) => v.routeId === r));
	// By the timetable where it's in: each waiting lot's next line, running or not, and its real last trains.
	const nexts = waiting.map((l) => serviceNow(l.legs[l.leg], now));
	const timed = nexts.some((x) => x !== null);
	const stopped = nexts.filter((x): x is { open: false; resumes: number } => !!x && !x.open);
	const night = waiting.length > 0 && (timed ? stopped.length > 0 : serviceOver(now, city) || lastGone);
	let resumesAt: number | undefined;
	let missed: Projection['missed'];
	let endSpareMin: number | undefined;
	let endAt: number | undefined;
	if (night) {
		if (timed) {
			// The ETA already waits for the morning's first train (legTiming); say when that is.
			resumesAt = Math.max(...stopped.map((x) => x.resumes));
		} else {
			// It moves again with the first trains; the clock keeps running until then.
			resumesAt = now + Math.max(0, NIGHT_END - m) * 60_000;
			const total = activeMinutes(sh, resumesAt) + eta;
			spare = sh.window - total;
			pay = payAt(s, sh, total).pay;
		}
	} else if (!sh.stranded && (waiting.length || onward.length)) {
		// The tightest connection with tonight's last trains, for cargo waiting to board and for cargo aboard
		// a train that still has to change (its next line may stop before it gets there).
		let worst: number | undefined;
		const check = (legs: Lot['legs'], at: number, lot: string, from: number) => {
			const call = lastTrains(legs, change, at, sh.service, false);
			if (call && call.minutesLeft < (worst ?? Infinity)) {
				worst = call.minutesLeft;
				endAt = call.lastAt;
			}
			if (call?.status === 'miss' && call.leg !== undefined && call.resumes && !missed) missed = { lot, leg: from + call.leg, resumesAt: call.resumes };
		};
		if (timed) for (const l of waiting) check(l.legs.slice(l.leg), l.state === 'handling' ? Math.max(now, l.readyAt) : now, l.id, l.leg);
		for (const o of onward) check(o.legs, o.at, o.lot, o.from);
		if (worst !== undefined) endSpareMin = Math.round(worst);
		else if (!timed && waiting.length) {
			const call = lastCall(now, eta, city);
			if (call) endSpareMin = Math.round(call.minutesLeft - eta);
		}
	}
	const status: Track = sh.stranded
		? 'stranded'
		: night
			? 'night'
			: endSpareMin !== undefined
				? 'lastcall'
				: // Late once it's a whole minute over (rounding a few seconds over to "0 min over" says nothing).
					spare <= -1
					? 'late'
					: spare < 0.1 * sh.window
						? 'close'
						: 'ontrack';
	return {
		status,
		etaMin: Math.round(eta),
		lowMin: Math.max(0, Math.round(eta * (1 - spread))),
		highMin: Math.round(eta * (1 + spread) + 0.5),
		spareMin: Math.round(spare),
		pay,
		fullPay: payAt(s, sh, Math.min(elapsed, sh.window)).pay,
		live,
		...(resumesAt ? { resumesAt } : {}),
		...(endSpareMin !== undefined ? { endSpareMin, endWords: endAt ? clockWords(endAt, city.timezone) : endOfServiceWords(now, city.timezone) } : {}),
		...(missed ? { missed } : {})
	};
}

/** One sentence for the card and the map label. Colour is added by the page, never alone. */
export function trackWords(p: Projection, zone?: string): string {
	switch (p.status) {
		case 'stranded':
			return 'Held up: it will be late unless it moves soon';
		case 'night': {
			const then = p.spareMin >= 0 ? `should still make full pay` : `will be about ${Math.abs(p.spareMin)} min late, paying about $${p.pay}`;
			return `The trains have stopped for the night. It moves again when service starts around ${p.resumesAt ? clockWords(p.resumesAt, zone) : '5:30 am'} and ${then}`;
		}
		case 'lastcall':
			return (p.endSpareMin ?? 0) >= 0
				? `Racing the last trains: about ${p.endSpareMin} min to spare before service ends around ${p.endWords}`
				: `Misses tonight’s last connection`;
		case 'late':
			return `Running late, about ${Math.abs(p.spareMin)} min over: pay drops to about $${p.pay}`;
		case 'close':
			return `Cutting it close, about ${Math.max(0, p.spareMin)} min to spare`;
		default:
			return `On track, about ${p.spareMin} min to spare`;
	}
}

/** Note the minutes to spare once a minute, so the waybill can chart whether the trip ran ahead or behind. */
export function recordMargin(sh: Shipment, now: number, p: Pick<Projection, 'status' | 'spareMin'>) {
	if (p.status === 'night') return; // the trains are stopped; nothing is gained or lost but the clock
	const at = Math.max(0, Math.floor((now - sh.acceptedAt) / 60_000));
	const m = (sh.margin ??= []);
	const last = m.at(-1);
	if (last && at - last[0] < 1) return;
	m.push([at, Math.round(p.spareMin)]);
	// Keep it small: past 120 points, every other older point goes.
	if (m.length > 120) sh.margin = m.filter((_, i) => i % 2 === 0 || i >= m.length - 20);
}

export function checkTrack(s: GameState, ctx: Ctx, sh: Shipment, vehicles: Record<string, VehicleView>, alerts: AlertView[]) {
	if (sh.status !== 'active') return;
	// A hand delivery keeps its spare-time history like any job once it's picked up; the player is riding with
	// it, so no notices about it.
	if (sh.carry) {
		if (sh.carry.stage === 'riding') recordMargin(sh, ctx.now, projection(s, sh, ctx.now, vehicles));
		return;
	}
	const p = projection(s, sh, ctx.now, vehicles);
	const was = sh.track;
	sh.track = p.status;
	recordMargin(sh, ctx.now, p);
	if (p.status === 'night' && was !== 'night') {
		beat(sh, ctx.now, 'n', (sh.lots.find((l) => l.state === 'waiting' || l.state === 'handling') ?? sh.lots[0]).at);
		const how = p.spareMin >= 0 ? 'and should still make full pay' : `about ${Math.abs(p.spareMin)} min late, paying about $${p.pay}`;
		log(s, ctx, 'night', `The trains have stopped with the ${sh.contract.goods} for ${name(ctx, sh.contract.to)} still on the way. It moves again around ${p.resumesAt ? clockWords(p.resumesAt, ctx.city.timezone) : '5:30 am'}, ${how}.`, sh.id);
		return;
	}
	if (p.status === 'lastcall' && was !== 'lastcall') {
		const how =
			(p.endSpareMin ?? 0) >= 0
				? `about ${p.endSpareMin} min to spare before service ends around ${p.endWords}`
				: `at this pace it misses tonight’s last connection${(p.endSpareMin ?? 0) < 0 ? ` by about ${Math.abs(p.endSpareMin ?? 0)} min` : ''} and waits for the morning`;
		log(s, ctx, 'last-call', `Racing the last trains with the ${sh.contract.goods} for ${name(ctx, sh.contract.to)}: ${how}.`, sh.id);
		return;
	}
	if (p.status !== 'late' || was === 'late') return;
	let tip = '';
	const lot = sh.lots.find((l) => l.state === 'waiting' || l.state === 'handling');
	if (lot) {
		const opts = routeOptionsFor(s, ctx, lot.at, sh.contract.to, alerts, sh.contract.kind);
		const best = opts.length ? Math.min(...opts.map((o) => o.minutes)) : Infinity;
		const current = estimateMinutes(lot.legs.slice(lot.leg), handlingMinutes(levelsIn(s, ctx.city).porters));
		if (best < current - 3) tip = ` A different way from ${name(ctx, lot.at)} saves about ${Math.round(current - best)} min: consider a reroute.`;
	}
	log(s, ctx, 'running-late', `${cap(sh.contract.goods)} for ${name(ctx, sh.contract.to)} is running late, about ${Math.abs(p.spareMin)} min over. Pay drops to about $${p.pay}.${tip}`, sh.id);
}

// ---------- where is my cargo ----------

export interface LotWhere {
	text: string; // plain words: "Aboard Orange Line train 1468, between Jackson Square and Stony Brook"
	next: string | null; // next stop name while riding
	stopsLeft: number; // stops until this lot leaves its train
	stations: string[]; // the whole route, station ids in order
	index: number; // position along `stations`; .5 means between two
	follow: { vehicle?: string; station?: string };
}

/** Describe where one lot is, using live vehicle positions when it rides a train. */
export function whereIs(net: Network, sh: Shipment, lot: Lot, vehicles: Record<string, VehicleView>, now: number): LotWhere {
	const stations: string[] = [];
	for (const l of lot.legs) for (const st of l.stops) if (stations[stations.length - 1] !== st) stations.push(st);
	const nm = (id: string | null | undefined) => (id ? net.stations[id]?.name ?? id : 'an unknown stop');
	const leg = lot.legs[Math.min(lot.leg, lot.legs.length - 1)];
	const base = lot.legs.slice(0, lot.leg).reduce((n, l) => n + l.stops.length - 1, 0);
	if (lot.state === 'delivered') {
		return { text: `Delivered to ${nm(sh.contract.to)}${lot.estimated ? ' (estimated)' : ''}`, next: null, stopsLeft: 0, stations, index: stations.length - 1, follow: { station: sh.contract.to } };
	}
	// Its line has no live data: where it was then.
	if (lot.silent !== undefined && lot.state !== 'handling')
		return {
			text: `${lot.state === 'riding' ? `Aboard ${`${routeName(net, leg.routeId)} ${lot.vehicleLabel ?? ''}`.trim()}` : `At ${nm(lot.at)} for the ${routeName(net, leg.routeId)}`}. No live data for the line`,
			next: null,
			stopsLeft: leg.stops.length - 1,
			stations,
			index: base + (lot.state === 'riding' ? 0.5 : 0),
			follow: { station: lot.at }
		};
	if (lot.state === 'waiting' || lot.state === 'handling') {
		const what = lot.state === 'handling' ? `Changing trains at ${nm(lot.at)}, ready in ${Math.max(0, Math.ceil((lot.readyAt - now) / 60_000))} min` : `${leg.mode === 'ferry' ? 'On the wharf' : leg.mode === 'bus' ? 'At the bus stop' : 'On the platform'} at ${nm(lot.at)}, waiting for the next ${routeName(net, leg.routeId)} toward ${nm(leg.to)}`;
		return { text: what, next: null, stopsLeft: leg.stops.length - 1, stations, index: base, follow: { station: lot.at } };
	}
	// Riding.
	if (lot.vehicleId === 'cart') {
		const frac = Math.min(1, (now - (lot.boardedAt ?? now)) / 60_000 / Math.max(1, lot.rideMinutes ?? leg.minutes));
		return {
			text: `On a ${lot.vehicleLabel ?? 'cart'} from ${nm(leg.from)} to ${nm(leg.to)}, about ${Math.round(frac * 100)}% of the way`,
			next: nm(leg.to),
			stopsLeft: 1,
			stations,
			index: base + Math.min(0.9, frac) * (leg.stops.length - 1),
			follow: { station: leg.to }
		};
	}
	const v = lot.vehicleId ? vehicles[lot.vehicleId] : undefined;
	// A boat placed from the timetable is "the 7:40 am Hingham/Hull Ferry".
	const train = lot.vehicleId?.startsWith('tt:')
		? `the ${lot.vehicleLabel ?? ''} ${routeName(net, leg.routeId)}`
		: `${routeName(net, leg.routeId)} ${lot.vehicleLabel ?? ''}`.trim();
	if (!v || !v.stop) {
		return { text: `Aboard ${train}, which has stopped reporting its position`, next: nm(leg.to), stopsLeft: 0, stations, index: base + 0.5, follow: { vehicle: lot.vehicleId } };
	}
	const i = leg.stops.indexOf(v.stop);
	const pos = i < 0 ? 0 : i;
	let text: string;
	let index: number;
	if (v.status === 'STOPPED_AT') {
		text = `Aboard ${train}, stopped at ${nm(v.stop)}`;
		index = base + pos;
	} else {
		const prev = pos > 0 ? leg.stops[pos - 1] : v.prevStop;
		text = `Aboard ${train}, between ${nm(prev)} and ${nm(v.stop)}`;
		index = base + Math.max(0, pos - 0.5);
	}
	const left = Math.max(0, leg.stops.length - 1 - pos);
	return { text, next: nm(v.status === 'STOPPED_AT' ? leg.stops[pos + 1] ?? leg.to : v.stop), stopsLeft: left, stations, index, follow: { vehicle: v.id } };
}
