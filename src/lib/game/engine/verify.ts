// The server's check on what the app sends. The app plans jobs and routes itself so play feels instant,
// but only what was really on offer counts: with an Authority in the context, settle() swaps in the
// server's own copy of the contract and re-plans the route, so a doctored job, fare or leg changes nothing.
import { CITIES } from '../meta.ts';
import { ENGINE_VERSION, migrate } from './save.ts';
import { UPGRADES } from './tuning.ts';
import { GameError } from './errors.ts';
import { optionsForContract, replanOption } from './planning.ts';
import { loadFromState } from './bookings.ts';
import { isMessengerId, messengerJob } from './messenger.ts';
import { dayOf } from './clock.ts';
import type { AlertView, BookingOffer, Contract, Ctx, GameEvent, GameState, MailRoute, Rules } from './types.ts';
import { legRouteIds, type RouteOption } from '../routing.ts';

/**
 * The events a player sends: the app passes these to the server, and the server takes only these from it
 * (ticks and catch-ups it makes itself). One list for both ends, so a new kind of action can't be left out
 * of one of them.
 */
export const PLAYER_EVENTS: ReadonlySet<GameEvent['type']> = new Set<GameEvent['type']>([
	'accept',
	'buy',
	'reroute',
	'charter',
	'rules',
	'sign-mail',
	'drop-mail',
	'sign-booking',
	'check-in',
	'give-up',
	'board',
	'open-branch',
	'close-branch',
	'open-office',
	'reset'
]);

/** What the server knows was on offer, and the disruptions it sees. */
export interface Authority {
	contract(id: string): Contract | undefined;
	mail(id: string): MailRoute | undefined;
	/** This week's long contract with this id, if it is on offer. */
	booking?(id: string): BookingOffer | undefined;
	alerts: AlertView[];
}

/**
 * Same route, same stops, same service: how a planned option is recognised again. A leg on shared track
 * counts by every line that can carry it, so a Green Line leg the app planned on the E and the server on
 * the D (whichever its search met first) is the same leg.
 */
export const optionKey = (o: Pick<RouteOption, 'legs' | 'service'>) =>
	`${o.service ?? 'standard'}|${o.legs.map((l) => `${Array.isArray(l.accept) ? legRouteIds(l).sort().join('+') : l.routeId}:${l.from}>${l.to}`).join('|')}`;

export function authorizeAccept(
	s: GameState,
	ctx: Ctx,
	ev: Extract<GameEvent, { type: 'accept' }>
): { contract: Contract; option: RouteOption; alerts: AlertView[] } {
	const a = ctx.authority;
	if (!a) return { contract: ev.contract, option: ev.option, alerts: ev.alerts ?? [] };
	// A long contract's next load is the company's own to take: the server rebuilds it from the save.
	// So is a messenger job: it is worked out from the day and the trip, which the server can do too.
	const id = ev.contract?.id;
	const contract =
		typeof id !== 'string'
			? undefined
			: isMessengerId(id)
				? messengerJob(ctx.net, ctx.graph, id)
				: (a.contract(id) ?? loadFromState(s, id, dayOf(ctx.now)));
	if (!contract) throw new GameError('That job is no longer on the board.');
	if (!Array.isArray(ev.option?.legs)) throw new GameError('Plan the job again.');
	const want = optionKey(ev.option);
	// The shortlist first; failing that, every way the server's own search finds. The app planned a moment
	// earlier, and a train due or gone in between can reshuffle which ways make the shortlist without the
	// chosen way being any less real.
	// Last, the way itself laid on the server's own map: the app and the server can each find a different
	// one of two equal ways (or work from network copies fetched at different times), and a real way the
	// company can run shouldn't be turned down for that. Times and prices are always the server's.
	const option =
		optionsForContract(s, ctx, contract, a.alerts).find((o) => optionKey(o) === want) ??
		optionsForContract(s, ctx, contract, a.alerts, true).find((o) => optionKey(o) === want) ??
		replanOption(s, ctx, contract, ev.option, a.alerts);
	if (!option) throw new GameError('That route has changed since you planned it. Plan the job again.');
	return { contract, option, alerts: a.alerts };
}

export function authorizeMail(ctx: Ctx, offer: MailRoute): MailRoute {
	const a = ctx.authority;
	if (!a) return offer;
	const real = typeof offer?.id === 'string' ? a.mail(offer.id) : undefined;
	if (!real) throw new GameError('That mail route is no longer offered.');
	return real;
}

export function authorizeBooking(ctx: Ctx, offer: BookingOffer): BookingOffer {
	const a = ctx.authority;
	if (!a) return offer;
	const real = typeof offer?.id === 'string' && a.booking ? a.booking(offer.id) : undefined;
	if (!real) throw new GameError('That long contract is no longer offered.');
	return real;
}

/** Player settings arrive as sent: keep only well-formed values. */
export function cleanRules(r: Partial<Rules> | undefined): Rules {
	const limit = r?.crowdLimit;
	return {
		reroute: r?.reroute === true,
		liftOut: r?.liftOut === true,
		crowdLimit: typeof limit === 'number' && Number.isFinite(limit) ? Math.max(0, Math.min(100, Math.round(limit))) : null
	};
}

export const isUpgrade = (k: unknown): k is keyof typeof UPGRADES => typeof k === 'string' && Object.hasOwn(UPGRADES, k);

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isArr = Array.isArray;

/**
 * A company uploaded from a device: bring it to this engine and make sure it is well formed, so a
 * broken or hand-edited save can't upset the server's tick. Throws with a plain reason when it isn't.
 */
export function checkUpload(raw: unknown, now: number): GameState {
	if (!raw || typeof raw !== 'object') throw new Error('no company in it');
	const s = migrate(raw, now);
	if (s.v !== ENGINE_VERSION) throw new Error('it comes from a newer version of the app');
	const bad = (why: string) => {
		throw new Error(why);
	};
	if (!isNum(s.cash) || Math.abs(s.cash) > 1e9) bad('the cash isn’t a sensible number');
	const home = CITIES[s.city];
	if (!home) bad('its home city is unknown');
	if (!Number.isInteger(s.tier) || s.tier < 0 || s.tier >= home.ladder.length) bad('the charter is unknown');
	if (!s.offices || typeof s.offices !== 'object' || Array.isArray(s.offices)) bad('its offices are missing');
	for (const [id, o] of Object.entries(s.offices)) {
		const city = CITIES[id];
		if (!city || id === s.city) bad(`it has an office in an unknown city`);
		if (!o || !Number.isInteger(o.tier) || o.tier < 0 || o.tier >= city.ladder.length) bad(`its ${city.name} charter is unknown`);
	}
	for (const k of Object.keys(UPGRADES) as (keyof typeof UPGRADES)[]) {
		const lvl = s.upgrades?.[k] ?? 0;
		if (!Number.isInteger(lvl) || lvl < 0 || lvl > UPGRADES[k].max) bad(`${UPGRADES[k].name.toLowerCase()} is at an impossible level`);
	}
	for (const key of ['shipments', 'ledger', 'log', 'taken', 'mail', 'branches', 'served', 'medals', 'milestones', 'objectivesDone'] as const)
		if (!isArr(s[key])) bad(`its ${key} are missing`);
	if (s.shipments.some((sh) => !sh || typeof sh.id !== 'string' || !sh.contract || !isArr(sh.lots))) bad('a shipment is damaged');
	if (s.ledger.some((l) => !l || !isNum(l.payout) || !isNum(l.tariff))) bad('a ledger line is damaged');
	if (s.log.some((e) => !e || !isNum(e.id) || typeof e.text !== 'string')) bad('the log is damaged');
	if (s.totals === undefined) s.totals = {};
	if (!s.totals || typeof s.totals !== 'object' || Array.isArray(s.totals)) bad('its lifetime totals are damaged');
	for (const [id, t] of Object.entries(s.totals)) {
		if (!CITIES[id]) bad('it has totals for an unknown city');
		const counts = [t?.deliveries, t?.onTime, t?.onTimeBoard, t?.mailRuns, t?.rescues, t?.events, t?.crates, t?.commuterRuns];
		if (counts.some((n) => !Number.isInteger(n) || n < 0 || n > 1e7) || !isArr(t.lines) || !isArr(t.stations)) bad('its lifetime totals are damaged');
		if (t.onTimeBoard > t.deliveries || t.onTime > t.deliveries + t.mailRuns) bad('its lifetime totals don’t add up');
	}
	s.rules = cleanRules(s.rules);
	s.lastTick = isNum(s.lastTick) && s.lastTick > 0 && s.lastTick <= now ? s.lastTick : now;
	return s;
}
