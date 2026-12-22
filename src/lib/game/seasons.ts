// Seasonal events: days of the year when the city's freight changes. Each has dates worked out for any
// year (the third Monday in April, the fourth Thursday in November), can raise what some kinds of cargo pay,
// and can post extra jobs toward the places the day is about. They come from the calendar alone, so every
// company sees the same board, and the server can rebuild it (contracts.ts adds them to the daily board).
// Real closures on those days (the Marathon route, the parade) come through the MBTA's own alerts.
import type { CargoKind } from './meta.ts';

export interface Season {
	id: string;
	name: string;
	/** One sentence for the board while it runs. */
	blurb: string;
	/** Cities it happens in; every city when left out. */
	cities?: string[];
	/** First and last service day, inclusive, as YYYY-MM-DD. */
	span: (year: number) => [string, string];
	/** Pay multipliers for kinds of cargo on the board while it runs. */
	pay?: Partial<Record<CargoKind, number>>;
	/** Extra jobs a day while it runs, toward (or from) the places it's about. */
	jobs?: {
		kind: CargoKind;
		count: number;
		goods: string[];
		/** Station ids by city; jobs end here (or start, with `outbound`). Any city station when none fit. */
		places?: Record<string, string[]>;
		outbound?: boolean;
		bonus: number;
		km: [number, number];
	};
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
/** The n-th weekday (0 Sunday) of a month, 1-based month. */
function nth(y: number, m: number, weekday: number, n: number): number {
	const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
	return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}
const shift = (day: string, by: number) => new Date(Date.parse(day + 'T12:00:00Z') + by * 86_400_000).toISOString().slice(0, 10);
const thanksgiving = (y: number) => iso(y, 11, nth(y, 11, 4, 4));

export const SEASONS: Season[] = [
	{
		id: 'holiday',
		name: 'Holiday rush',
		blurb: 'Shops and households are sending parcels before Christmas: parcels and fragile goods pay a quarter more, with extra parcel work each day.',
		span: (y) => [iso(y, 12, 1), iso(y, 12, 24)],
		pay: { parcels: 1.25, fragile: 1.25, multidrop: 1.25 },
		jobs: { kind: 'parcels', count: 3, goods: ['wrapped parcels', 'crated toys', 'boxes of ornaments', 'hampers of preserves'], bonus: 1.5, km: [2, 9] }
	},
	{
		id: 'newyear',
		name: 'New Year’s Eve',
		blurb: 'The city sees the year out downtown tonight: supplies for the celebrations pay half again.',
		span: (y) => [iso(y, 12, 31), iso(y, 12, 31)],
		pay: { programmes: 1.3, vip: 1.2 },
		jobs: {
			kind: 'parcels',
			count: 3,
			goods: ['crates of noisemakers', 'paper lanterns', 'bundles of bunting', 'cases of confetti'],
			places: { boston: ['place-coecl', 'place-boyls', 'place-pktrm'], nyc: ['nyc:127', 'nyc:R16', 'nyc:725', 'nyc:902'] },
			bonus: 1.5,
			km: [2, 10]
		}
	},
	{
		id: 'thanksgiving',
		name: 'Thanksgiving week',
		blurb: 'Kitchens are filling up for Thursday: perishables pay a third more, with extra food deliveries.',
		span: (y) => [shift(thanksgiving(y), -3), thanksgiving(y)],
		pay: { perishables: 1.3, bulk: 1.15 },
		jobs: { kind: 'perishables', count: 2, goods: ['crates of turkeys', 'barrels of cranberries', 'baskets of pies', 'sacks of potatoes'], bonus: 1.5, km: [2, 9] }
	},
	{
		id: 'valentine',
		name: 'Valentine’s Day',
		blurb: 'Florists and confectioners are busy: perishables and express parcels pay a quarter more.',
		span: (y) => [iso(y, 2, 13), iso(y, 2, 14)],
		pay: { perishables: 1.25, vip: 1.25 },
		jobs: { kind: 'perishables', count: 2, goods: ['red roses', 'boxes of chocolates', 'cut carnations'], bonus: 1.5, km: [2, 8] }
	},
	{
		id: 'marathon',
		name: 'The Boston Marathon',
		blurb: 'Patriots’ Day: the race finishes on Boylston Street, and the finish area needs supplies.',
		cities: ['boston'],
		span: (y) => [iso(y, 4, nth(y, 4, 1, 3)), iso(y, 4, nth(y, 4, 1, 3))],
		jobs: {
			kind: 'bulk',
			count: 3,
			goods: ['barrels of water', 'bales of blankets', 'crates of oranges'],
			places: { boston: ['place-bbsta', 'place-armnl', 'place-hymnl', 'place-kencl'] },
			bonus: 1.5,
			km: [2, 10]
		}
	},
	{
		id: 'charles',
		name: 'Head of the Charles',
		blurb: 'Rowers and crowds line the river this weekend: work toward Harvard and Central pays well.',
		cities: ['boston'],
		// The second-to-last full weekend of October, near enough: the Saturday after the second Sunday.
		span: (y) => [iso(y, 10, nth(y, 10, 0, 2) + 6), iso(y, 10, nth(y, 10, 0, 2) + 7)],
		jobs: {
			kind: 'parcels',
			count: 2,
			goods: ['spare oars', 'picnic hampers', 'club pennants'],
			places: { boston: ['place-harsq', 'place-cntsq', 'place-knncl'] },
			bonus: 1.4,
			km: [2, 10]
		}
	},
	{
		id: 'fourth',
		name: 'Independence Day',
		blurb: 'The Fourth on the river: picnics and bunting for the crowds on the Esplanade.',
		cities: ['boston'],
		span: (y) => [iso(y, 7, 4), iso(y, 7, 4)],
		jobs: {
			kind: 'perishables',
			count: 2,
			goods: ['picnic hampers', 'blocks of ice', 'bundles of bunting'],
			places: { boston: ['place-chmnl', 'place-armnl', 'place-coecl'] },
			bonus: 1.4,
			km: [2, 9]
		}
	},
	{
		id: 'patrick-boston',
		name: 'St. Patrick’s Day parade',
		blurb: 'South Boston marches on the Sunday nearest the 17th: supplies for the route pay well.',
		cities: ['boston'],
		// The Sunday on or before March 17, as the parade usually falls.
		span: (y) => {
			const d = 17 - new Date(Date.UTC(y, 2, 17)).getUTCDay();
			return [iso(y, 3, d), iso(y, 3, d)];
		},
		jobs: {
			kind: 'parcels',
			count: 2,
			goods: ['bundles of green bunting', 'crates of soda bread'],
			places: { boston: ['place-brdwy', 'place-andrw'] },
			bonus: 1.4,
			km: [2, 9]
		}
	},
	{
		id: 'parade',
		name: 'Thanksgiving Day Parade',
		blurb: 'The parade comes down Central Park West and Sixth Avenue this morning: the route needs supplies.',
		cities: ['nyc'],
		span: (y) => [thanksgiving(y), thanksgiving(y)],
		jobs: {
			kind: 'parcels',
			count: 3,
			goods: ['balloon tethers', 'bundles of bunting', 'urns of hot cocoa'],
			places: { nyc: ['nyc:A22', 'nyc:A24', 'nyc:125', 'nyc:D17', 'nyc:R17'] },
			bonus: 1.5,
			km: [2, 10]
		}
	},
	{
		id: 'nyc-marathon',
		name: 'The New York City Marathon',
		blurb: 'Five boroughs of runners today, finishing in Central Park: the finish needs supplies.',
		cities: ['nyc'],
		span: (y) => [iso(y, 11, nth(y, 11, 0, 1)), iso(y, 11, nth(y, 11, 0, 1))],
		jobs: {
			kind: 'bulk',
			count: 3,
			goods: ['barrels of water', 'bales of blankets', 'crates of oranges'],
			places: { nyc: ['nyc:A24', 'nyc:125', 'nyc:A22', 'nyc:123'] },
			bonus: 1.5,
			km: [2, 12]
		}
	},
	{
		id: 'usopen',
		name: 'The US Open',
		blurb: 'Tennis in Flushing Meadows for two weeks: work toward Mets-Willets Point pays well.',
		cities: ['nyc'],
		// The two weeks ending on the first Sunday after Labor Day (the first Monday of September).
		span: (y) => {
			const end = iso(y, 9, nth(y, 9, 1, 1) + 6);
			return [shift(end, -14), end];
		},
		jobs: {
			kind: 'parcels',
			count: 2,
			goods: ['crates of tennis balls', 'towels for the courts', 'hampers of strawberries'],
			places: { nyc: ['nyc:702'] },
			bonus: 1.4,
			km: [3, 14]
		}
	},
	{
		id: 'patrick-nyc',
		name: 'St. Patrick’s Day parade',
		blurb: 'The parade marches up Fifth Avenue today: supplies for the route pay well.',
		cities: ['nyc'],
		span: (y) => [iso(y, 3, 17), iso(y, 3, 17)],
		jobs: {
			kind: 'parcels',
			count: 2,
			goods: ['bundles of green bunting', 'crates of soda bread'],
			places: { nyc: ['nyc:F12', 'nyc:D15', 'nyc:724'] },
			bonus: 1.4,
			km: [2, 10]
		}
	}
];

/** The events running on a service day in a city. */
export function seasonsOn(city: string, day: string): Season[] {
	const y = Number(day.slice(0, 4));
	return SEASONS.filter((s) => {
		if (s.cities && !s.cities.includes(city)) return false;
		const [a, b] = s.span(y);
		return day >= a && day <= b;
	});
}

/** The next event coming up in a city, within `days`, for a note on the board. */
export function nextSeason(city: string, day: string, days = 21): { season: Season; from: string } | null {
	const end = shift(day, days);
	let best: { season: Season; from: string } | null = null;
	for (const y of [Number(day.slice(0, 4)), Number(day.slice(0, 4)) + 1])
		for (const s of SEASONS) {
			if (s.cities && !s.cities.includes(city)) continue;
			const [a] = s.span(y);
			if (a > day && a <= end && (!best || a < best.from)) best = { season: s, from: a };
		}
	return best;
}
