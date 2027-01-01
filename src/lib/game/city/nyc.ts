// New York: the subway, around the clock. The second city pack; see pack.ts for what a pack holds.
// The network comes from the MTA's static GTFS (scripts/cities/nyc-network.ts); station and line ids
// carry an "nyc:" prefix.
import type { CityPack } from './pack.ts';

export const NEW_YORK: CityPack = {
	id: 'nyc',
	name: 'New York',
	// Eastern time under its other name: a zone's name also keeps its city's holidays (schedule.ts), and Boston has the first.
	timezone: 'US/Eastern',
	center: { lat: 40.735, lon: -73.97 },
	feeds: { kind: 'server', network: 'data/cities/nyc/network.json' },
	oldMap: 'data/cities/nyc/oldmap',
	allNight: true,
	commuterName: 'LIRR and Metro-North',
	busName: 'Select Bus and frequent buses',
	agency: 'MTA',
	pitch: 'The subway never stops: work around the clock across five boroughs, then reach the suburbs on the LIRR and Metro-North and cross the harbor by ferry.',
	baseModes: ['subway'],
	baseLines: ['subway'],
	levelCap: 'rules',
	places: {
		// Newspaper Row by City Hall, the Times at Times Square, the Herald at Herald Square.
		presses: ['nyc:640', 'nyc:R24', 'nyc:137', 'nyc:A36', 'nyc:127', 'nyc:R16', 'nyc:D17', 'nyc:R17'],
		// The Broadway houses, from 42nd Street to 50th.
		theatres: ['nyc:127', 'nyc:R16', 'nyc:902', 'nyc:A27', 'nyc:R15', 'nyc:126', 'nyc:A25', 'nyc:D15', 'nyc:D16']
	},
	ladder: [
		{
			id: 'cartage',
			name: 'City cartage',
			blurb: 'Parcels, newspapers and theatre programmes by subway',
			rule: 'Parcels on the subway, plus morning papers from Newspaper Row and evening programmes for the Broadway houses, which only run at those hours. The trains never stop for the night, so neither do you.',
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
			blurb: 'Select Bus Service, the busiest buses and a first mail route',
			rule: 'Select Bus Service and the busiest crosstown and borough buses join your network, calling at stations and their own terminals. Cheap, and they cross where no train does, but a bus holds a few crates, and traffic and snow hit it hardest. And the General Post Office offers one standing mail route, which runs every few hours, day and night, and pays while you are away.',
			need: { deliveries: 18, onTime: 11 },
			days: 2,
			kinds: ['street', 'mail'],
			upgrades: [],
			modes: ['bus'],
			features: ['mail']
		},
		{
			id: 'perishables',
			name: 'Perishables',
			blurb: 'Fish, flowers, VIP express, two-stop parcels and branch offices',
			rule: 'Fish from Fulton Market and flowers lose value fast once late. VIP express pays double for a tight window. Some parcels drop off at a stop on the way. Branch offices open.',
			need: { deliveries: 35, onTime: 24 },
			days: 4,
			kinds: ['perishables', 'vip', 'multidrop'],
			upgrades: ['cold'],
			features: ['branches']
		},
		{
			id: 'trunk',
			name: 'Railroads',
			blurb: 'Long hauls on the LIRR and Metro-North, headquarters downtown, and jobs against the clock',
			rule: 'The Long Island Rail Road and Metro-North take your freight out to the suburbs: long hauls from Penn Station, Grand Central and Jamaica, fast once moving but with trains far apart. Lease space on one line and its tariff drops. The company may move its headquarters downtown. And jobs against the clock come in: half as much again on time, a quarter of that if late.',
			need: { deliveries: 60, repTotal: 40 },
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
			blurb: 'NYC Ferry and the Staten Island Ferry',
			rule: 'NYC Ferry boats up the East River, out to the Rockaways and across to Staten Island, and the Staten Island Ferry from Whitehall. Slow and cheap, and a boat holds over twice what a train does. Boats keep a timetable; landings no train reaches post harbor freight.',
			need: { deliveries: 100, lines: 10 },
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
			rule: 'Run a second standing route for the General Post Office at once, and one more for every two levels of the depot, up to four.',
			need: { deliveries: 220, lines: 14, onTime: 170 },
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
			rule: 'Write rules your dispatcher applies on its own: reroute around suspensions, avoid broken elevators, skip packed trains. And the company may open an office in another city: Boston, say.',
			need: { deliveries: 330, mailRuns: 60, medals: 1 },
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
			need: { deliveries: 460, rescues: 3, medals: 3 },
			days: 24,
			logbook: ['trouble-again'],
			kinds: [],
			upgrades: [],
			features: ['rescue']
		}
	],
	/** Recurring customers. Invented firms of the period, not real ones. */
	clients: [
		{ id: 'courier', name: 'The Morning Courier', trade: 'newspaper', kinds: ['newspapers', 'parcels', 'street'] },
		{ id: 'bijou', name: 'The Broadway Bijou', trade: 'theatre', kinds: ['programmes', 'vip'] },
		{ id: 'fulton', name: 'Fulton Market Fishmongers', trade: 'fishmongers', kinds: ['perishables'] },
		{ id: 'hudson', name: 'Hudson Glassworks', trade: 'glassmakers', kinds: ['fragile'] },
		{ id: 'redhook', name: 'Red Hook Iron Works', trade: 'ironworks', kinds: ['heavy'] },
		{ id: 'washington', name: 'Washington Market Provisions', trade: 'grocers', kinds: ['bulk', 'perishables'] },
		{ id: 'bleecker', name: 'Bleecker Street Milliners', trade: 'hatters', kinds: ['parcels', 'vip', 'multidrop'] },
		{ id: 'pearl', name: 'Pearl Street Apothecary', trade: 'chemists', kinds: ['fragile', 'vip', 'multidrop'] },
		{ id: 'concourse', name: 'Grand Concourse Dry Goods', trade: 'drapers', kinds: ['street', 'parcels'] },
		{ id: 'steinway', name: 'Astoria Piano Movers', trade: 'piano movers', kinds: ['heavy', 'street'] },
		{ id: 'gpo', name: 'General Post Office', trade: 'mail', kinds: ['mail'] },
		{ id: 'harlemvalley', name: 'Harlem Valley Dairymen', trade: 'dairy', kinds: ['mainline', 'perishables'] },
		{ id: 'southstreet', name: 'South Street Shipping Agents', trade: 'shipping agents', kinds: ['harbor', 'bulk'] }
	],
	objectives: [
		{ id: 'ontime2', text: 'Deliver two contracts on time', reward: 40 },
		{ id: 'nochange', text: 'Deliver something without changing trains', reward: 30 },
		{ id: 'lines3', text: 'Use three different lines today', reward: 45 },
		{ id: 'profit150', text: 'Clear $150 profit today', reward: 50 },
		{ id: 'newstation', text: 'Deliver to a station you have never served', reward: 35 },
		{ id: 'heavy', text: 'Deliver a load of heavy freight', reward: 50, after: 'heavy' },
		{ id: 'fresh', text: 'Deliver perishables on time', reward: 55, after: 'perishables' },
		{ id: 'commuter', text: 'Send something on the LIRR or Metro-North', reward: 70, after: 'trunk' },
		{ id: 'bus', text: 'Deliver something that rode a bus', reward: 35, after: 'street' },
		{ id: 'boat', text: 'Deliver something that crossed the water by boat', reward: 65, after: 'harbor' },
		{ id: 'rescue', text: 'Complete a rescue job', reward: 80 },
		{ id: 'event', text: 'Seize a live job', reward: 60, after: 'heavy' },
		{ id: 'branch', text: 'Deliver a job posted by one of your branches', reward: 70, after: 'perishables' }
	]
};
