// Boston: the MBTA's subway, Silver Line and frequent buses, Commuter Rail and ferries.
// The first city pack; see pack.ts for what a pack holds.
import type { CityPack } from './pack.ts';

export const BOSTON: CityPack = {
	id: 'boston',
	name: 'Boston',
	pitch: 'Subway, streetcars, buses and harbor boats in a compact city, with the Commuter Rail out to the suburbs. The trains rest overnight.',
	timezone: 'America/New_York',
	center: { lat: 42.36, lon: -71.06 },
	feeds: { kind: 'mbta' },
	oldMap: 'data/oldmap',
	busName: 'Silver Line and frequent buses',
	// Commuter Rail can carry city jobs from the start; its own long-haul work and its lines on the map
	// come with the Mainline charter.
	baseModes: ['subway', 'light', 'commuter'],
	baseLines: ['subway', 'light'],
	levelCap: 'rules',
	places: {
		presses: ['place-dwnxg', 'place-state', 'place-sstat', 'place-north', 'place-gover'],
		theatres: ['place-boyls', 'place-chncl', 'place-tumnl', 'place-pktrm', 'place-dwnxg', 'place-symcl'],
		hubs: ['place-sstat', 'place-north', 'place-bbsta', 'place-portr', 'place-rugg', 'place-forhl', 'place-mlmnl', 'place-qnctr', 'place-jfk']
	},
	/** Each tier adds a rule to learn, not just bigger numbers. */
	ladder: [
	{
		id: 'cartage',
		name: 'City cartage',
		blurb: 'Parcels, newspapers and theatre programmes by subway',
		rule: 'Parcels on the subway, plus morning newspapers and evening theatre programmes that only run at those hours.',
		need: {},
		kinds: ['parcels', 'newspapers', 'programmes'],
		upgrades: ['porters', 'depot', 'telegraph', 'insurance']
	},
	{
		id: 'heavy',
		name: 'Heavy freight',
		blurb: 'Heavy goods, glass and bulk',
		rule: 'Heavy goods need a working elevator wherever they are loaded or change trains. Fragile glass cracks a little at every change. Bulk needs several trains.',
		need: { deliveries: 8 },
		kinds: ['heavy', 'fragile', 'bulk'],
		upgrades: ['hoist', 'wagons']
	},
	{
		id: 'street',
		name: 'Street routes',
		blurb: 'The Silver Line, the frequent buses and a first mail route',
		rule: 'The Silver Line and the frequent buses join your network, stopping at stations and the big bus terminals. Cheap, but a bus holds a few crates and traffic and snow hit it hardest. Cargo can ride the shuttle buses past a closed stretch of track. And the Post Office offers one standing mail route, which runs every few hours and pays while you are away.',
		need: { deliveries: 20, onTime: 12 },
		days: 2,
		kinds: ['street', 'mail'],
		upgrades: [],
		modes: ['bus'],
		features: ['mail']
	},
	{
		id: 'perishables',
		name: 'Perishables',
		blurb: 'Fish, flowers, VIP express, two-stop parcels and a building of your own',
		rule: 'Fish and flowers lose value fast once late. VIP express pays double for a tight window. Some parcels drop off at a stop on the way. Branch offices open, and the company moves into a building of its own.',
		need: { deliveries: 45, onTime: 32 },
		days: 4,
		kinds: ['perishables', 'vip', 'multidrop'],
		upgrades: ['cold'],
		features: ['branches']
	},
	{
		id: 'mainline',
		name: 'Mainline',
		blurb: 'Long hauls by Commuter Rail, headquarters downtown, and jobs against the clock',
		rule: 'Long hauls by Commuter Rail: fast once moving, but trains are hours apart and the tariff is high. The company may move its headquarters downtown. And jobs against the clock come in: half as much again on time, a quarter of that if late.',
		need: { deliveries: 90, repTotal: 50 },
		days: 7,
		logbook: ['rush'],
		kinds: ['mainline'],
		upgrades: ['charters'],
		modes: ['commuter'],
		features: ['headquarters', 'clock']
	},
	{
		id: 'harbor',
		name: 'Harbor',
		blurb: 'Ferries across the harbor and down the coast',
		rule: 'Ferries to Hingham, Hull, Charlestown and across the harbor. Slow and cheap, and a boat holds over twice what a train does. Boats keep a timetable, some sail only in summer, and wind cancels sailings.',
		need: { deliveries: 140, lines: 8 },
		days: 10,
		logbook: ['weekend'],
		kinds: ['harbor'],
		upgrades: [],
		modes: ['ferry']
	},
	{
		id: 'mail',
		name: 'Mail routes',
		blurb: 'Up to four mail routes',
		rule: 'Run a second standing mail route at once, and one more for every two levels of the depot, up to four.',
		need: { deliveries: 260, lines: 10, onTime: 200 },
		days: 14,
		logbook: ['late', 'trouble'],
		kinds: [],
		upgrades: [],
		features: ['mailroutes']
	},
	{
		id: 'rules',
		name: 'Dispatcher rules',
		blurb: 'Standing orders, and offices in other cities',
		rule: 'Write rules your dispatcher applies on its own: reroute around suspensions, avoid broken elevators, skip packed trains. And the company may open an office in another city: New York, say.',
		need: { deliveries: 380, mailRuns: 60, medals: 1 },
		days: 18,
		logbook: ['lines', 'railroads'],
		kinds: [],
		upgrades: [],
		features: ['rules', 'offices']
	},
	{
		id: 'rescue',
		name: 'Rescue division',
		blurb: 'First call on rescue jobs, at 2.2 times the rate',
		rule: 'First call on rescue jobs when a line breaks down. They pay 2.2 times the usual rate.',
		need: { deliveries: 500, rescues: 3, medals: 3 },
		days: 24,
		logbook: ['trouble-again'],
		kinds: [],
		upgrades: [],
		features: ['rescue']
	}
],
	/** Recurring customers. Each remembers how you treated them. */
	clients: [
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
],
	objectives: [
	{ id: 'ontime2', text: 'Deliver two contracts on time', reward: 40 },
	{ id: 'nochange', text: 'Deliver something without changing trains', reward: 30 },
	{ id: 'lines3', text: 'Use three different lines today', reward: 45 },
	{ id: 'profit150', text: 'Clear $150 profit today', reward: 50 },
	{ id: 'newstation', text: 'Deliver to a station you have never served', reward: 35 },
	{ id: 'heavy', text: 'Deliver a load of heavy freight', reward: 50, after: 'heavy' },
	{ id: 'fresh', text: 'Deliver perishables on time', reward: 55, after: 'perishables' },
	{ id: 'commuter', text: 'Send something by Commuter Rail', reward: 70, after: 'mainline' },
	{ id: 'rescue', text: 'Complete a rescue job', reward: 80 },
	{ id: 'event', text: 'Seize a live job', reward: 60, after: 'heavy' },
	{ id: 'branch', text: 'Deliver a job posted by one of your branches', reward: 70, after: 'mainline' },
	{ id: 'bus', text: 'Deliver something that rode a bus', reward: 35, after: 'street' },
	{ id: 'boat', text: 'Deliver something that crossed the harbor by boat', reward: 65, after: 'harbor' }
]
};
