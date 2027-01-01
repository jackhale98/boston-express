// A city pack: everything the game needs to know about one city's network that isn't in the live data.
// The engine asks the pack, by name, what a company may carry, book and do; it never counts positions on
// the ladder. A new city is a new pack (plus a feed adapter); checkPack() says whether a pack hangs together.
import type { CargoKind, UpgradeKey } from '../meta.ts';

/** Kinds of service a company books cargo on (walking between platforms is always allowed). */
export type PackMode = 'subway' | 'light' | 'commuter' | 'bus' | 'ferry';
/** Things a charter can open besides cargo kinds and services. */
/**
 * Things a charter can open besides cargo kinds and services. `branches` also moves the company out of its rented
 * room into a building of its own; `headquarters` offers the move downtown (engine/building.ts).
 */
export type Feature = 'branches' | 'mail' | 'mailroutes' | 'rules' | 'rescue' | 'offices' | 'headquarters' | 'clock';

export interface Progress {
	deliveries: number;
	onTime: number;
	repTotal: number;
	lines: number;
	mailRuns: number;
	rescues: number;
	/** Line medals won on this city's lines. */
	medals: number;
}

export type TierId = string;

export interface Tier {
	id: TierId;
	name: string;
	/** The rule this charter teaches, in a sentence or two: shown when it arrives. */
	rule: string;
	/** What it brings, in a few words, for the list of charters (the rule is a tap away). */
	blurb?: string;
	/** What the company must have done for this charter; each charter needs the one before it too. */
	need: Partial<Progress>;
	/**
	 * Good days needed: service days with at least one on-time delivery in this city, not necessarily in a row.
	 * Days away cost nothing. Counted from engine 12; charters already held are kept.
	 */
	days?: number;
	/** Entries in the Commission's logbook this charter needs, by id (LOGBOOK in engine/tuning.ts). */
	logbook?: string[];
	kinds: CargoKind[];
	upgrades: UpgradeKey[];
	/** Services this charter adds: booked, drawn on the Office map and charterable. */
	modes?: PackMode[];
	features?: Feature[];
}

export interface Client {
	id: string;
	name: string;
	trade: string;
	kinds: CargoKind[];
}

export interface ObjectiveTemplate {
	id: string;
	text: string;
	reward: number;
	/** Offered once the company holds this charter; a city without that charter never offers it. */
	after?: TierId;
}

export interface CityPack {
	id: string;
	name: string;
	/** IANA time zone: the city's service day, rush hours and night pause run on its clock. Its name keeps the city's holidays too, so each city's is its own. */
	timezone: string;
	/** Where the map is centred, and the projection's reference latitude. */
	center: { lat: number; lon: number };
	/**
	 * Where a station's departures and a train's predictions come from. 'mbta': the MBTA's API, through the
	 * Dispatcher's keyed pass-through. 'server': the Dispatcher's own /departures. Either way the network is
	 * the file CI builds (static/data/cities/<city>/network.json) and live trains come from the Dispatcher.
	 */
	feeds: { kind: 'mbta' } | { kind: 'server'; network: string };
	/** Where the old survey sheets under the map are served, if the city has them (see scripts/etl/oldmap.py). */
	oldMap?: string;
	/** What riders call the city's Commuter Rail, for headings and filters. */
	commuterName?: string;
	/** What the city's buses in the game are called together, where it has any. */
	busName?: string;
	/** One line on what running a company here is like, for choosing where to start. */
	pitch?: string;
	/** The transit agency, as riders call it ("MTA"): the Almanac quotes its published records. */
	agency?: string;
	/** Trains run all night (New York): no night pause, no last call. */
	allNight?: boolean;
	/** Stations some jobs start or end at: where the newspapers are printed, where the theatres are. */
	places?: { presses?: string[]; theatres?: string[]; hubs?: string[] };
	/** Services a new company may book on. */
	baseModes: PackMode[];
	/** Services a new company sees on its map and may charter. */
	baseLines: PackMode[];
	/** Upgrade levels never wait on a charter past this one (see levelTier). */
	levelCap: TierId;
	ladder: Tier[];
	clients: Client[];
	objectives: ObjectiveTemplate[];
}

/** Problems with a pack, in words; empty when it hangs together. */
export function checkPack(p: CityPack, all: { kinds: CargoKind[]; upgrades: UpgradeKey[]; logbook?: string[] }): string[] {
	const out: string[] = [];
	const ids = p.ladder.map((t) => t.id);
	if (!p.ladder.length) return ['the ladder is empty'];
	if (new Set(ids).size !== ids.length) out.push('two charters share an id');
	if (Object.keys(p.ladder[0].need).length) out.push(`the first charter, ${p.ladder[0].name}, must need nothing`);
	// Needs only grow up the ladder, so each charter is reachable after the one before.
	for (let i = 1; i < p.ladder.length; i++) {
		const need = p.ladder[i].need;
		if (!Object.keys(need).length) out.push(`${p.ladder[i].name} needs nothing`);
		for (const k of Object.keys(need) as (keyof Progress)[]) {
			const before = Math.max(0, ...p.ladder.slice(0, i).map((t) => t.need[k] ?? 0));
			if ((need[k] ?? 0) < before) out.push(`${p.ladder[i].name} needs fewer ${k} than a charter before it`);
		}
		if ((need.deliveries ?? 0) <= (p.ladder[i - 1].need.deliveries ?? 0)) out.push(`${p.ladder[i].name} should need more deliveries than ${p.ladder[i - 1].name}`);
		const days = Math.max(0, ...p.ladder.slice(0, i).map((t) => t.days ?? 0));
		if ((p.ladder[i].days ?? 0) < days) out.push(`${p.ladder[i].name} needs fewer good days than a charter before it`);
	}
	if (p.ladder[0].days || p.ladder[0].logbook?.length) out.push(`the first charter, ${p.ladder[0].name}, must need nothing`);
	// Each logbook entry is one the game knows, asked for by one charter at most.
	const entries = new Map<string, string>();
	for (const t of p.ladder)
		for (const e of t.logbook ?? []) {
			if (all.logbook && !all.logbook.includes(e)) out.push(`logbook entry ${e} doesn't exist`);
			if (entries.has(e)) out.push(`logbook entry ${e} is asked for by both ${entries.get(e)} and ${t.name}`);
			entries.set(e, t.name);
		}
	// Each cargo kind, upgrade, feature and service comes with exactly one charter.
	const once = (what: 'kinds' | 'upgrades' | 'features' | 'modes', label: string) => {
		const seen = new Map<string, string>();
		for (const t of p.ladder)
			for (const x of (t[what] ?? []) as string[]) {
				if (seen.has(x)) out.push(`${label} ${x} comes with both ${seen.get(x)} and ${t.name}`);
				seen.set(x, t.name);
			}
		return seen;
	};
	const kinds = once('kinds', 'cargo kind');
	once('features', 'feature');
	once('modes', 'service');
	for (const [u] of once('upgrades', 'upgrade')) if (!all.upgrades.includes(u as UpgradeKey)) out.push(`upgrade ${u} doesn't exist`);
	for (const k of kinds.keys()) if (!all.kinds.includes(k as CargoKind)) out.push(`cargo kind ${k} doesn't exist`);
	// A city may leave out a cargo kind or an upgrade; it can't offer one no charter brings.
	for (const t of p.ladder) for (const m of t.modes ?? []) if (p.baseLines.includes(m)) out.push(`${t.name} adds ${m}, which every company has`);
	if (!ids.includes(p.levelCap)) out.push(`the level cap ${p.levelCap} is not a charter here`);
	for (const o of p.objectives) if (o.after && !ids.includes(o.after)) out.push(`objective ${o.id} waits on ${o.after}, which this city lacks`);
	for (const c of p.clients) for (const k of c.kinds) if (!kinds.has(k)) out.push(`client ${c.name} sends ${k}, which no charter here carries`);
	for (const k of kinds.keys()) if (!p.clients.some((c) => c.kinds.includes(k as CargoKind))) out.push(`no client sends ${k}`);
	return out;
}
