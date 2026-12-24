// Everything a company could have been offered: the shared record behind the server's check (engine/verify.ts).
// Jobs are generated from seeds, so the server can rebuild the day's board, the branch jobs and the mail
// offers on demand. Live and rescue jobs follow the trains, so the server notes them as they appear and
// keeps them a while: a job seen on the board a few minutes ago can still be taken.
import { zoneOfCity } from '../schedule.ts';
import type { FerryService } from '../feed.ts';
import type { Network } from '../network.svelte';
import { bookingOffers, branchContracts, dailyBoard, liveContracts, mailOffers, rescueContracts, jobDay, rushJob, serviceDay, starterContract } from './contracts.ts';
import type { AlertView, Authority, BookingOffer, Contract, GameState, MailRoute, VehicleView } from './engine.ts';
import { weekOf } from './meta.ts';
import type { Graph } from './routing.ts';

/** Ferry routes with no sailing today, when today's timetable is known: harbor jobs skip them. */
export function idleFerries(net: Network, ferries: FerryService | null | undefined, day: string): string[] | undefined {
	if (!ferries || ferries.day !== day) return undefined;
	return net.routes.filter((r) => r.mode === 'ferry' && !ferries.first[r.id]).map((r) => r.id);
}

/** How long a live or rescue job stays good after it was last seen on offer. */
const KEEP_MIN = 45;

/** The live and rescue jobs on offer at the server's last look: what every app shows (see /live). */
export interface OnOffer {
	live: Contract[];
	rescues: Contract[];
}

export class OfferBook {
	private board = { key: '', jobs: new Map<string, Contract>() };
	private mail = { week: '', offers: new Map<string, MailRoute>() };
	private books = { key: '', offers: new Map<string, BookingOffer>() };
	private recent = new Map<string, { c: Contract; until: number }>();
	private seenAt = 0;
	/** What was on offer at the last look, published to every app so they show only jobs this book honours. */
	private shown: OnOffer = { live: [], rescues: [] };

	/** Note the live and rescue jobs on offer right now; at most once a minute unless forced. True when it looked. */
	observe(net: Network, g: Graph, now: number, alerts: AlertView[], vehicles: VehicleView[], force = false): boolean {
		if (!force && now - this.seenAt < 60_000) return false;
		this.seenAt = now;
		const day = serviceDay(now, zoneOfCity(net.city));
		const until = now + KEEP_MIN * 60_000;
		const rescues = rescueContracts(net, g, day, alerts, 3);
		const live = liveContracts(net, g, day, alerts, vehicles, now);
		for (const c of [...rescues, ...live]) this.recent.set(c.id, { c, until });
		for (const [id, r] of this.recent) if (r.until < now) this.recent.delete(id);
		this.shown = { live, rescues };
		return true;
	}

	/** The jobs to show now: those of the last look. Each stays good to take for a while after it goes. */
	onOffer(): OnOffer {
		return this.shown;
	}

	/** Kept in the server's storage, so a restart (every deploy) doesn't forget jobs a player can still take. */
	save(): string {
		return JSON.stringify({ seenAt: this.seenAt, shown: this.shown, recent: [...this.recent.values()] });
	}
	load(text: string | undefined, now: number) {
		if (!text) return;
		try {
			const x = JSON.parse(text) as { seenAt: number; shown: OnOffer; recent: { c: Contract; until: number }[] };
			for (const r of x.recent ?? []) if (r.until >= now) this.recent.set(r.c.id, r);
			if (now - x.seenAt < KEEP_MIN * 60_000) this.shown = x.shown ?? this.shown;
		} catch {
			/* start afresh */
		}
	}

	/** The server's say for one company at one moment. */
	authority(net: Network, g: Graph, now: number, state: GameState, alerts: AlertView[], ferries?: FerryService | null): Authority {
		const day = serviceDay(now, zoneOfCity(net.city));
		const idle = idleFerries(net, ferries, day);
		const key = `${day}|${idle?.join(',') ?? '-'}|${net.fetchedAt}`;
		if (key !== this.board.key) {
			const jobs = [...dailyBoard(net, g, day, { ferriesIdle: idle }), starterContract(net, g, day)].filter((c): c is Contract => !!c);
			this.board = { key, jobs: new Map(jobs.map((c) => [c.id, c])) };
		}
		const week = weekOf(day);
		if (week !== this.mail.week) this.mail = { week, offers: new Map(mailOffers(net, g, week).map((m) => [m.id, m])) };
		const bookKey = `${net.city ?? 'boston'}|${week}|${net.fetchedAt}`;
		if (bookKey !== this.books.key) this.books = { key: bookKey, offers: new Map(bookingOffers(net, g, week).map((o) => [o.id, o])) };
		let branch: Map<string, Contract> | null = null;
		return {
			alerts,
			contract: (sent) => {
				// An app from before job numbers carried their city (24 Dec) sends New York's without it.
				const id = /^\d{4}-\d{2}-\d{2}#/.test(sent) ? jobDay(net, sent) : sent;
				const hit = this.board.jobs.get(id) ?? this.recent.get(id)?.c;
				if (hit) return structuredClone(hit);
				// Rush jobs come from their slot's seed; the engine checks they are still open.
				const rush = /^(.+)#rush(\d+)$/.exec(id);
				if (rush && rush[1] === jobDay(net, day)) return rushJob(net, g, day, Number(rush[2])) ?? undefined;
				branch ??= new Map(branchContracts(net, g, day, state).map((c) => [c.id, c]));
				const b = branch.get(id);
				return b && structuredClone(b);
			},
			mail: (id) => {
				const m = this.mail.offers.get(id);
				return m && structuredClone(m);
			},
			booking: (id) => {
				const o = this.books.offers.get(id);
				return o && structuredClone(o);
			}
		};
	}
}
