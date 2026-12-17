// Live vehicles and alerts. With a Dispatcher server configured (VITE_SERVER_URL) every client reads
// one shared, edge-cached /live snapshot; without it the app polls the MBTA directly, paused while hidden.
import { apiKey, get, RateLimited } from './api.svelte';
import { ALERT_PARAMS, normalizeAlerts, normalizeVehicles, VEHICLE_PARAMS, type Alert, type Vehicle } from './feed';
import { network } from './network.svelte';
import { fetchLive, SERVER_URL } from './dispatcher.svelte';

export type { Alert, Carriage, Vehicle } from './feed';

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

import { isNight } from './game/engine';

class Live {
	vehicles = $state<Record<string, Vehicle>>({});
	alerts = $state<Alert[]>([]);
	updatedAt = $state(0);
	alertsAt = $state(0);
	error = $state('');
	running = false;
	private vTimer: ReturnType<typeof setTimeout> | null = null;
	private aTimer: ReturnType<typeof setTimeout> | null = null;
	private listeners = new Set<() => void>();

	/** 'server' while the shared Dispatcher snapshot is working, otherwise 'mbta'. */
	source = $state<'server' | 'mbta'>(SERVER_URL ? 'server' : 'mbta');
	private serverFailedAt = 0;

	get interval() {
		if (this.source === 'server') return 10_000;
		return apiKey() ? 10_000 : 15_000;
	}

	/** Called after every vehicle refresh (the game engine ticks here). */
	onUpdate(fn: () => void) {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	start() {
		if (this.running) return;
		this.running = true;
		this.pollVehicles();
		this.pollAlerts();
		document.addEventListener('visibilitychange', this.onVisibility);
	}
	stop() {
		this.running = false;
		if (this.vTimer) clearTimeout(this.vTimer);
		if (this.aTimer) clearTimeout(this.aTimer);
		document.removeEventListener('visibilitychange', this.onVisibility);
	}
	private onVisibility = () => {
		if (document.hidden) {
			if (this.vTimer) clearTimeout(this.vTimer);
			if (this.aTimer) clearTimeout(this.aTimer);
		} else if (this.running) {
			this.pollVehicles();
			this.pollAlerts();
		}
	};

	private async pollVehicles() {
		if (this.vTimer) clearTimeout(this.vTimer);
		let wait = this.interval;
		try {
			await this.refreshVehicles();
			this.error = '';
		} catch (e) {
			this.error = e instanceof RateLimited ? 'Rate limited; slowing down' : (e as Error).message;
			wait = e instanceof RateLimited ? 60_000 : 30_000;
		}
		if (this.running && !document.hidden) this.vTimer = setTimeout(() => this.pollVehicles(), wait);
	}
	private async pollAlerts() {
		if (this.aTimer) clearTimeout(this.aTimer);
		try {
			await this.refreshAlerts();
		} catch {
			/* keep the last alerts */
		}
		if (this.running && !document.hidden) this.aTimer = setTimeout(() => this.pollAlerts(), 60_000);
	}

	/** Try the shared snapshot first (it carries alerts too); fall back to the MBTA for a few minutes. */
	private async fromServer(): Promise<boolean> {
		if (!SERVER_URL || Date.now() - this.serverFailedAt < 5 * 60_000) return false;
		try {
			const snap = await fetchLive();
			// A snapshot frozen for minutes in the day means the Dispatcher is stuck: read the MBTA directly.
			// (At night it sleeps on purpose while the trains are stopped.)
			if (Date.now() - snap.at > 3 * 60_000 && !isNight(Date.now())) throw new Error('Dispatcher snapshot is stale');
			if (snap.at <= this.updatedAt) return true; // nothing new since our last look
			const next: Record<string, Vehicle> = {};
			for (const v of snap.vehicles) next[v.id] = v;
			this.vehicles = next;
			this.alerts = snap.alerts;
			this.alertsAt = snap.alertsAt;
			this.updatedAt = snap.at;
			this.source = 'server';
			for (const fn of this.listeners) fn();
			return true;
		} catch {
			this.serverFailedAt = Date.now();
			this.source = 'mbta';
			return false;
		}
	}

	async refreshVehicles() {
		const net = network.net;
		if (!net) return;
		if (await this.fromServer()) return;
		const doc = await get('/vehicles', VEHICLE_PARAMS);
		this.vehicles = normalizeVehicles(doc, net, this.vehicles);
		this.updatedAt = Date.now();
		for (const fn of this.listeners) fn();
	}

	async refreshAlerts() {
		const net = network.net;
		if (!net) return;
		if (this.source === 'server' && Date.now() - this.alertsAt < 120_000) return; // came with /live
		const doc = await get('/alerts', ALERT_PARAMS);
		this.alerts = normalizeAlerts(doc, net);
		this.alertsAt = Date.now();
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
