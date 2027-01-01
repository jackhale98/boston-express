// The company's building: every room the Office's home screen draws, what opens it, what it says on its face
// and what flag it raises. The building, its plain list view and each room's sheet are all made from this one
// registry, so a new mechanic is a new room here, never more scroll. Nothing here changes the rules: a room
// only reads the company and the city pack (a charter, a feature or an upgrade opens it).
import type { CityPack, Feature } from '../city/pack.ts';
import { cityPack, featureTier, upgradeTier, unlocked, tierIn, type UpgradeKey } from '../meta.ts';
import { UPGRADES, mailSlots, MAIL_SIGNING_FEE, slots, upgradeCost } from '../engine/tuning.ts';
import { shopFor, levelsIn, lineIn } from '../engine/levels.ts';
import { levelTier } from '../meta.ts';
import { branchesIn } from '../engine/pay.ts';
import { clockWords } from '../engine/clock.ts';
import { branchCost } from '../company.ts';
import type { GameState, Shipment } from '../engine/types.ts';

export type RoomId =
	| 'counter'
	| 'dock'
	| 'counting'
	| 'porters'
	| 'depot'
	| 'telegraph'
	| 'wagons'
	| 'hoist'
	| 'cold'
	| 'line'
	| 'maproom'
	| 'trophy'
	| 'dispatcher'
	| 'mail'
	| 'parlour';

/** What finishes a room: nothing (open from the first day), an upgrade's charter, or a charter's feature. */
export type Gate = { always: true } | { upgrade: UpgradeKey } | { feature: Feature };

/** A short flag on a room's face: something to do or to look at. */
export interface Flag {
	text: string;
	tone: 'good' | 'warn' | 'bad';
}

/**
 * What the screen already knows this minute, handed to the rooms so none of them works anything out again (no
 * route planning, no gauge): counts and lists the store and the Office keep anyway.
 */
export interface RoomLive {
	now: number;
	/** Jobs on offer here that the company may take (its charters allow the kind). */
	jobs: number;
	/** When the last rush job on offer closes, if one is open. */
	rush: number | null;
	rescues: number;
	/** Today's objectives met, of those set. */
	objectives: [number, number];
	/** The company's work under way in this city. */
	active: Shipment[];
	/** Depot places in use, of those it has. */
	depot: [number, number];
	/** Profit since Monday. */
	week: number;
	/** Jobs on offer for regular clients (trust 3 and up). */
	waiting: number;
	/** Mail routes on offer this week, not yet signed. */
	mailOffers: number;
	routeName: (id: string) => string;
}

export interface Room {
	id: RoomId;
	name: string;
	/** On the room's face, where the full name is long. */
	short?: string;
	/** Each city's own (its own levels, its own work), or the whole company's (one at headquarters). */
	scope: 'city' | 'company';
	/** The earliest stage of the building with space for it: a rented room, a small building, headquarters. */
	stage: 1 | 2 | 3;
	opens: Gate;
	/** The upgrade it holds, if any: bought from its sheet. */
	upgrade?: UpgradeKey;
	/** A screen of its own instead of a sheet. */
	screen?: string;
	/** The live state on its face, a line or three. */
	summary: (s: GameState, city: CityPack, live: RoomLive) => string[];
	/** A flag, or none. */
	attention: (s: GameState, city: CityPack, live: RoomLive) => Flag | null;
}

const level = (s: GameState, city: CityPack, k: UpgradeKey) => {
	const shop = shopFor(s, city, k);
	return `Level ${shop.lvl} of ${UPGRADES[k].max}`;
};

/** The next level of an upgrade can be bought here, now, with the cash in hand. */
export function buyable(s: GameState, city: CityPack, k: UpgradeKey): boolean {
	const shop = shopFor(s, city, k);
	if (shop.tier < 0 || shop.lvl >= UPGRADES[k].max) return false;
	if (upgradeTier(shop.city, k) > shop.tier || levelTier(shop.city, k, shop.lvl) > shop.tier) return false;
	return s.cash >= shop.cost;
}
const buyFlag = (s: GameState, city: CityPack, k: UpgradeKey): Flag | null => (buyable(s, city, k) ? { text: 'Buy', tone: 'good' } : null);
const lots = (live: RoomLive) => live.active.flatMap((sh) => sh.lots);
const held = (live: RoomLive) => live.active.filter((sh) => !!sh.stranded).length;

function upgradeRoom(id: RoomId, k: UpgradeKey, name: string, stage: 1 | 2 | 3, extra?: (s: GameState, city: CityPack, live: RoomLive) => string | null, short?: string): Room {
	return {
		id,
		name,
		short,
		scope: k === 'telegraph' || k === 'insurance' ? 'company' : 'city',
		stage,
		opens: { upgrade: k },
		upgrade: k,
		summary: (s, city, live) => [level(s, city, k), ...[extra?.(s, city, live)].filter((x): x is string => !!x)],
		attention: (s, city) => buyFlag(s, city, k)
	};
}

export const ROOMS: Room[] = [
	{
		id: 'counter',
		name: 'Front counter',
		scope: 'city',
		stage: 1,
		opens: { always: true },
		screen: '#/jobs',
		summary: (s, city, live) => {
			if (tierIn(s, city) < 0) return ['No office here'];
			const out = [`${live.jobs} ${live.jobs === 1 ? 'job' : 'jobs'}`];
			if (live.rush) out.push(`Rush until ${clockWords(live.rush, city.timezone)}`);
			if (live.objectives[1]) out.push(`Objectives ${live.objectives[0]} of ${live.objectives[1]}`);
			return out;
		},
		attention: (s, city, live) =>
			tierIn(s, city) < 0 ? null : live.rescues ? { text: 'Rescue', tone: 'bad' } : live.rush ? { text: 'Rush', tone: 'warn' } : null
	},
	{
		id: 'dock',
		name: 'Loading dock',
		scope: 'city',
		stage: 1,
		opens: { always: true },
		screen: '#/on-the-way',
		summary: (_s, _city, live) => {
			const n = live.active.length;
			const h = held(live);
			return [n ? `${n} on the way` : 'Nothing on the way', ...(h ? [`${h} held`] : [])];
		},
		attention: (_s, _city, live) => {
			const h = held(live);
			return h ? { text: `${h} held`, tone: 'bad' } : null;
		}
	},
	{
		id: 'counting',
		name: 'Counting house',
		scope: 'company',
		stage: 1,
		opens: { always: true },
		summary: (s, city, live) => {
			const t = tierIn(s, city);
			return [t < 0 ? 'No charter' : city.ladder[t].name, `$${live.week.toLocaleString('en-US')} this week`];
		},
		attention: () => null
	},
	upgradeRoom('porters', 'porters', 'Porters’ room', 1, (_s, _c, live) => {
		const n = lots(live).filter((l) => l.state === 'handling').length;
		return n ? `${n} loading` : null;
	}, 'Porters'),
	{
		...upgradeRoom('depot', 'depot', 'Depot', 1),
		summary: (s, city, live) => [level(s, city, 'depot'), `${live.depot[0]} of ${live.depot[1]} in use`],
		attention: (s, city, live) => buyFlag(s, city, 'depot') ?? (live.depot[1] && live.depot[0] >= live.depot[1] ? { text: 'Full', tone: 'warn' } : null)
	},
	upgradeRoom('telegraph', 'telegraph', 'Telegraph room', 1, undefined, 'Telegraph'),
	upgradeRoom('wagons', 'wagons', 'Wagon yard', 2),
	upgradeRoom('hoist', 'hoist', 'Hoist shaft', 2, undefined, 'Hoist'),
	upgradeRoom('cold', 'cold', 'Cold room', 2),
	{
		...upgradeRoom('line', 'charters', 'Leased line', 3),
		summary: (s, city, live) => {
			const id = lineIn(s, city);
			return [level(s, city, 'charters'), ...(levelsIn(s, city).charters ? [id ? live.routeName(id) : 'No line chosen'] : [])];
		},
		attention: (s, city) => (levelsIn(s, city).charters && !lineIn(s, city) ? { text: 'Choose', tone: 'warn' } : buyFlag(s, city, 'charters'))
	},
	{
		id: 'maproom',
		name: 'Map room',
		scope: 'city',
		stage: 2,
		opens: { feature: 'branches' },
		summary: (s, city) => {
			const n = branchesIn(s, city.id).length;
			const offices = Object.keys(s.offices).length;
			return [`${n} ${n === 1 ? 'branch' : 'branches'}`, ...(offices ? [`${offices + 1} cities`] : [])];
		},
		attention: () => null
	},
	{
		id: 'trophy',
		name: 'Trophy case',
		scope: 'company',
		stage: 3,
		opens: { always: true },
		summary: (s) => [`${s.medals.length} ${s.medals.length === 1 ? 'medal' : 'medals'} · ${s.milestones.length} ${s.milestones.length === 1 ? 'record' : 'records'}`],
		attention: () => null
	},
	{
		id: 'dispatcher',
		name: 'Dispatcher’s office',
		short: 'Dispatcher',
		scope: 'company',
		stage: 3,
		opens: { feature: 'rules' },
		summary: (s) => {
			const on = [s.rules.reroute && 'Reroute', s.rules.liftOut && 'Lifts', s.rules.crowdLimit && `Skip ${s.rules.crowdLimit}%`].filter(Boolean);
			return [on.length ? `${on.join(' · ')} on` : 'No rules set'];
		},
		attention: () => null
	},
	{
		id: 'mail',
		name: 'Mail room',
		scope: 'company',
		stage: 1,
		opens: { feature: 'mail' },
		summary: (s, city) => {
			if (s.city !== city.id) return [`Runs in ${cityPack(s.city).name}`];
			const next = s.mail.length ? Math.min(...s.mail.map((m) => m.nextAt)) : null;
			const places = mailSlots(s);
			return [`${s.mail.length} of ${places} route${places === 1 ? '' : 's'}`, ...(next ? [`Next run ${clockWords(next, city.timezone)}`] : [])];
		},
		attention: (s, city, live) =>
			s.city === city.id && live.mailOffers && s.mail.length < mailSlots(s) && s.cash >= MAIL_SIGNING_FEE ? { text: 'Sign', tone: 'good' } : null
	},
	{
		id: 'parlour',
		name: 'Parlour',
		scope: 'city',
		stage: 2,
		opens: { always: true },
		summary: (s, city) => {
			const n = city.clients.filter((c) => s.clients[c.id]).length;
			return [`${n} ${n === 1 ? 'client' : 'clients'}`];
		},
		// Work on today's board from clients who pay a premium (trust 3 and up).
		attention: (_s, _c, live) => (live.waiting ? { text: `${live.waiting} from regulars`, tone: 'good' } : null)
	}
];

export const ROOM: Record<RoomId, Room> = Object.fromEntries(ROOMS.map((r) => [r.id, r])) as Record<RoomId, Room>;
export const isRoomId = (x: unknown): x is RoomId => typeof x === 'string' && Object.hasOwn(ROOM, x);

/** The ladder a room's charter is on: the home city's for the whole company's rooms, the city's own otherwise. */
export function ladderOf(room: Room, s: Pick<GameState, 'city'>, city: CityPack): CityPack {
	if ('upgrade' in room.opens) return room.opens.upgrade === 'telegraph' || room.opens.upgrade === 'insurance' ? cityPack(s.city) : city;
	return room.scope === 'company' ? cityPack(s.city) : city;
}

/** Where on its ladder a room's charter sits (-1 for a room open from the first day). */
export function gateTier(room: Room, ladder: CityPack): number {
	const g = room.opens;
	if ('upgrade' in g) return upgradeTier(ladder, g.upgrade);
	if ('feature' in g) return featureTier(ladder, g.feature);
	return -1;
}

/** The room is finished: open from the start, or its charter is held on its ladder. */
export function finished(room: Room, s: GameState, city: CityPack): boolean {
	const g = room.opens;
	if ('always' in g) return true;
	const ladder = ladderOf(room, s, city);
	const held = tierIn(s, ladder);
	if (held < 0) return false;
	if ('feature' in g) return unlocked(ladder, held, g.feature);
	return gateTier(room, ladder) <= held;
}

/** What an unfinished room needs: its charter (and where), what it brings, and the first price. */
export function needs(room: Room, s: GameState, city: CityPack): { charter: string; city: string; office: boolean; brings: string; price: number | null } {
	const ladder = ladderOf(room, s, city);
	const at = gateTier(room, ladder);
	const tier = ladder.ladder[Math.max(0, at)];
	const office = tierIn(s, ladder) >= 0;
	let brings = tier?.blurb ?? '';
	let price: number | null = null;
	if (room.upgrade) {
		brings = UPGRADES[room.upgrade].blurb(1);
		const shop = shopFor(s, city, room.upgrade);
		price = upgradeCost(room.upgrade, 0, shop.away);
	} else if ('feature' in room.opens && room.opens.feature === 'branches') price = branchCost(branchesIn(s, city.id).length);
	else if ('feature' in room.opens && room.opens.feature === 'mail') price = MAIL_SIGNING_FEE;
	return { charter: tier?.name ?? '', city: ladder.name, office, brings, price };
}

/** Every room's face for the screen: finished or not, its lines and its flag (unfinished rooms say nothing). */
export function roomView(room: Room, s: GameState, city: CityPack, live: RoomLive) {
	const done = finished(room, s, city);
	return { room, finished: done, lines: done ? room.summary(s, city, live) : [], flag: done ? room.attention(s, city, live) : null };
}

/** Depot places a company has in a city (its level's, with the rank's extra). */
export const depotPlaces = (s: GameState, city: CityPack, extra = 0) => slots(levelsIn(s, city).depot) + extra;

/**
 * Today's features and where each lives now (audit/09's table): the checklist the tests hold the screens to.
 * `where` is the room (or screen) and `marks` a few words of code its component must still hold.
 */
export const FEATURES: { feature: string; where: RoomId | 'network' | 'passport' | 'settings'; marks: string[] }[] = [
	{ feature: 'Today’s jobs', where: 'counter', marks: ['planFor(', 'game.accept('] },
	{ feature: 'Rush jobs', where: 'counter', marks: ['c.open'] },
	{ feature: 'Jobs against the clock', where: 'counter', marks: ['c.clock'] },
	{ feature: 'Long contracts', where: 'counter', marks: ['sign-booking'] },
	{ feature: 'Carry it yourself', where: 'counter', marks: ['MessengerDesk'] },
	{ feature: 'Today’s objectives', where: 'counter', marks: ['objectiveMet'] },
	{ feature: 'Jobs needing a higher charter', where: 'counter', marks: ['locked'] },
	{ feature: 'Opening an office in this city', where: 'counter', marks: ['open-office'] },
	{ feature: 'Seasons', where: 'counter', marks: ['seasons'] },
	{ feature: 'Under way', where: 'dock', marks: ['ShipmentCard'] },
	{ feature: 'Recently delivered', where: 'dock', marks: ['Recently delivered', 'TripStory'] },
	{ feature: 'The telegraph', where: 'telegraph', marks: ['wirelog', 'askNotify'] },
	{ feature: 'Rank', where: 'counting', marks: ['careerRank'] },
	{ feature: 'This week', where: 'counting', marks: ['bestWeek'] },
	{ feature: 'Company history', where: 'counting', marks: ['history.done'] },
	{ feature: 'Charters', where: 'counting', marks: ['city.ladder'] },
	{ feature: 'The Commission’s logbook', where: 'counting', marks: ['logbookFor'] },
	{ feature: 'Insurance', where: 'counting', marks: ['insurance'] },
	{ feature: 'Porters', where: 'porters', marks: ['UpgradeRow'] },
	{ feature: 'Depot', where: 'depot', marks: ['UpgradeRow'] },
	{ feature: 'Telegraph office', where: 'telegraph', marks: ['UpgradeRow'] },
	{ feature: 'Wagons', where: 'wagons', marks: ['UpgradeRow'] },
	{ feature: 'Freight hoist', where: 'hoist', marks: ['UpgradeRow'] },
	{ feature: 'Cold storage', where: 'cold', marks: ['UpgradeRow'] },
	{ feature: 'Leased line', where: 'line', marks: ['UpgradeRow', "type: 'charter'"] },
	{ feature: 'Branch offices', where: 'maproom', marks: ['open-branch', 'close-branch'] },
	{ feature: 'Agencies', where: 'maproom', marks: ['branch-room'] },
	{ feature: 'Other cities', where: 'maproom', marks: ['open-office', 'goToCity'] },
	{ feature: 'Line medals', where: 'trophy', marks: ['medalRows'] },
	{ feature: 'Milestones', where: 'trophy', marks: ['history.next'] },
	{ feature: 'Dispatcher rules', where: 'dispatcher', marks: ["type: 'rules'"] },
	{ feature: 'Mail routes', where: 'mail', marks: ['sign-mail', 'drop-mail'] },
	{ feature: 'Clients', where: 'parlour', marks: ['client-list'] },
	{ feature: 'Board', where: 'network', marks: ['board'] },
	{ feature: 'Timetable', where: 'network', marks: ['timetable'] },
	{ feature: 'Almanac', where: 'network', marks: ['almanac'] },
	{ feature: 'Passport', where: 'passport', marks: ['passport'] },
	{ feature: 'Settings', where: 'settings', marks: ['settings'] }
];
