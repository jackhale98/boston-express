// Live vehicles, alerts and the jobs they make: one shared /live snapshot from the Dispatcher for every player,
// read just after each of the Dispatcher's looks (every 15 s by day) while the app is in view, with the alerts
// fetched apart only when they change (livepoll.ts, cadence.ts). Only the Dispatcher calls the agencies.
import type { Alert, DataPrint, FerryService, LiveSnapshot, Vehicle } from './feed';
import { network } from './network.svelte';
import { city } from './city.svelte';
import { fetchLive, fetchStats, SERVER_URL, serverNow } from './dispatcher.svelte';
import { CYCLE_MS, liveDelay } from './cadence';
import { useDelayStats, type DelayStats } from './game/delays';
import { bostonClock } from './game/meta';
import { get as idbGet, set as idbSet } from 'idb-keyval';

export type { Alert, Carriage, FerryService, Vehicle } from './feed';

/** Effects that stop trains (game: cargo is stranded) vs. ones that slow them. */
export const BLOCKING = new Set(['SUSPENSION', 'SHUTTLE', 'STATION_CLOSURE', 'STOP_CLOSURE', 'CANCELLATION']);
export const SLOWING = new Set(['DELAY', 'DETOUR', 'SERVICE_CHANGE', 'TRACK_CHANGE', 'POLICE_ACTIVITY', 'STATION_ISSUE']);
export const ACCESS = new Set(['ELEVATOR_CLOSURE', 'ESCALATOR_CLOSURE', 'ACCESS_ISSUE']);
/** Effects that change how trains run; everything else (escalators, bike cages, parking) is a station notice. */
export const SERVICE = new Set([
	...BLOCKING,
	...SLOWING,
	'SCHEDULE_CHANGE',
	'MODIFIED_SERVICE',
	'NO_SERVICE',
	'SNOW_ROUTE',
	'EXTRA_SERVICE'
]);

/** Service-affecting alerts, newest first, with repeated headers removed. */
export function serviceAlerts(alerts: Alert[], routeId?: string): Alert[] {
	const seen = new Set<string>();
	return alerts.filter((a) => {
		if (!SERVICE.has(a.effect) || a.lifecycle === 'UPCOMING') return false;
		if (routeId && !a.routes.includes(routeId)) return false;
		if (seen.has(a.header) || seen.has(`id:${a.id}`)) return false;
		seen.add(a.header);
		seen.add(`id:${a.id}`);
		return true;
	});
}

/**
 * How old trains or alerts may be and still say how the lines are running now. The Dispatcher looks every
 * fifteen seconds by day; overnight (2:30 to 4:45 am) only every two minutes, so it is given longer then.
 */
export const FRESH_MS = 2 * 60_000;
const OVERNIGHT_FRESH_MS = 5 * 60_000;
function freshFor(now: number): number {
	const c = bostonClock(now);
	const m = c.hour * 60 + c.minute;
	return m >= 150 && m < 285 ? OVERNIGHT_FRESH_MS : FRESH_MS;
}
/** Seen within the last couple of minutes (at: the server's clock; now: the server's clock as this device reckons it). */
export function isFresh(at: number, now: number): boolean {
	return at > 0 && now - at < freshFor(now);
}

class Live {
	vehicles = $state<Record<string, Vehicle>>({});
	alerts = $state<Alert[]>([]);
	updatedAt = $state(0);
	alertsAt = $state(0);
	/** Which ferries sail today and until when. */
	ferries = $state<FerryService | null>(null);
	/** The live and rescue jobs the Dispatcher has on offer and will honour. */
	offers = $state<LiveSnapshot['offers'] | null>(null);
	/** Which network and timetable files the Dispatcher plans with. */
	data = $state<DataPrint | null>(null);
	/** Lines with no live data just now, though the rest have it: their feed is down or frozen. */
	silent = $state<string[]>([]);
	error = $state('');
	/** The Dispatcher has answered (or failed to) at least once since the app opened or the city changed. */
	checked = $state(false);
	/** The server's time as this device reckons it, moved on every few seconds so freshness reads keep up. */
	clock = $state(Date.now());
	running = false;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private ticker: ReturnType<typeof setInterval> | null = null;
	private listeners = new Set<() => void>();
	private cycles = new Set<() => void>();
	private failures = 0;

	/** Called after every refresh (the game updates its view here). */
	onUpdate(fn: () => void) {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}
	/** Called after every look at /live, new or not: other requests ride on the same wake of the radio. */
	onCycle(fn: () => void) {
		this.cycles.add(fn);
		return () => this.cycles.delete(fn);
	}

	/**
	 * Trains seen recently enough to say what is running now. Missing, old or offline data never reads as
	 * "running normally": screens say there's no live data instead.
	 */
	get fresh(): boolean {
		return isFresh(this.updatedAt, this.clock);
	}
	/** The same for alerts, which the Dispatcher reads about once a minute. */
	get alertsFresh(): boolean {
		return isFresh(this.alertsAt, this.clock);
	}

	start() {
		if (this.running) return;
		this.running = true;
		this.clock = serverNow();
		this.ticker = setInterval(() => (this.clock = serverNow()), 5000);
		this.poll();
		document.addEventListener('visibilitychange', this.onVisibility);
	}
	stop() {
		this.running = false;
		if (this.timer) clearTimeout(this.timer);
		if (this.ticker) clearInterval(this.ticker);
		this.ticker = null;
		document.removeEventListener('visibilitychange', this.onVisibility);
	}
	private onVisibility = () => {
		if (document.hidden) {
			if (this.timer) clearTimeout(this.timer);
		} else if (this.running) this.poll();
	};

	/** While the app is in view, just after each of the Dispatcher's looks: one shared snapshot for every player. */
	private async poll() {
		if (this.timer) clearTimeout(this.timer);
		let wait = CYCLE_MS;
		try {
			const r = await this.refresh();
			wait = liveDelay(r.next, serverNow(), r.changed);
			this.error = '';
			this.failures = 0;
		} catch (e) {
			this.error = (e as Error).message;
			this.failures++;
			wait = Math.min(60_000, 10_000 * this.failures);
		}
		this.checked = true;
		for (const fn of this.cycles) fn();
		if (this.running && !document.hidden) this.timer = setTimeout(() => this.poll(), wait);
	}

	/** Forget the last city's trains and alerts, and read the city now on screen. */
	reset() {
		this.vehicles = {};
		this.alerts = [];
		this.updatedAt = 0;
		this.alertsAt = 0;
		this.ferries = null;
		this.offers = null;
		this.data = null;
		this.silent = [];
		this.error = '';
		this.checked = false;
		if (this.running && !document.hidden) this.poll();
	}

	private statsFor = '';
	private statsAt = 0;
	/** The measured delays for the city on screen: the device's copy at once, the Dispatcher's every few hours. */
	private async loadStats(id: string) {
		if (this.statsFor === id && Date.now() - this.statsAt < 6 * 3600_000) return;
		const first = this.statsFor !== id;
		this.statsFor = id;
		this.statsAt = Date.now();
		const key = `bx.stats.${id}`;
		if (first) useDelayStats((await idbGet(key).catch(() => null)) as DelayStats | null);
		try {
			const s = (await fetchStats(id)) as DelayStats;
			if (id !== city.id) return;
			useDelayStats(s);
			await idbSet(key, s).catch(() => {});
		} catch {
			this.statsAt = Date.now() - 5.5 * 3600_000; // try again in half an hour
		}
	}

	/** One look at /live: whether it brought a new snapshot, and when the Dispatcher looks next (its clock). */
	async refresh(): Promise<{ changed: boolean; next: number | null }> {
		const net = network.net;
		const id = city.id;
		if (!net || (net.city ?? 'boston') !== id) return { changed: false, next: null };
		if (!SERVER_URL) throw new Error('Live trains come through the Dispatcher, and none is set up');
		const { snap, next } = await fetchLive(id, this.updatedAt === 0);
		if (id !== city.id) return { changed: false, next: null }; // the city changed while we waited: drop this one
		if (!snap || snap.at <= this.updatedAt) return { changed: false, next }; // nothing new since our last look
		const byId: Record<string, Vehicle> = {};
		for (const v of snap.vehicles) byId[v.id] = v;
		this.vehicles = byId;
		this.alerts = snap.alerts;
		this.alertsAt = snap.alertsAt;
		this.ferries = snap.ferries ?? null;
		this.offers = snap.offers ?? null;
		this.data = snap.data ?? null;
		this.silent = snap.silent ?? [];
		this.updatedAt = snap.at;
		this.clock = serverNow();
		// The Dispatcher moved to newer network or timetable files: load the same ones.
		if (snap.data) network.follow(snap.data);
		this.loadStats(id);
		for (const fn of this.listeners) fn();
		return { changed: true, next };
	}
}
export const live = new Live();

export type Health = 'normal' | 'delays' | 'disrupted';

export function routeHealth(alerts: Alert[], routeId: string): Health {
	let h: Health = 'normal';
	for (const a of alerts) {
		// One late train isn't trouble on its line.
		if (!a.routes.includes(routeId) || a.lifecycle === 'UPCOMING' || a.trains) continue;
		// A closed station is shown on the strip; it does not stop the line.
		if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') continue;
		if (BLOCKING.has(a.effect) && a.severity >= 5) return 'disrupted';
		if (BLOCKING.has(a.effect) || (SLOWING.has(a.effect) && a.severity >= 3)) h = 'delays';
	}
	return h;
}

/** An elevator that's out where another stands in for it: told at its station, but the station isn't cut off. */
export const spareElevatorOut = (a: Alert) => a.effect === 'ACCESS_ISSUE' && a.facility;
/** Elevators out: at a station every one, across the network only those with nothing standing in. */
export function elevatorOutages(alerts: Alert[], stationId?: string) {
	// Each alert once: the lists that show them are keyed by its id.
	const seen = new Set<string>();
	return alerts.filter((a) => {
		if (!(a.effect === 'ELEVATOR_CLOSURE' || (stationId && spareElevatorOut(a))) || (stationId && !a.stops.includes(stationId)) || seen.has(a.id)) return false;
		seen.add(a.id);
		return true;
	});
}
