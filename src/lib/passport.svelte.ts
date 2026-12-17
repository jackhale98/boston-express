// The Ticket Book: stamps for stations visited in person. Location is read once per check-in and
// never stored; only the stamp (station, time, optional train) is kept, on this device.
import { haversineKm } from './geo';
import type { Network } from './network.svelte';
import { isRail } from './netbuild';

import { mergeBooks, type Book, type Stamp } from './book';
export type { Stamp };

const KEY = 'bx.passport';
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

	/** Find the station within reach of the device's current position. */
	async locate(net: Network): Promise<{ station: string | null; distanceKm: number }> {
		const pos = await new Promise<GeolocationPosition>((res, rej) =>
			navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 })
		);
		let best: string | null = null;
		let bestD = Infinity;
		// Stamps are for rail stations: ferry landings and bus terminals have none.
		const rail = new Set(net.routes.filter((r) => isRail(r.mode)).map((r) => r.id));
		for (const s of Object.values(net.stations)) {
			if (!s.routes.some((r) => rail.has(r))) continue;
			const d = haversineKm(pos.coords.latitude, pos.coords.longitude, s.lat, s.lon);
			if (d < bestD) {
				bestD = d;
				best = s.id;
			}
		}
		return { station: bestD <= CHECKIN_RADIUS_KM + pos.coords.accuracy / 1000 / 2 ? best : null, distanceKm: bestD };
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
