// The server's check on what the app sends. The app plans jobs and routes itself so play feels instant,
// but only what was really on offer counts: with an Authority in the context, settle() swaps in the
// server's own copy of the contract and re-plans the route, so a doctored job, fare or leg changes nothing.
import { CITIES, type CityPack, heldIndex, stageHeld, tierIndex } from '../meta.ts';
import { ENGINE_VERSION, migrate } from './save.ts';
import { UPGRADES } from './tuning.ts';
import { isBranchRoom } from '../company.ts';
import { companyWide } from './levels.ts';
import { GameError } from './errors.ts';
import { replanOption } from './planning.ts';
import { loadFromState } from './bookings.ts';
import { isMessengerId, messengerJob } from './messenger.ts';
import { dayOf } from './clock.ts';
import { checkShape } from './shape.ts';
import { cleanStanding } from './standing.ts';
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
	'branch-room',
	'open-office',
	'move',
	'fit-out',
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

/**
 * Has the company taken this job already? By its number; and for a city whose numbers didn't carry its name before
 * 24 Dec (contracts.ts jobDay), by the old one where the company's own books say it was that city's job.
 */
export function wasTaken(s: GameState, id: string, cityId: string): boolean {
	if (s.taken.includes(id)) return true;
	if (!id.startsWith(`${cityId}:`)) return false;
	const old = id.slice(cityId.length + 1);
	return s.taken.includes(old) && (s.shipments.some((x) => x.contract.id === old && (x.city ?? s.city) === cityId) || s.ledger.some((l) => l.contractId === old && (l.city ?? s.city) === cityId));
}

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
				: (a.contract(id) ?? loadFromState(s, id, dayOf(ctx.now, ctx.city.timezone)));
	if (!contract) throw new GameError('That job is no longer on the board.');
	if (!Array.isArray(ev.option?.legs)) throw new GameError('Plan the job again.');
	// The way the player chose, laid on the server's own map and priced there: each line really runs between
	// those stations, today, for this company. The server never has to find the same way itself (a moment
	// later, two equal ways, a train due or gone can all change what a search turns up), and the times,
	// tariff and risk are always its own.
	const option = replanOption(s, ctx, contract, ev.option, a.alerts);
	if (!option) throw new GameError('That route can’t be run right now. Plan the job again.');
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

/**
 * A building as uploaded: a stage of 1 to 3, no further than the charters held there allow (a stage can't be
 * claimed that wasn't reached or held), and a short station id. Null when it is damaged.
 */
function cleanBuilding(raw: unknown, city: CityPack, charters: string[]): GameState['building'] | null {
	const b = raw as { stage?: unknown; station?: unknown; pieces?: unknown } | null;
	if (!b || typeof b !== 'object' || Array.isArray(b) || !Number.isInteger(b.stage) || (b.stage as number) < 1 || (b.stage as number) > 3) return null;
	if (b.station !== undefined && (typeof b.station !== 'string' || b.station.length > 60)) return null;
	if (b.pieces !== undefined && (!Array.isArray(b.pieces) || b.pieces.length > 40 || !b.pieces.every((x) => typeof x === 'string' && x.length <= 40))) return null;
	const stage = Math.min(b.stage as number, stageHeld(city, heldIndex(city, charters))) as 1 | 2 | 3;
	const pieces = stage === 3 ? [...new Set((b.pieces ?? []) as string[])] : [];
	return { stage, ...(typeof b.station === 'string' && stage === 3 ? { station: b.station } : {}), ...(pieces.length ? { pieces } : {}) };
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
	// Charters by id: a short list of short names, at least one of them on the city's ladder.
	const charters = (ids: unknown, city: CityPack) =>
		Array.isArray(ids) && ids.length > 0 && ids.length <= 40 && ids.every((x) => typeof x === 'string' && x.length <= 40) && ids.some((x) => tierIndex(city, x) >= 0);
	if (!charters(s.charters, home)) bad('the charter is unknown');
	if (!s.offices || typeof s.offices !== 'object' || Array.isArray(s.offices)) bad('its offices are missing');
	for (const [id, o] of Object.entries(s.offices)) {
		const city = CITIES[id];
		if (!city || id === s.city) bad(`it has an office in an unknown city`);
		if (!o || !charters(o.charters, city)) bad(`its ${city.name} charter is unknown`);
		// An office's own levels (engine 14): only a city's own improvements, each within its levels.
		if (o.upgrades !== undefined) {
			if (!o.upgrades || typeof o.upgrades !== 'object' || Array.isArray(o.upgrades)) bad(`its ${city.name} improvements are damaged`);
			for (const [k, lvl] of Object.entries(o.upgrades))
				if (!isUpgrade(k) || companyWide(k) || !Number.isInteger(lvl) || lvl! < 0 || lvl! > UPGRADES[k].max) bad(`its ${city.name} improvements are damaged`);
		}
		if (o.charterLine !== undefined && (typeof o.charterLine !== 'string' || o.charterLine.length > 60)) bad(`its ${city.name} chartered line is damaged`);
		if (o.building !== undefined) o.building = cleanBuilding(o.building, city, o.charters) ?? bad(`its ${city.name} building is damaged`);
	}
	if (s.building !== undefined) s.building = cleanBuilding(s.building, home, s.charters) ?? bad('its building is damaged');
	for (const k of Object.keys(UPGRADES) as (keyof typeof UPGRADES)[]) {
		const lvl = s.upgrades?.[k] ?? 0;
		if (!Number.isInteger(lvl) || lvl < 0 || lvl > UPGRADES[k].max) bad(`${UPGRADES[k].name.toLowerCase()} is at an impossible level`);
	}
	for (const key of ['shipments', 'ledger', 'log', 'taken', 'mail', 'branches', 'served', 'medals', 'milestones', 'objectivesDone'] as const)
		if (!isArr(s[key])) bad(`its ${key} are missing`);
	if (s.branches.some((b) => !b || typeof b.station !== 'string' || (b.room !== undefined && !isBranchRoom(b.room)))) bad('a branch is damaged');
	if (s.shipments.some((sh) => !sh || typeof sh.id !== 'string' || !sh.contract || !isArr(sh.lots))) bad('a shipment is damaged');
	if (s.ledger.some((l) => !l || !isNum(l.payout) || !isNum(l.tariff))) bad('a ledger line is damaged');
	if (s.log.some((e) => !e || !isNum(e.id) || typeof e.text !== 'string')) bad('the log is damaged');
	checkShape(s, now);
	if (s.totals === undefined) s.totals = {};
	if (!s.totals || typeof s.totals !== 'object' || Array.isArray(s.totals)) bad('its lifetime totals are damaged');
	for (const [id, t] of Object.entries(s.totals)) {
		if (!CITIES[id]) bad('it has totals for an unknown city');
		const counts = [t?.deliveries, t?.onTime, t?.onTimeBoard, t?.mailRuns, t?.rescues, t?.events, t?.crates, t?.commuterRuns];
		if (counts.some((n) => !Number.isInteger(n) || n < 0 || n > 1e7) || !isArr(t.lines) || !isArr(t.stations)) bad('its lifetime totals are damaged');
		if (t.onTimeBoard > t.deliveries || t.onTime > t.deliveries + t.mailRuns) bad('its lifetime totals don’t add up');
	}
	s.rules = cleanRules(s.rules);
	const standing = cleanStanding(s.standing, Object.keys(CITIES));
	if (standing) s.standing = standing;
	else delete s.standing;
	s.lastTick = isNum(s.lastTick) && s.lastTick > 0 && s.lastTick <= now ? s.lastTick : now;
	const behind = Object.entries(s.ticks ?? {}).filter(([id, t]) => Object.hasOwn(CITIES, id) && isNum(t) && t > 0 && t < s.lastTick);
	if (behind.length) s.ticks = Object.fromEntries(behind);
	else delete s.ticks;
	return s;
}
