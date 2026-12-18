// Live vehicles, alerts and the jobs they make: one shared, edge-cached /live snapshot from the Dispatcher
// for every player, read every ten seconds while the app is in view. Only the Dispatcher calls the agencies.
import type { Alert, DataPrint, FerryService, LiveSnapshot, Vehicle } from './feed';
import { network } from './network.svelte';
import { city } from './city.svelte';
import { fetchLive, fetchRunning, fetchStats, SERVER_URL } from './dispatcher.svelte';
import { useDelayStats, useRunning, type DelayStats } from './game/delays';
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
		if (seen.has(a.header)) return false;
		seen.add(a.header);
		return true;
	});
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
	error = $state('');
	running = false;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private listeners = new Set<() => void>();
	private failures = 0;

	/** Called after every refresh (the game updates its view here). */
	onUpdate(fn: () => void) {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	start() {
		if (this.running) return;
		this.running = true;
		this.poll();
		document.addEventListener('visibilitychange', this.onVisibility);
	}
	stop() {
		this.running = false;
		if (this.timer) clearTimeout(this.timer);
		document.removeEventListener('visibilitychange', this.onVisibility);
	}
	private onVisibility = () => {
		if (document.hidden) {
			if (this.timer) clearTimeout(this.timer);
		} else if (this.running) this.poll();
	};

	/** Every ten seconds while the app is in view: one shared snapshot from the Dispatcher, for every player. */
	private async poll() {
		if (this.timer) clearTimeout(this.timer);
		let wait = 10_000;
		try {
			await this.refresh();
			this.error = '';
			this.failures = 0;
		} catch (e) {
			this.error = (e as Error).message;
			this.failures++;
			wait = Math.min(60_000, 10_000 * this.failures);
		}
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
		this.error = '';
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

	private runningFor = '';
	private runningAt = 0;
	/** Each line's last hour, once a minute: what the job cards' chances lean on for how lines run now. */
	private async loadRunning(id: string) {
		if (this.runningFor === id && Date.now() - this.runningAt < 60_000) return;
		if (this.runningFor !== id) useRunning(null);
		this.runningFor = id;
		this.runningAt = Date.now();
		try {
			const r = await fetchRunning(id);
			if (id !== city.id) return;
			// Older than a few minutes (the Dispatcher stalled) is no longer how lines run now.
			useRunning(Date.now() - r.at < 5 * 60_000 ? r.lines : null);
		} catch {
			useRunning(null);
		}
	}

	async refresh() {
		const net = network.net;
		const id = city.id;
		if (!net || (net.city ?? 'boston') !== id) return;
		if (!SERVER_URL) throw new Error('Live trains come through the Dispatcher, and none is set up');
		const snap = await fetchLive(id);
		if (id !== city.id) return; // the city changed while we waited: drop this one
		if (snap.at <= this.updatedAt) return; // nothing new since our last look
		const next: Record<string, Vehicle> = {};
		for (const v of snap.vehicles) next[v.id] = v;
		this.vehicles = next;
		this.alerts = snap.alerts;
		this.alertsAt = snap.alertsAt;
		this.ferries = snap.ferries ?? null;
		this.offers = snap.offers ?? null;
		this.data = snap.data ?? null;
		this.updatedAt = snap.at;
		// The Dispatcher moved to newer network or timetable files: load the same ones.
		if (snap.data) network.follow(snap.data);
		this.loadStats(id);
		this.loadRunning(id);
		for (const fn of this.listeners) fn();
	}
}
export const live = new Live();

export type Health = 'normal' | 'delays' | 'disrupted';

export function routeHealth(alerts: Alert[], routeId: string): Health {
	let h: Health = 'normal';
	for (const a of alerts) {
		if (!a.routes.includes(routeId) || a.lifecycle === 'UPCOMING') continue;
		// A closed station is shown on the strip; it does not stop the line.
		if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') continue;
		if (BLOCKING.has(a.effect) && a.severity >= 5) return 'disrupted';
		if (BLOCKING.has(a.effect) || (SLOWING.has(a.effect) && a.severity >= 3)) h = 'delays';
	}
	return h;
}

export function elevatorOutages(alerts: Alert[], stationId?: string) {
	return alerts.filter(
		(a) => a.effect === 'ELEVATOR_CLOSURE' && (!stationId || a.stops.includes(stationId))
	);
}
