// The Ticket Book: stamps for stations visited in person. Location is read once per check-in and
// never stored; only the stamp (station, time, optional train) is kept, on this device.
import { haversineKm } from './geo';
import type { Network } from './network.svelte';
import { isRail } from './netbuild';

import { mergeBooks, type Book, type Stamp } from './book';
export type { Stamp };

const KEY = 'bx.passport';

/** The lines whose stations take a stamp: every railway and every ferry. Bus stops have none. */
export function stampRoutes(net: Network): Set<string> {
	return new Set(net.routes.filter((r) => isRail(r.mode) || r.mode === 'ferry').map((r) => r.id));
}
export const CHECKIN_RADIUS_KM = 0.15;

class Passport {
	stamps = $state<Record<string, Stamp>>({});
	/** Set by sync, to send new stamps to the company's other devices. */
	onstamp: (() => void) | null = null;

	constructor() {
		try {
			if (typeof localStorage !== 'undefined') this.stamps = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		} catch {
			this.stamps = {};
		}
	}

	private save() {
		try {
			localStorage.setItem(KEY, JSON.stringify(this.stamps));
		} catch {
			/* ignore */
		}
	}

	/**
	 * A fresh position, as good as the phone can get in a few seconds. Just off a train, in a cut or underground,
	 * the phone's last fix can be the previous station's, so no cached fix is taken: fixes are watched for up to
	 * eight seconds and the most precise kept, stopping early once one is good to 40 m.
	 */
	private fix(): Promise<GeolocationPosition> {
		return new Promise((res, rej) => {
			let best: GeolocationPosition | null = null;
			let done = false;
			const finish = (err?: GeolocationPositionError) => {
				if (done) return;
				done = true;
				navigator.geolocation.clearWatch(watch);
				clearTimeout(timer);
				if (best) res(best);
				else rej(err ?? { code: 3, message: 'timeout' });
			};
			const watch = navigator.geolocation.watchPosition(
				(p) => {
					if (!best || p.coords.accuracy < best.coords.accuracy) best = p;
					if (p.coords.accuracy <= 40) finish();
				},
				(e) => (e.code === 1 || !best ? finish(e) : undefined),
				{ enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 }
			);
			const timer = setTimeout(() => finish(), 8_000);
		});
	}

	/** How far the device is from one station (a messenger job's pickup, say), and whether that is close enough to check in. */
	async reach(net: Network, station: string): Promise<{ ok: boolean; distanceKm: number; accuracyKm: number }> {
		const pos = await this.fix();
		const s = net.stations[station];
		const d = s ? haversineKm(pos.coords.latitude, pos.coords.longitude, s.lat, s.lon) : Infinity;
		const accuracyKm = pos.coords.accuracy / 1000;
		return { ok: d <= CHECKIN_RADIUS_KM + Math.min(accuracyKm, 0.5), distanceKm: d, accuracyKm };
	}

	/** Find the station within reach of the device's current position. */
	async locate(net: Network): Promise<{ station: string | null; nearest: string | null; distanceKm: number; accuracyKm: number }> {
		const pos = await this.fix();
		let best: string | null = null;
		let bestD = Infinity;
		// Stamps are for stations and ferry landings: bus stops have none.
		const rail = stampRoutes(net);
		for (const s of Object.values(net.stations)) {
			if (!s.routes.some((r) => rail.has(r))) continue;
			const d = haversineKm(pos.coords.latitude, pos.coords.longitude, s.lat, s.lon);
			if (d < bestD) {
				bestD = d;
				best = s.id;
			}
		}
		// The phone's own error counts in the player's favour (to half a kilometre): a fix that says
		// "within 300 m" and lands 350 m from the platform is someone standing at the station.
		const accuracyKm = pos.coords.accuracy / 1000;
		const reach = CHECKIN_RADIUS_KM + Math.min(accuracyKm, 0.5);
		return { station: bestD <= reach ? best : null, nearest: best, distanceKm: bestD, accuracyKm };
	}

	stamp(station: string, train?: { label: string; routeId: string }) {
		const now = Date.now();
		const s = this.stamps[station] ?? { station, firstAt: now, visits: 0, trains: [] };
		s.visits++;
		if (train) s.trains = [{ ...train, at: now }, ...s.trains].slice(0, 20);
		this.stamps = { ...this.stamps, [station]: s };
		this.save();
		this.onstamp?.();
	}

	/** Fold in stamps collected on the company's other devices. */
	merge(book: Book | null | undefined) {
		if (!book || !Object.keys(book).length) return;
		this.stamps = mergeBooks(this.stamps, book);
		this.save();
	}

	progress(net: Network, routeId: string) {
		const ids = Object.values(net.stations)
			.filter((s) => s.routes.includes(routeId))
			.map((s) => s.id);
		return { have: ids.filter((id) => this.stamps[id]).length, total: ids.length };
	}
}

export const passport = new Passport();
