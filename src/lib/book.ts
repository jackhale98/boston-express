// The ticket book travels with the company: merging two devices' books never loses a stamp.
export interface Stamp {
	station: string;
	firstAt: number;
	visits: number;
	trains: { label: string; routeId: string; at: number }[];
}

export type Book = Record<string, Stamp>;

const DAY = 86_400_000;
const NOONISH = 17 * 3_600_000;
const EASTERN = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric' });

/**
 * A moment as its date alone: 17:00 UTC (about noon in both cities) on that day there. The book says which day a
 * station was visited, never what time, so it can't tell anyone's comings and goings. Done once: a date stays as it is.
 */
export function dayOnly(t: number): number {
	if (t % DAY === NOONISH) return t;
	if (!Number.isFinite(t) || Math.abs(t) > 8e15) return t;
	const p: Record<string, number> = {};
	for (const x of EASTERN.formatToParts(t)) p[x.type] = Number(x.value);
	return Date.UTC(p.year, p.month - 1, p.day) + NOONISH;
}

const dated = (s: Stamp): Stamp => ({
	station: s.station,
	firstAt: dayOnly(s.firstAt),
	visits: s.visits ?? 1,
	trains: (s.trains ?? []).map((x) => ({ ...x, at: dayOnly(x.at) })).slice(0, 20)
});
/** A book with dates only, for one kept before the time of day was dropped. */
export const datesOnly = (b: Book | null | undefined): Book =>
	Object.fromEntries(Object.entries(b ?? {}).flatMap(([id, s]) => (s && typeof s === 'object' && typeof s.station === 'string' ? [[id, dated(s)]] : [])));

export function mergeBooks(a: Book | null | undefined, b: Book | null | undefined): Book {
	const out: Book = datesOnly(a);
	for (const [id, s] of Object.entries(datesOnly(b))) {
		const t = out[id];
		if (!t) {
			out[id] = s;
			continue;
		}
		// The same train on the same day is one entry, whichever device logged it.
		const seen = new Set<string>();
		const trains = [...t.trains, ...s.trains]
			.filter((x) => {
				const k = `${x.at}|${x.routeId}|${x.label}`;
				if (seen.has(k)) return false;
				seen.add(k);
				return true;
			})
			.sort((x, y) => y.at - x.at)
			.slice(0, 20);
		out[id] = { station: t.station, firstAt: Math.min(t.firstAt, s.firstAt || t.firstAt), visits: Math.max(t.visits, s.visits), trains };
	}
	return out;
}
