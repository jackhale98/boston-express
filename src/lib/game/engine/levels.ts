// Improvements, city by city (engine 14). A city's own improvements (porters, depot, wagons, hoist, cold storage,
// charters and the chartered line) are held in each city the company works in, opened by the charters held there;
// the Telegraph office and Insurance (COMPANY_WIDE) belong to the whole company. Home against away, never one city
// against another: the home city's levels are `s.upgrades` and `s.charterLine`, as before; an office's are its own
// `upgrades` and `charterLine`. Everything that reads a level asks here, for the city in play.
import { type CityPack, type UpgradeKey, DEFAULT_CITY, cityPack, levelTier, tierIn, upgradeTier } from '../meta.ts';
import { COMPANY_WIDE, NO_UPGRADES, UPGRADES, upgradeCost } from './tuning.ts';
import type { GameState, Office, Upgrades } from './types.ts';

/** What a save holds of its improvements. */
export type HoldsLevels = Pick<GameState, 'upgrades' | 'charterLine'> & { city?: string; offices?: Record<string, Pick<Office, 'upgrades' | 'charterLine'>> };

type CityRef = string | Pick<CityPack, 'id'>;
const idOf = (c: CityRef) => (typeof c === 'string' ? c : c.id);

/** Is an improvement the whole company's (bought once, on the home city's ladder) rather than each city's own? */
export const companyWide = (k: UpgradeKey) => COMPANY_WIDE.includes(k);
/** The improvements each city holds for itself. */
export const CITY_UPGRADES = (Object.keys(UPGRADES) as UpgradeKey[]).filter((k) => !companyWide(k));

/** Is this the company's home city? */
export const isHome = (s: { city?: string }, city: CityRef) => idOf(city) === (s.city ?? DEFAULT_CITY);

/**
 * The company's improvement levels in a city: its own there, with the company-wide ones. A city with no office
 * holds none of its own. The home city's are `s.upgrades` itself (read it, don't write it: see setLevel).
 */
export function levelsIn(s: HoldsLevels, city: CityRef): Upgrades {
	if (isHome(s, city)) return s.upgrades;
	const out: Upgrades = { ...NO_UPGRADES, ...s.offices?.[idOf(city)]?.upgrades };
	for (const k of COMPANY_WIDE) out[k] = s.upgrades[k];
	return out;
}

/** The line the company charters in a city, if any. */
export const lineIn = (s: HoldsLevels, city: CityRef): string | null => (isHome(s, city) ? s.charterLine : (s.offices?.[idOf(city)]?.charterLine ?? null));

/** The company as a city sees it: its levels and chartered line there (what trainSpace and the gauge take). */
export const atCity = (s: HoldsLevels, city: CityRef): Pick<GameState, 'upgrades' | 'charterLine'> => ({ upgrades: levelsIn(s, city), charterLine: lineIn(s, city) });

/** Set a level where it is held: a company-wide one, or the home city's, on the company; an office's in its office. */
export function setLevel(s: GameState, city: CityRef, k: UpgradeKey, lvl: number) {
	if (companyWide(k) || isHome(s, city)) {
		s.upgrades[k] = lvl;
		return;
	}
	const o = s.offices[idOf(city)];
	if (!o) throw new Error(`No office in ${idOf(city)}`);
	o.upgrades = { ...o.upgrades, [k]: lvl };
}

/** Charter a line in a city. */
export function setLine(s: GameState, city: CityRef, routeId: string) {
	if (isHome(s, city)) s.charterLine = routeId;
	else s.offices[idOf(city)].charterLine = routeId;
}

/** A copy of a company with one level set in a city (for "what if" questions: what Wagons would open, say). */
export function withLevel(s: GameState, city: CityRef, k: UpgradeKey, lvl: number): GameState {
	const c = { ...s, upgrades: { ...s.upgrades }, offices: { ...s.offices } };
	if (!companyWide(k) && !isHome(s, city)) c.offices[idOf(city)] = { ...c.offices[idOf(city)] };
	setLevel(c, city, k, lvl);
	return c;
}

/**
 * The most levels of an improvement a city's charters allow a company at `tier` there: none before the charter that
 * sells it, then each pair as levelTier opens them, up to the top level.
 */
export function levelsAllowed(city: CityPack, k: UpgradeKey, tier: number): number {
	const own = upgradeTier(city, k);
	if (own < 0 || tier < own) return 0;
	let n = 0;
	while (n < UPGRADES[k].max && levelTier(city, k, n) <= tier) n++;
	return n;
}

/**
 * Where an improvement's next level is bought from a city on screen: the city whose ladder opens it (the home city
 * for a company-wide one), the company's charter there, the level now, and its price (away from home, a city's own
 * levels cost OFFICE_PRICE times as much).
 */
export function shopFor(s: GameState, city: CityPack, k: UpgradeKey) {
	const at = companyWide(k) ? cityPack(s.city) : city;
	const away = !companyWide(k) && !isHome(s, at);
	const lvl = levelsIn(s, at)[k];
	return { city: at, tier: tierIn(s, at), lvl, away, cost: upgradeCost(k, lvl, away) };
}
