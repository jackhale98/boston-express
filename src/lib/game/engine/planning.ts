// Route options for the screens that plan a job.
import { haversineKm } from '../../geo.ts';
import type { Network } from '../../network.svelte';
import { type CargoKind, modesFor, tierIn } from '../meta.ts';
import { type PlanOptions, type RouteOption, WAIT, type Weather, choose, estimateMinutes, makeOption, options } from '../routing.ts';
import { lastCall } from './clock.ts';
import { changeMinutes, graphFor, weatherOf } from './movement.ts';
import { handlingMinutes } from './tuning.ts';
import type { AlertView, Contract, Ctx, GameState, Shipment } from './types.ts';

// ---------- planning helpers used by the UI ----------

export function routeOptionsFor(
	s: GameState,
	ctx: Ctx,
	from: string,
	to: string,
	alerts: AlertView[] = [],
	kind?: CargoKind,
	via?: string
): RouteOption[] {
	const avoidRoutes = new Set<string>();
	const avoidStops = new Map<string, Set<string>>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING' && s.upgrades.telegraph < 2) continue;
		if (!['SUSPENSION', 'SHUTTLE', 'DETOUR'].includes(a.effect)) continue;
		if (a.effect === 'SHUTTLE' && (s.upgrades.wagons > 0 || modesFor(ctx.city, tierIn(s, ctx.city)).includes('bus'))) continue; // wagons or shuttle buses bridge the gap
		if (a.effect === 'DETOUR') {
			// Detoured buses skip some stops; other lines run as usual.
			for (const r of a.routes) if (ctx.net.routes.find((x) => x.id === r)?.mode === 'bus') a.stops.forEach((x) => (avoidStops.get(r) ?? avoidStops.set(r, new Set()).get(r)!).add(x));
			continue;
		}
		if (!a.stops.length) a.routes.forEach((r) => avoidRoutes.add(r));
		else for (const r of a.routes) a.stops.forEach((x) => (avoidStops.get(r) ?? avoidStops.set(r, new Set()).get(r)!).add(x));
	}
	const noHandling = new Set<string>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING') continue;
		if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
		if (kind === 'heavy' && !s.upgrades.hoist && a.effect === 'ELEVATOR_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
	}
	for (const b of s.branches ?? []) noHandling.delete(b.station); // your own clerks carry it up the stairs
	// Cargo that can't be loaded where it starts (a closed station, or heavy freight at a broken elevator
	// with no hoist) has no route: offering one would only strand it at the door.
	if (noHandling.has(from)) return [];
	const riskAlerts = alerts.filter((a) => a.lifecycle !== 'UPCOMING' || s.upgrades.telegraph >= 2);
	const o: PlanOptions & { charterLine: string | null; charterLevel: number; alerts: AlertView[]; weather: Weather } = {
		avoidRoutes,
		avoidStops,
		noHandling,
		handlingMinutes: handlingMinutes(s.upgrades.porters),
		charterLine: s.charterLine,
		charterLevel: s.upgrades.charters,
		alerts: riskAlerts,
		weather: weatherOf(ctx.now, alerts)
	};
	const g = graphFor(s, ctx);
	if (!via) return withLastCall(options(ctx.net, g, from, to, o), ctx.now, ctx.city);
	// Two-stop jobs: combine the ways to the first drop with the ways on from it.
	const first = options(ctx.net, g, from, via, o);
	const second = options(ctx.net, g, via, to, { ...o, noHandling: new Set([...noHandling].filter((x) => x !== via)) });
	const combos = first.flatMap((a) => second.map((b) => makeOption(ctx.net, [...a.legs, ...b.legs], { ...o })));
	return withLastCall(choose(combos), ctx.now, ctx.city);
}

export function optionsForContract(s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = []) {
	return routeOptionsFor(s, ctx, c.from, c.to, alerts, c.kind, c.via);
}

/** Late in the evening, a route that runs past the last trains carries that risk, plainly. */
export function withLastCall(opts: RouteOption[], now: number, city?: { allNight?: boolean }): RouteOption[] {
	for (const o of opts) {
		const call = lastCall(now, o.minutes, city);
		if (!call) continue;
		o.lastCall = call;
		o.risk = call.status === 'miss' ? Math.max(o.risk, 0.9) : Math.min(0.95, o.risk + 0.25);
	}
	return opts;
}

export function etaMinutes(s: GameState, sh: Shipment, now: number): number {
	const handling = changeMinutes(s, sh);
	let worst = 0;
	for (const lot of sh.lots) {
		if (lot.state === 'delivered') continue;
		const remaining = lot.legs.slice(lot.leg);
		let m = estimateMinutes(remaining, handling);
		if (lot.state === 'riding' && lot.boardedAt)
			m -= WAIT[remaining[0].mode] + Math.min(lot.rideMinutes ?? remaining[0].minutes, (now - lot.boardedAt) / 60_000);
		if (lot.state === 'handling') m += Math.max(0, (lot.readyAt - now) / 60_000);
		worst = Math.max(worst, m);
	}
	return Math.max(0, Math.round(worst));
}

export function kmBetween(net: Network, a: string, b: string) {
	const x = net.stations[a],
		y = net.stations[b];
	return +haversineKm(x.lat, x.lon, y.lat, y.lon).toFixed(1);
}
