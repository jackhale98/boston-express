// Progression, clients, objectives, ranks and the day's conditions. Pure data and functions; the
// city-specific parts (the charter ladder, clients, objectives) come from the city pack.
import { BANDS, bandAt, DEFAULT_ZONE, setCityZone } from '../schedule.ts';
import { BOSTON } from './city/boston.ts';
import { NEW_YORK } from './city/nyc.ts';
import type { CityPack, Client, Feature, ObjectiveTemplate, PackMode, Progress, Tier, TierId } from './city/pack.ts';

export type CargoKind =
	| 'parcels'
	| 'newspapers'
	| 'programmes'
	| 'fragile'
	| 'heavy'
	| 'bulk'
	| 'perishables'
	| 'vip'
	| 'multidrop'
	| 'mainline'
	| 'street'
	| 'harbor'
	| 'mail';

export type UpgradeKey = 'porters' | 'depot' | 'telegraph' | 'insurance' | 'wagons' | 'hoist' | 'cold' | 'charters';

// ---------- the city and its charter ladder ----------

export type { CityPack, Client, Feature, ObjectiveTemplate, PackMode, Progress, Tier, TierId };

/** Every city the game knows, by id. */
export const CITIES: Record<string, CityPack> = { [BOSTON.id]: BOSTON, [NEW_YORK.id]: NEW_YORK };
// Each city's timetable is read on its own clock.
for (const c of Object.values(CITIES)) setCityZone(c.id, c.timezone);
/** Where a company starts when nothing says otherwise. */
export const DEFAULT_CITY = BOSTON.id;
export function cityPack(id: string | undefined): CityPack {
	const p = CITIES[id ?? DEFAULT_CITY];
	if (!p) throw new Error(`Unknown city ${id}`);
	return p;
}
/** A company's home city: where it was founded, and where its own charter (`tier`) applies. */
export const homeOf = (s: { city?: string }) => cityPack(s.city);

/** What a save holds of its charters: by id, the home city's and each office's (engine 12). */
export interface HoldsCharters {
	city?: string;
	charters?: TierId[];
	offices?: Record<string, { charters?: TierId[]; building?: { stage: 1 | 2 | 3 } }>;
	building?: { stage: 1 | 2 | 3 };
}

/**
 * Where on a city's ladder a set of held charters (by id) reaches: the position of the highest one still on
 * the ladder. Charters are stored by id, so a city pack can insert, reorder or take charters off its ladder
 * without a save migration. An id no longer on the ladder is passed over: the company keeps the highest
 * remaining charter it held, at or below that one's old place, and never drops below a charter it still
 * holds. Every company in a city holds its first charter.
 */
export function heldIndex(city: CityPack, ids: readonly TierId[] | undefined): number {
	let t = 0;
	for (const id of ids ?? []) t = Math.max(t, tierIndex(city, id));
	return t;
}

/**
 * The ids a company holds once it reaches position `tier` on a city's ladder: every charter up to it, plus
 * any it held before that the ladder no longer has (kept, so nothing held is ever lost).
 */
export function chartersTo(city: CityPack, tier: number, before: readonly TierId[] = []): TierId[] {
	const ids = city.ladder.slice(0, Math.max(0, Math.min(city.ladder.length - 1, tier)) + 1).map((t) => t.id);
	return [...ids, ...before.filter((id) => !ids.includes(id))];
}

/**
 * The company's charter in a city, as a position on that city's ladder now: its own for the home city, an
 * office's for another, -1 where it has no office (it holds nothing there). Worked out from the ids held.
 */
export function tierIn(s: HoldsCharters, city: CityPack): number {
	if (city.id === (s.city ?? DEFAULT_CITY)) return heldIndex(city, s.charters);
	const o = s.offices?.[city.id];
	return o ? heldIndex(city, o.charters) : -1;
}
/** The company's charter in its home city, as a position on that ladder. */
export const homeTier = (s: HoldsCharters) => tierIn(s, cityPack(s.city));

/**
 * A copy of a company holding the charters up to `tier` in a city (for "what if" questions and tests), in the
 * building those charters bring without buying anything (stageFor): it never stands in a stage it has passed.
 */
export function withTier<S extends HoldsCharters>(s: S, city: CityPack, tier: number): S {
	const raise = (b: { stage: 1 | 2 | 3 } | undefined) => {
		const stage = stageFor(city, tier);
		return stage > (b?.stage ?? 1) ? { building: { ...b, stage } } : {};
	};
	if (city.id === (s.city ?? DEFAULT_CITY)) return { ...s, charters: chartersTo(city, tier), ...raise(s.building) };
	const o = s.offices?.[city.id];
	return { ...s, offices: { ...s.offices, [city.id]: { ...o, charters: chartersTo(city, tier), ...raise(o?.building) } } };
}

/**
 * The company's building a company holding `tier` charters in a city stands in without buying anything
 * (engine/building.ts): its own building once it holds the charter that opens branch offices, the rented room
 * above a shop before. Headquarters downtown is bought.
 */
export function stageFor(city: CityPack, tier: number): 1 | 2 {
	return unlocked(city, tier, 'branches') ? 2 : 1;
}

/** The stage held charters alone allow: headquarters too where the charter that offers it is held (a migration's rule). */
export function stageHeld(city: CityPack, tier: number): 1 | 2 | 3 {
	return unlocked(city, tier, 'headquarters') ? 3 : stageFor(city, tier);
}

export const clientById = (city: CityPack, id: string) => city.clients.find((c) => c.id === id);

/** Where a charter sits on a city's ladder, or -1 if the city has no such charter. */
export const tierIndex = (city: CityPack, id: TierId): number => city.ladder.findIndex((t) => t.id === id);
/** Whether a company at `tier` holds the named charter (never, if the city has none). */
export function reached(city: CityPack, tier: number, id: TierId): boolean {
	const i = tierIndex(city, id);
	return i >= 0 && tier >= i;
}
/** The charter that opens a feature (branches, mail, rules, rescue), or -1 if the city never does. */
export const featureTier = (city: CityPack, f: Feature): number => city.ladder.findIndex((t) => t.features?.includes(f));
export function unlocked(city: CityPack, tier: number, f: Feature): boolean {
	const i = featureTier(city, f);
	return i >= 0 && tier >= i;
}
/** The charter that brings a service, 0 if every company has it, -1 if the city never offers it. */
export function modeTier(city: CityPack, m: PackMode): number {
	if (city.baseModes.includes(m) && city.baseLines.includes(m)) return 0;
	return city.ladder.findIndex((t) => t.modes?.includes(m));
}
const held = (city: CityPack, tier: number) => (tier < 0 ? [] : city.ladder.slice(0, tier + 1));

/** Services a company may book cargo on at this tier (none where it holds no charter). */
export function modesFor(city: CityPack, tier: number): PackMode[] {
	if (tier < 0) return [];
	return [...new Set([...city.baseModes, ...held(city, tier).flatMap((t) => t.modes ?? [])])];
}
/** Services a company sees on its map and may charter at this tier. */
export function lineModesFor(city: CityPack, tier: number): PackMode[] {
	return [...new Set([...city.baseLines, ...held(city, tier).flatMap((t) => t.modes ?? [])])];
}

/**
 * The charter a record's counts alone earn (`need`), as the ladder stood before good days and the logbook.
 * Old save migrations use it; play itself asks charterReached (engine/standing.ts), which adds the slow gates.
 */
export function tierReached(city: CityPack, p: Progress): number {
	let t = 0;
	for (let i = 1; i < city.ladder.length; i++) {
		const need = city.ladder[i].need;
		const ok = (Object.keys(need) as (keyof Progress)[]).every((k) => p[k] >= (need[k] ?? 0));
		if (ok) t = i;
		else break;
	}
	return t;
}

/** The charter that brings a cargo kind, or -1 if the city never carries it. */
export const kindTier = (city: CityPack, kind: CargoKind): number => city.ladder.findIndex((t) => t.kinds.includes(kind));
/** The charter that sells an upgrade, or -1 if the city never does. */
export const upgradeTier = (city: CityPack, k: UpgradeKey): number => city.ladder.findIndex((t) => t.upgrades.includes(k));

/**
 * The charter needed to buy the next level of an upgrade: two levels come with the upgrade's own charter,
 * and each later pair with the charter two steps on, so the company's power grows with what it is allowed
 * to carry. Never past the city's level cap (Dispatcher rules in Boston): no upgrade waits on the luck of a rescue.
 */
export function levelTier(city: CityPack, k: UpgradeKey, current: number): number {
	const own = upgradeTier(city, k);
	if (own < 0) return -1;
	return Math.min(tierIndex(city, city.levelCap), own + 2 * Math.floor(current / 2));
}

/** Whether an objective is offered at this tier. */
export const objectiveOpen = (city: CityPack, o: ObjectiveTemplate, tier: number) => !o.after || reached(city, tier, o.after);

/** Trust above 3 earns a 10% premium, above 6 a 20% premium and roomier windows. */
export function trustBonus(trust: number): number {
	return trust >= 6 ? 0.2 : trust >= 3 ? 0.1 : 0;
}

// ---------- conditions ----------

export interface Condition {
	id: string;
	label: string;
	payMul: number;
	windowMul: number;
	capacityMul: number;
}

const clocks = new Map<string, Intl.DateTimeFormat>();
/**
 * The local time of a moment in a city's time zone (its pack's `timezone`; Boston's, Eastern, when none is given).
 * The name is from when Boston was the only city.
 */
export function bostonClock(now: number, zone: string = DEFAULT_ZONE): { hour: number; minute: number; weekday: number } {
	let f = clocks.get(zone);
	if (!f) clocks.set(zone, (f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: 'numeric', weekday: 'short', hour12: false })));
	const parts = f.formatToParts(new Date(now));
	const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
	const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	return { hour: Number(get('hour')) % 24, minute: Number(get('minute')), weekday: days.indexOf(get('weekday')) };
}

/** The real city sets the mood: rush hours crowd trains, snow slows everything, late nights pay extra. By the city's own clock (`zone`). */
export function conditions(now: number, alerts: { short?: string; header?: string }[] = [], zone: string = DEFAULT_ZONE): Condition[] {
	const { hour, minute } = bostonClock(now, zone);
	const t = hour + minute / 60;
	const out: Condition[] = [];
	// The timetable's own rush hours (holidays run as the kind of day they are), not a clock of our own.
	const band = BANDS[bandAt(now, zone)]?.id;
	const weekdayRush = band === 'weekday morning rush' || band === 'weekday evening rush';
	if (weekdayRush)
		out.push({ id: 'rush', label: 'Rush hour: trains are packed, so less fits aboard, but city deliveries pay 15% more.', payMul: 1.15, windowMul: 1, capacityMul: 0.75 });
	if (alerts.some((a) => /snow|winter storm|blizzard/i.test(`${a.short ?? ''} ${a.header ?? ''}`)))
		out.push({ id: 'snow', label: 'Snow on the line: windows are a quarter longer and pay is 20% higher.', payMul: 1.2, windowMul: 1.25, capacityMul: 1 });
	if (t >= 22 || t < 1)
		// Fewer trains at night: the timetable's own longer waits give the extra time now (disruptionAllowance).
		out.push({ id: 'late', label: 'Late service: trains are fewer and night work pays 10% more.', payMul: 1.1, windowMul: 1, capacityMul: 1 });
	return out;
}

export function combine(cs: Condition[]) {
	return cs.reduce((m, c) => ({ payMul: m.payMul * c.payMul, windowMul: m.windowMul * c.windowMul, capacityMul: m.capacityMul * c.capacityMul }), {
		payMul: 1,
		windowMul: 1,
		capacityMul: 1
	});
}

/** Monday of the service day's week, as YYYY-MM-DD: the weekly ledger's key. */
export function weekOf(day: string): string {
	const d = new Date(day + 'T12:00:00Z');
	const dow = (d.getUTCDay() + 6) % 7;
	d.setUTCDate(d.getUTCDate() - dow);
	return d.toISOString().slice(0, 10);
}
