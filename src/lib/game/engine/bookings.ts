// Long contracts in play: signing one, its loads as jobs, counting them in, and the end (finished or lapsed).
import { clientById, cityPack } from '../meta.ts';
import { dayOf } from './clock.ts';
import { GameError } from './errors.ts';
import { log, name } from './text.ts';
import type { Booking, BookingOffer, Contract, Ctx, GameState, Shipment } from './types.ts';

/** How many loads of one long contract may ride at once: one, so a contract is paced through its days. */
export const LOADS_AT_ONCE = 1;
/** Long contracts a company may hold at once: one, and a second from the Dispatcher rules charter. */
export const bookingSlots = (rules: boolean) => (rules ? 2 : 1);

const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Load n (from 1) of a long contract signed on `signed`, as a job to take on the given service day. Each
 * signing's loads have job numbers of their own, so no load of one can be mistaken for another's.
 */
export function bookingLoad(o: BookingOffer, n: number, day: string, signed: string): Contract {
	return {
		id: `${o.id}#${signed}#load${n}`,
		day,
		kind: o.kind,
		goods: o.goods,
		crates: o.crates,
		from: o.from,
		to: o.to,
		km: o.km,
		bestMin: o.bestMin,
		windowMin: o.windowMin,
		...(o.refMin !== undefined ? { refMin: o.refMin } : {}),
		rate: o.rate,
		client: o.client,
		booking: o.id
	};
}

/** The loads a company can take now on its long contracts in a city. */
export function bookingJobs(s: GameState, cityId: string, day: string): Contract[] {
	const out: Contract[] = [];
	for (const b of s.bookings ?? []) {
		if (b.offer.city !== cityId || b.taken >= b.offer.loads || day > b.due) continue;
		if (b.taken - b.done < LOADS_AT_ONCE) out.push(bookingLoad(b.offer, b.taken + 1, day, b.signed));
	}
	return out;
}

/** The server's copy of a load the app asks to take: only the next load of a contract the company holds. */
export function loadFromState(s: GameState, id: string, day: string): Contract | undefined {
	const m = /^(.+#book[\w.]+)#\d{4}-\d{2}-\d{2}#load(\d+)$/.exec(id);
	if (!m) return undefined;
	return bookingJobs(s, m[1].slice(0, m[1].indexOf(':')), day).find((c) => c.id === id);
}

/**
 * Whether the company has already held this offer: finished or lapsed, it stays done for the week. Its loads'
 * job numbers are spent, so signing it again would make a contract none of whose loads could be taken.
 */
export function bookingUsed(s: GameState, offerId: string): boolean {
	return (s.bookings ?? []).some((b) => b.offer.id === offerId) || s.taken.some((id) => id.startsWith(`${offerId}#`) && id.includes('#load'));
}

export function signBooking(s: GameState, ctx: Ctx, offer: BookingOffer, slots: number) {
	const day = dayOf(ctx.now, ctx.city.timezone);
	const held = s.bookings ?? [];
	if (offer.city !== ctx.city.id) throw new GameError('That long contract is in another city.');
	if (held.some((b) => b.offer.id === offer.id)) throw new GameError('You already hold that contract.');
	if (bookingUsed(s, offer.id)) throw new GameError('You have already run that long contract this week.');
	if (held.length >= slots) throw new GameError(slots > 1 ? 'You already hold two long contracts.' : 'Finish your long contract before signing another.');
	s.bookings = [...held, { offer, signed: day, due: addDays(day, offer.days - 1), taken: 0, done: 0, onTime: 0 }];
	const who = offer.client ? clientById(cityPack(offer.city), offer.client)?.name : undefined;
	log(s, ctx, 'booking-signed', `Signed a long contract${who ? ` with ${who}` : ''}: ${offer.loads} loads of ${offer.goods}, ${name(ctx, offer.from)} to ${name(ctx, offer.to)}, ${offer.purpose}.`);
}

/** A load taken: counted against its contract. */
export function loadTaken(s: GameState, c: Contract) {
	const b = (s.bookings ?? []).find((x) => x.offer.id === c.booking);
	if (b) b.taken++;
}

/** A load delivered: counted in, on time or not. */
export function loadDelivered(s: GameState, sh: Shipment, onTime: boolean) {
	const b = (s.bookings ?? []).find((x) => x.offer.id === sh.contract.booking);
	if (!b) return;
	b.done++;
	if (onTime) b.onTime++;
}

/** Contracts finished pay their bonus; those past their last day with nothing left riding lapse. */
export function settleBookings(s: GameState, ctx: Ctx) {
	if (!s.bookings?.length) return;
	const keep: Booking[] = [];
	for (const b of s.bookings) {
		const o = b.offer;
		// Each contract's days are its own city's.
		const day = dayOf(ctx.now, cityPack(o.city).timezone);
		const riding = b.taken - b.done;
		const who = o.client ? clientById(cityPack(o.city), o.client)?.name : undefined;
		if (b.done >= o.loads) {
			const full = b.onTime * 4 >= o.loads * 3;
			const bonus = full ? o.bonus : Math.round(o.bonus / 2);
			s.cash += bonus;
			if (o.client) {
				const rec = (s.clients[o.client] ??= { trust: 0, delivered: 0 });
				rec.trust = Math.min(10, rec.trust + (full ? 2 : 0));
			}
			log(
				s,
				ctx,
				'booking-done',
				`Long contract complete: all ${o.loads} loads of ${o.goods}${who ? ` for ${who}` : ''}, ${b.onTime} on time. Bonus $${bonus}${full ? '' : ', half for the late loads'}.`
			);
			continue;
		}
		if (day > b.due && riding <= 0) {
			if (o.client) {
				const rec = (s.clients[o.client] ??= { trust: 0, delivered: 0 });
				rec.trust = Math.max(0, rec.trust - 2);
			}
			log(s, ctx, 'booking-lapsed', `The long contract${who ? ` with ${who}` : ''} lapsed with ${b.done} of ${o.loads} loads delivered. No bonus.`);
			continue;
		}
		keep.push(b);
	}
	s.bookings = keep;
}
