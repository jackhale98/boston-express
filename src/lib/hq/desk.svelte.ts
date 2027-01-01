// What the Office's screens share about the city on screen: the jobs on offer, the work under way, the charter
// held, the levels. Worked out once from what the store already keeps (filters and counts, no route planning),
// so the building, the rooms, Jobs and On the way read the same numbers.
import { live } from '#lib/live.svelte.ts';
import { network } from '#lib/network.svelte.ts';
import { game } from '#lib/game/store.svelte.ts';
import { city as view } from '#lib/city.svelte.ts';
import { bookingJobs } from '#lib/game/contracts.ts';
import { CITIES, homeOf, kindTier, tierIn, unlocked } from '#lib/game/meta.ts';
import { depotUsed, levelsIn, NO_UPGRADES, objectiveMet, objectivesFor, perks, slots, wasTaken, type Contract, type Shipment } from '#lib/game/engine.ts';
import { officeCost } from '#lib/game/company.ts';
import type { RoomLive } from '#lib/game/hq/rooms.ts';

class Desk {
	s = $derived(game.state);
	net = $derived(network.net);
	/** The city on screen: its charter ladder, jobs, branches, clients and objectives. */
	city = $derived(view.pack);
	/** Shipments ride in their own city: the office shows the city on screen's. */
	activeAll = $derived(this.s?.shipments.filter((x) => x.status === 'active') ?? []);
	/** What the player carries themselves comes first: the rest finds its own way. */
	active = $derived(this.activeAll.filter((x) => this.cityOf(x) === view.id).sort((a, b) => Number(!!b.carry) - Number(!!a.carry)));
	/** Work riding in the company's other cities, by city. */
	elsewhere = $derived(
		Object.entries(
			this.activeAll
				.filter((x) => this.cityOf(x) !== view.id)
				.reduce<Record<string, number>>((m, x) => ((m[this.cityOf(x)] = (m[this.cityOf(x)] ?? 0) + 1), m), {})
		)
	);
	done = $derived(this.s?.shipments.filter((x) => x.status === 'delivered' && this.cityOf(x) === view.id).slice(0, 6) ?? []);
	/** Depot places taken here, as the engine counts them (not the mail, a job carried in person, nor one a branch's baggage room keeps). */
	boardJobs = $derived(this.s ? depotUsed(this.s, view.id) : 0);
	/** Stations closed right now (some for good): jobs starting or ending there can't be done, so they're not shown. */
	closed = $derived(
		new Set(live.alerts.filter((a) => !a.trains && (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') && a.lifecycle !== 'UPCOMING').flatMap((a) => a.stops))
	);
	loads = $derived(this.s && game.day ? bookingJobs(this.s, view.id, game.day) : []);
	/** Jobs against the clock come with a charter; until it's held here they aren't shown. */
	clockOpen = $derived(!!this.s && unlocked(this.city, tierIn(this.s, this.city), 'clock'));
	available = $derived(
		[...(game.starter && !this.s?.ledger.length ? [game.starter] : []), ...this.loads, ...game.rescues, ...game.rush, ...game.live, ...game.branchJobs, ...game.board].filter(
			(c) => (!c.clock || this.clockOpen) && !(this.s && wasTaken(this.s, c.id, view.id)) && !this.closed.has(c.from) && !this.closed.has(c.to)
		)
	);
	/** Whether the company has an office here (its home city always counts), and the charter it holds here. */
	office = $derived(!this.s || tierIn(this.s, this.city) >= 0);
	tier = $derived(this.s ? Math.max(0, tierIn(this.s, this.city)) : 0);
	/** The company's improvement levels in the city on screen: its own there, with the company-wide ones. */
	here = $derived(this.s ? levelsIn(this.s, this.city) : NO_UPGRADES);
	/** The home city: Dispatcher rules, mail routes, the Telegraph office and Insurance follow its ladder. */
	home = $derived(homeOf(this.s ?? {}));
	homeTier = $derived(this.s ? tierIn(this.s, this.home) : 0);
	others = $derived(Object.values(CITIES).filter((c) => c.id !== this.home.id));
	officesOpen = $derived(unlocked(this.home, this.homeTier, 'offices'));
	nextOffice = $derived(this.s ? officeCost(Object.keys(this.s.offices).length) : 0);
	openable = $derived(this.office ? this.available.filter((c) => kindTier(this.city, c.kind) <= this.tier) : []);
	locked = $derived(this.office ? this.available.filter((c) => kindTier(this.city, c.kind) > this.tier) : this.available);
	extra = $derived(this.s ? perks(this.s) : null);
	depotCap = $derived(slots(this.here.depot) + (this.extra?.depot ?? 0));
	objectives = $derived(
		this.s && this.office ? objectivesFor(this.city, game.day, this.tier).map((o) => ({ ...o, met: objectiveMet(this.s!, o.id, game.day, this.city.id) })) : []
	);
	week = $derived.by(() => {
		void this.s?.ledger.length;
		// While the city changes the store has no day for a moment: no week to add up yet.
		return game.day ? game.weekProfit() : 0;
	});

	cityOf = (x: { city?: string }) => x.city ?? this.s?.city ?? 'boston';
	name = (id: string) => this.net?.stations[id]?.name ?? id;

	/** What the rooms show on their faces this minute: counts only, from the lists above. */
	roomLive(now: number): RoomLive {
		const rush = this.openable.filter((c) => c.open && c.open[1] > now).map((c) => c.open![1]);
		// A regular client (trust 3 and up) with work on the board.
		const known = (c: Contract) => !!c.client && (this.s?.clients[c.client]?.trust ?? 0) >= 3;
		return {
			now,
			jobs: this.openable.length,
			rush: rush.length ? Math.max(...rush) : null,
			rescues: this.openable.filter((c) => c.rescue).length,
			objectives: [this.objectives.filter((o) => o.met).length, this.objectives.length],
			active: this.active as Shipment[],
			depot: [this.boardJobs, this.depotCap],
			week: this.week,
			waiting: this.openable.filter(known).length,
			mailOffers: game.offers.filter((o) => !this.s?.mail.some((m) => m.id === o.id)).length,
			routeName: (id) => this.net?.routes.find((r) => r.id === id)?.name ?? id
		};
	}
}

export const desk = new Desk();
