// The Ticket Book: stamps for stations visited in person. Location is read once per check-in, on this device,
// and never stored or sent; only the stamp is kept (station, day, visits, optional train), here and with the
// company on the Dispatcher, so the company's other devices show the same book.
import { haversineKm } from './geo';
import type { Network } from './network.svelte';
import { stampStations } from './netbuild';

import { datesOnly, dayOnly, mergeBooks, type Book, type Stamp } from './book';
export type { Stamp };

const KEY = 'bx.passport';

/** Where a check-in put the player: the stations in reach (nearest first), or how far off the nearest one is. */
export interface Located {
	station: string | null;
	near: string[];
	nearest: string | null;
	distanceKm: number;
	accuracyKm: number;
}

export const CHECKIN_RADIUS_KM = 0.15;

class Passport {
	stamps = $state<Record<string, Stamp>>({});
	/** Set by sync, to send new stamps to the company's other devices. */
	onstamp: (() => void) | null = null;

	constructor() {
		try {
			// Stamps from before the time of day was dropped lose it here (book.ts, dayOnly).
			const kept = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
			if (kept) {
				this.stamps = datesOnly(JSON.parse(kept));
				if (JSON.stringify(this.stamps) !== kept) this.save();
			}
		} catch {
			this.stamps = {};
		}
		// A stamp collected in another tab.
		if (typeof addEventListener !== 'undefined')
			addEventListener('storage', (e) => {
				if (e.key !== KEY || !e.newValue || this.closed) return;
				try {
					const both = mergeBooks(this.stamps, datesOnly(JSON.parse(e.newValue)));
					if (JSON.stringify(both) !== JSON.stringify(this.stamps)) this.stamps = both;
				} catch {
					/* not ours to read */
				}
			});
	}

	/** The company has left this device: nothing more is written here. */
	closed = false;
	private save() {
		if (this.closed) return;
		try {
			localStorage.setItem(KEY, JSON.stringify(this.stamps));
		} catch {
			/* ignore */
		}
	}

	/**
	 * A fresh position, good enough to tell stations apart, as fast as the phone can give one. Just off a
	 * train, in a cut or underground, the phone's last fix can be the previous station's, and phones hand
	 * that out first even when asked not to, so fixes from before the tap count only as a last resort (and
	 * only if under 30 seconds old). It stops at the first fresh fix good to 100 m, at 4 seconds with one good
	 * to 300 m, and at 10 seconds with the best it has. The position stays in this function: only the
	 * station it points to leaves it.
	 */
	private fix(): Promise<GeolocationPosition> {
		const asked = Date.now();
		return new Promise((res, rej) => {
			let best: GeolocationPosition | null = null;
			let stale: GeolocationPosition | null = null;
			let lastError: GeolocationPositionError | undefined;
			let done = false;
			const finish = (err?: GeolocationPositionError) => {
				if (done) return;
				done = true;
				navigator.geolocation.clearWatch(watch);
				clearTimeout(early);
				clearTimeout(timer);
				const pick = best ?? stale;
				if (pick) res(pick);
				else rej(err ?? lastError ?? { code: 3, message: 'timeout' });
			};
			const watch = navigator.geolocation.watchPosition(
				(p) => {
					if (p.timestamp < asked - 1_000) {
						if (Date.now() - p.timestamp < 30_000 && (!stale || p.coords.accuracy < stale.coords.accuracy)) stale = p;
						return;
					}
					if (!best || p.coords.accuracy < best.coords.accuracy) best = p;
					if (p.coords.accuracy <= 100) finish();
				},
				// Only a refusal ends it at once: "unavailable" underground often clears within the wait.
				(e) => (e.code === 1 ? finish(e) : (lastError = e)),
				{ enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 }
			);
			const early = setTimeout(() => {
				if (best && best.coords.accuracy <= 300) finish();
			}, 4_000);
			const timer = setTimeout(() => finish(), 10_000);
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
	async locate(net: Network): Promise<Located> {
		const pos = await this.fix();
		// Stamps are for stations and ferry landings: bus stops have none.
		const takes = stampStations(net);
		const all = Object.values(net.stations)
			.filter((s) => takes.has(s.id))
			.map((s) => ({ id: s.id, km: haversineKm(pos.coords.latitude, pos.coords.longitude, s.lat, s.lon) }))
			.sort((a, b) => a.km - b.km);
		// The phone's own error counts in the player's favour (to half a kilometre): a fix that says
		// "within 300 m" and lands 350 m from the platform is someone standing at the station.
		const accuracyKm = pos.coords.accuracy / 1000;
		const reach = CHECKIN_RADIUS_KM + Math.min(accuracyKm, 0.5);
		// Stations close together (Park Street and Downtown Crossing, say) can both be in reach: the player picks.
		const near = all.filter((x) => x.km <= reach).slice(0, 4);
		return { station: near[0]?.id ?? null, near: near.map((x) => x.id), nearest: all[0]?.id ?? null, distanceKm: all[0]?.km ?? Infinity, accuracyKm };
	}

	stamp(station: string, train?: { label: string; routeId: string }) {
		const now = dayOnly(Date.now());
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
