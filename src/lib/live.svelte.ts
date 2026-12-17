// Live vehicles and alerts. The demo polls (one request per resource per interval, paused while the
// app is hidden). The Cloudflare Worker will later replace this with one shared stream for everyone.
import { apiKey, get, indexIncluded, relId, RateLimited } from './api.svelte';
import { network, nearestStation, parentOf } from './network.svelte';

export interface Carriage {
	label: string;
	occupancy: string | null;
	pct: number | null;
}
export interface Vehicle {
	id: string;
	label: string;
	routeId: string;
	direction: number;
	lat: number;
	lon: number;
	bearing: number;
	status: 'STOPPED_AT' | 'INCOMING_AT' | 'IN_TRANSIT_TO';
	stop: string | null; // parent station id
	prevStop: string | null; // last different parent station we saw it at
	headsign: string;
	tripId: string | null;
	updatedAt: number;
	carriages: Carriage[];
	occupancy: string | null;
}
export interface Alert {
	id: string;
	header: string;
	short: string;
	effect: string;
	severity: number;
	cause: string;
	lifecycle: string;
	routes: string[];
	stops: string[]; // parent station ids
	facility: boolean;
	updatedAt: number;
}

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
	error = $state('');
	running = false;
	private vTimer: ReturnType<typeof setTimeout> | null = null;
	private aTimer: ReturnType<typeof setTimeout> | null = null;
	private listeners = new Set<() => void>();

	get interval() {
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

	async refreshVehicles() {
		const net = network.net;
		if (!net) return;
		const doc = await get('/vehicles', {
			'filter[route_type]': '0,1,2',
			include: 'trip',
			'fields[vehicle]':
				'label,latitude,longitude,bearing,current_status,direction_id,updated_at,carriages,occupancy_status',
			'fields[trip]': 'headsign'
		});
		const inc = indexIncluded(doc);
		const next: Record<string, Vehicle> = {};
		for (const v of doc.data) {
			const a = v.attributes;
			const routeId = relId(v, 'route');
			if (!routeId || !net.routes.some((r) => r.id === routeId)) continue;
			const tripId = relId(v, 'trip');
			let stop = parentOf(net, relId(v, 'stop'));
			if (!stop && a.latitude) stop = nearestStation(net, a.latitude, a.longitude, routeId);
			const prev = this.vehicles[v.id];
			next[v.id] = {
				id: v.id,
				label: a.label,
				routeId,
				direction: a.direction_id,
				lat: a.latitude,
				lon: a.longitude,
				bearing: a.bearing ?? 0,
				status: a.current_status,
				stop,
				prevStop: prev ? (prev.stop !== stop ? prev.stop : prev.prevStop) : null,
				headsign: (tripId && inc.get(`trip:${tripId}`)?.attributes.headsign) || prev?.headsign || '',
				tripId,
				updatedAt: Date.parse(a.updated_at),
				carriages: (a.carriages ?? []).map((c: any) => ({
					label: c.label,
					occupancy: c.occupancy_status,
					pct: c.occupancy_percentage ?? null
				})),
				occupancy: a.occupancy_status
			};
		}
		this.vehicles = next;
		this.updatedAt = Date.now();
		for (const fn of this.listeners) fn();
	}

	async refreshAlerts() {
		const net = network.net;
		if (!net) return;
		const doc = await get('/alerts', {
			'filter[activity]': 'ALL',
			'filter[datetime]': 'NOW',
			'fields[alert]': 'header,short_header,effect,severity,cause,lifecycle,informed_entity,updated_at'
		});
		const routeIds = new Set(net.routes.map((r) => r.id));
		const out: Alert[] = [];
		for (const al of doc.data) {
			const a = al.attributes;
			const routes = new Set<string>();
			const stops = new Set<string>();
			let facility = false;
			for (const e of a.informed_entity ?? []) {
				if (e.route && routeIds.has(e.route)) routes.add(e.route);
				const p = e.stop ? parentOf(net, e.stop) : null;
				if (p) stops.add(p);
				if (e.facility) facility = true;
			}
			if (!routes.size && !stops.size) continue;
			out.push({
				id: al.id,
				header: a.header,
				short: a.short_header || a.header,
				effect: a.effect,
				severity: a.severity ?? 0,
				cause: a.cause,
				lifecycle: a.lifecycle,
				routes: [...routes],
				stops: [...stops],
				facility,
				updatedAt: Date.parse(a.updated_at)
			});
		}
		out.sort((a, b) => b.severity - a.severity);
		this.alerts = out;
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
