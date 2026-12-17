// Progression, clients, objectives, ranks and the day's conditions. Pure data and functions.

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

// ---------- tiers ----------

export interface Progress {
	deliveries: number;
	onTime: number;
	repTotal: number;
	lines: number;
	mailRuns: number;
	rescues: number;
}

export interface Tier {
	id: TierId;
	name: string;
	rule: string;
	need: Partial<Progress>;
	kinds: CargoKind[];
	upgrades: UpgradeKey[];
}

export type TierId = 'cartage' | 'heavy' | 'street' | 'perishables' | 'mainline' | 'harbor' | 'mail' | 'rules' | 'rescue';

/** Each tier adds a rule to learn, not just bigger numbers. */
export const TIERS: Tier[] = [
	{
		id: 'cartage',
		name: 'City cartage',
		rule: 'Parcels on the subway, plus morning newspapers and evening theatre programmes that only run at those hours.',
		need: {},
		kinds: ['parcels', 'newspapers', 'programmes'],
		upgrades: ['porters', 'depot', 'telegraph', 'insurance']
	},
	{
		id: 'heavy',
		name: 'Heavy freight',
		rule: 'Heavy goods need a working elevator wherever they are loaded or change trains. Fragile glass cracks a little at every change. Bulk needs several trains.',
		need: { deliveries: 8 },
		kinds: ['heavy', 'fragile', 'bulk'],
		upgrades: ['hoist', 'wagons']
	},
	{
		id: 'street',
		name: 'Street routes',
		rule: 'The Silver Line and the frequent buses join your network, stopping at stations and the big bus terminals. Cheap, but a bus holds a few crates and traffic and snow hit it hardest. Cargo can ride the shuttle buses past a closed stretch of track.',
		need: { deliveries: 20, onTime: 12 },
		kinds: ['street'],
		upgrades: []
	},
	{
		id: 'perishables',
		name: 'Perishables',
		rule: 'Fish and flowers lose value fast once late. VIP express pays double for a tight window. Some parcels drop off at a stop on the way.',
		need: { deliveries: 40, onTime: 28 },
		kinds: ['perishables', 'vip', 'multidrop'],
		upgrades: ['cold']
	},
	{
		id: 'mainline',
		name: 'Mainline',
		rule: 'Long hauls by Commuter Rail: fast once moving, but trains are hours apart and the tariff is high.',
		need: { deliveries: 70, repTotal: 40 },
		kinds: ['mainline'],
		upgrades: ['charters']
	},
	{
		id: 'harbor',
		name: 'Harbor',
		rule: 'Ferries to Hingham, Hull, Charlestown and across the harbor. Slow and cheap, and a boat holds over twice what a train does. Boats keep a timetable, some sail only in summer, and wind cancels sailings.',
		need: { deliveries: 105, lines: 6 },
		kinds: ['harbor'],
		upgrades: []
	},
	{
		id: 'mail',
		name: 'Mail routes',
		rule: 'Sign standing mail routes that run every few hours, day after day, and pay while you are away.',
		need: { deliveries: 150, lines: 8 },
		kinds: ['mail'],
		upgrades: []
	},
	{
		id: 'rules',
		name: 'Dispatcher rules',
		rule: 'Write rules your dispatcher applies on its own: reroute around suspensions, avoid broken elevators, skip packed trains.',
		need: { deliveries: 200, mailRuns: 12 },
		kinds: [],
		upgrades: []
	},
	{
		id: 'rescue',
		name: 'Rescue division',
		rule: 'First call on rescue jobs when a line breaks down. They pay 2.2 times the usual rate.',
		need: { deliveries: 260, rescues: 3 },
		kinds: [],
		upgrades: []
	}
];

/** Tier numbers by name, so rules read `s.tier >= T.mail` rather than a bare index. */
export const T = Object.fromEntries(TIERS.map((t, i) => [t.id, i])) as Record<TierId, number>;

/** The tiers before Street routes and Harbor were added, mapped to where they sit now (saves before engine 5). */
export const OLD_TIER_TO_NEW = [T.cartage, T.heavy, T.perishables, T.mainline, T.mail, T.rules, T.rescue];

/** Modes a company may book on at this tier: rail from the start, buses and boats with their charters. */
export function modesFor(tier: number): ('subway' | 'light' | 'commuter' | 'bus' | 'ferry')[] {
	return ['subway', 'light', 'commuter', ...(tier >= T.street ? (['bus'] as const) : []), ...(tier >= T.harbor ? (['ferry'] as const) : [])];
}

export function tierReached(p: Progress): number {
	let t = 0;
	for (let i = 1; i < TIERS.length; i++) {
		const need = TIERS[i].need;
		const ok = (Object.keys(need) as (keyof Progress)[]).every((k) => p[k] >= (need[k] ?? 0));
		if (ok) t = i;
		else break;
	}
	return t;
}

export function kindTier(kind: CargoKind): number {
	return Math.max(0, TIERS.findIndex((t) => t.kinds.includes(kind)));
}
export function upgradeTier(k: UpgradeKey): number {
	return Math.max(0, TIERS.findIndex((t) => t.upgrades.includes(k)));
}

/**
 * The charter needed to buy the next level of an upgrade: two levels come with the upgrade's own charter,
 * and each later pair with the charter two steps on, so the company's power grows with what it is allowed
 * to carry. Never past Dispatcher rules: no upgrade waits on the luck of a rescue.
 */
export function levelTier(k: UpgradeKey, current: number): number {
	return Math.min(T.rules, upgradeTier(k) + 2 * Math.floor(current / 2));
}

// ---------- clients ----------

export interface Client {
	id: string;
	name: string;
	trade: string;
	kinds: CargoKind[];
}

/** Recurring customers. Each remembers how you treated them. */
export const CLIENTS: Client[] = [
	{ id: 'transcript', name: 'The Evening Transcript', trade: 'newspaper', kinds: ['newspapers', 'parcels', 'street'] },
	{ id: 'tremont', name: 'Tremont Street Theatre', trade: 'theatre', kinds: ['programmes', 'vip'] },
	{ id: 'hollis', name: 'Hollis and Daughters', trade: 'fishmongers', kinds: ['perishables', 'harbor'] },
	{ id: 'copley', name: 'Copley Glassworks', trade: 'glassmakers', kinds: ['fragile'] },
	{ id: 'foundry', name: 'Atlantic Stove Foundry', trade: 'ironworks', kinds: ['heavy'] },
	{ id: 'faneuil', name: 'Faneuil Provisions', trade: 'grocers', kinds: ['bulk', 'perishables'] },
	{ id: 'beacon', name: 'Beacon Hill Milliners', trade: 'hatters', kinds: ['parcels', 'vip', 'multidrop'] },
	{ id: 'granite', name: 'Quincy Granite Company', trade: 'quarry', kinds: ['mainline', 'heavy', 'harbor'] },
	{ id: 'colony', name: 'Old Colony Cranberry Growers', trade: 'growers', kinds: ['mainline', 'perishables', 'harbor'] },
	{ id: 'dock', name: 'Long Wharf Chandlery', trade: 'ship suppliers', kinds: ['bulk', 'parcels', 'harbor'] },
	{ id: 'dudley', name: 'Dudley Street Dry Goods', trade: 'drapers', kinds: ['street', 'parcels'] },
	{ id: 'apothecary', name: 'Scollay Apothecary', trade: 'chemists', kinds: ['fragile', 'vip', 'multidrop'] },
	{ id: 'post', name: 'Boston Post Office', trade: 'mail', kinds: ['mail'] }
];
export const clientById = (id: string) => CLIENTS.find((c) => c.id === id);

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

export function bostonClock(now: number): { hour: number; minute: number; weekday: number } {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/New_York',
		hour: 'numeric',
		minute: 'numeric',
		weekday: 'short',
		hour12: false
	}).formatToParts(new Date(now));
	const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
	const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
	return { hour: Number(get('hour')) % 24, minute: Number(get('minute')), weekday: days.indexOf(get('weekday')) };
}

/** The real city sets the mood: rush hours crowd trains, snow slows everything, late nights pay extra. */
export function conditions(now: number, alerts: { short?: string; header?: string }[] = []): Condition[] {
	const { hour, minute, weekday } = bostonClock(now);
	const t = hour + minute / 60;
	const out: Condition[] = [];
	const weekdayRush = weekday >= 1 && weekday <= 5 && ((t >= 7 && t < 9.5) || (t >= 16.5 && t < 18.5));
	if (weekdayRush)
		out.push({ id: 'rush', label: 'Rush hour: trains are packed, so less fits aboard, but city deliveries pay 15% more.', payMul: 1.15, windowMul: 1, capacityMul: 0.75 });
	if (alerts.some((a) => /snow|winter storm|blizzard/i.test(`${a.short ?? ''} ${a.header ?? ''}`)))
		out.push({ id: 'snow', label: 'Snow on the line: windows are a quarter longer and pay is 20% higher.', payMul: 1.2, windowMul: 1.25, capacityMul: 1 });
	if (t >= 22 || t < 1)
		out.push({ id: 'late', label: 'Late service: trains are fewer and night work pays 10% more.', payMul: 1.1, windowMul: 1.1, capacityMul: 1 });
	return out;
}

export function combine(cs: Condition[]) {
	return cs.reduce((m, c) => ({ payMul: m.payMul * c.payMul, windowMul: m.windowMul * c.windowMul, capacityMul: m.capacityMul * c.capacityMul }), {
		payMul: 1,
		windowMul: 1,
		capacityMul: 1
	});
}

// ---------- objectives and ranks ----------

export interface ObjectiveTemplate {
	id: string;
	text: string;
	reward: number;
	minTier: number;
}
export const OBJECTIVES: ObjectiveTemplate[] = [
	{ id: 'ontime2', text: 'Deliver two contracts on time', reward: 40, minTier: 0 },
	{ id: 'nochange', text: 'Deliver something without changing trains', reward: 30, minTier: 0 },
	{ id: 'lines3', text: 'Use three different lines today', reward: 45, minTier: 0 },
	{ id: 'profit150', text: 'Clear $150 profit today', reward: 50, minTier: 0 },
	{ id: 'newstation', text: 'Deliver to a station you have never served', reward: 35, minTier: 0 },
	{ id: 'heavy', text: 'Deliver a load of heavy freight', reward: 50, minTier: T.heavy },
	{ id: 'fresh', text: 'Deliver perishables on time', reward: 55, minTier: T.perishables },
	{ id: 'commuter', text: 'Send something by Commuter Rail', reward: 70, minTier: T.mainline },
	{ id: 'rescue', text: 'Complete a rescue job', reward: 80, minTier: 0 },
	{ id: 'event', text: 'Seize a live job', reward: 60, minTier: T.heavy },
	{ id: 'branch', text: 'Deliver a job posted by one of your branches', reward: 70, minTier: T.mainline },
	{ id: 'bus', text: 'Deliver something that rode a bus', reward: 35, minTier: T.street },
	{ id: 'boat', text: 'Deliver something that crossed the harbor by boat', reward: 65, minTier: T.harbor }
];

export const RANKS: { name: string; min: number }[] = [
	{ name: 'Clerk', min: 0 },
	{ name: 'Agent', min: 150 },
	{ name: 'Superintendent', min: 500 },
	{ name: 'Director', min: 1200 },
	{ name: 'President', min: 2500 }
];
export function rankFor(profit: number) {
	let r = RANKS[0];
	for (const x of RANKS) if (profit >= x.min) r = x;
	const next = RANKS[RANKS.indexOf(r) + 1];
	return { name: r.name, next: next?.name ?? null, toNext: next ? next.min - profit : 0 };
}

/** Monday of the service day's week, as YYYY-MM-DD: the weekly ledger's key. */
export function weekOf(day: string): string {
	const d = new Date(day + 'T12:00:00Z');
	const dow = (d.getUTCDay() + 6) % 7;
	d.setUTCDate(d.getUTCDate() - dow);
	return d.toISOString().slice(0, 10);
}
