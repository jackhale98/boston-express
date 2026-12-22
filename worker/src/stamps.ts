// The ticket book and stamps a device sends up, checked before they join the company's save. A stamp is worth
// 10% more pay on jobs from or to its station, and the book rides in every save, so only real stations that
// take a stamp are kept, each entry in the shape the app makes, and nothing a device sends can grow the save
// without bound. Merging is otherwise as before (src/lib/book.ts): the union of both books, earliest first
// visit, most visits, the latest 20 trains. Dates only, never the time of day (book.ts dayOnly).
import { dayOnly, mergeBooks, type Book, type Stamp } from '../../src/lib/book';
import { isRail, type Network } from '../../src/lib/netbuild';

/** More than both cities' stampable stations together (about 1,000). */
export const MAX_STAMPS = 2000;
/** Trains kept per station, as the app keeps them. */
export const MAX_TRAINS_PER_STAMP = 20;
/** Trains kept across the whole book: past this, the oldest go first. */
export const MAX_BOOK_TRAINS = 5000;
const MAX_VISITS = 100_000;

/**
 * Whether a station id takes a stamp: true or false when its city's network is loaded, null when it isn't
 * (nothing can be said either way yet).
 */
export type Stampable = (id: string) => boolean | null;

const stampableByNet = new WeakMap<Network, Set<string>>();
/** The stations of a network that take a stamp: those on a railway or a ferry, as the app's check-in allows. */
export function stampableStations(net: Network): Set<string> {
	let set = stampableByNet.get(net);
	if (!set) {
		const lines = new Set(net.routes.filter((r) => isRail(r.mode) || r.mode === 'ferry').map((r) => r.id));
		set = new Set(Object.values(net.stations ?? {}).filter((s) => s.routes?.some((r) => lines.has(r))).map((s) => s.id));
		stampableByNet.set(net, set);
	}
	return set;
}

const isTime = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;
const isText = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;

/** One stamp in the app's shape, or null when it isn't one. */
function cleanStamp(id: string, raw: unknown): Stamp | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const s = raw as Partial<Stamp>;
	if (s.station !== undefined && s.station !== id) return null;
	if (!isTime(s.firstAt)) return null;
	const visits = typeof s.visits === 'number' && Number.isFinite(s.visits) ? Math.min(MAX_VISITS, Math.max(1, Math.floor(s.visits))) : 1;
	const trains = (Array.isArray(s.trains) ? s.trains.slice(0, 200) : [])
		.filter((t): t is Stamp['trains'][number] => !!t && typeof t === 'object' && isText(t.label, 40) && isText(t.routeId, 64) && isTime(t.at))
		.map((t) => ({ label: t.label, routeId: t.routeId, at: t.at }))
		.sort((a, b) => b.at - a.at)
		.slice(0, MAX_TRAINS_PER_STAMP)
		.map((t) => ({ ...t, at: dayOnly(t.at) }));
	return { station: id, firstAt: dayOnly(s.firstAt), visits, trains };
}

/**
 * A book in the app's shape. `strict` (what a device sent) keeps only stations known to take a stamp. The company's
 * own book was checked when each stamp arrived, so it keeps every well-formed entry: a station the MBTA renames or
 * drops from a network rebuild must never cost a player a stamp they earned.
 */
export function cleanBook(raw: unknown, stampable: Stampable, strict: boolean): Book {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
	const entries = Object.entries(raw as Record<string, unknown>);
	// No device has more stations than there are: a book this big is not one.
	if (entries.length > MAX_STAMPS) return {};
	const out: Book = {};
	for (const [id, s] of entries) {
		const ok = stampable(id);
		if (strict && ok !== true) continue;
		const clean = cleanStamp(id, s);
		if (clean) out[id] = clean;
	}
	return out;
}

/** Keep the whole book within MAX_STAMPS stations and MAX_BOOK_TRAINS trains: the earliest stamps, the latest trains. */
export function capBook(book: Book): Book {
	let ids = Object.keys(book);
	if (ids.length > MAX_STAMPS) ids = ids.sort((a, b) => book[a].firstAt - book[b].firstAt).slice(0, MAX_STAMPS);
	const total = ids.reduce((n, id) => n + book[id].trains.length, 0);
	const cutoff = total > MAX_BOOK_TRAINS ? ids.flatMap((id) => book[id].trains.map((t) => t.at)).sort((a, b) => b - a)[MAX_BOOK_TRAINS - 1] : -Infinity;
	const out: Book = {};
	let kept = 0;
	for (const id of ids) {
		const trains = book[id].trains.filter((t) => t.at >= cutoff && kept++ < MAX_BOOK_TRAINS);
		out[id] = { ...book[id], trains };
	}
	return out;
}

/**
 * The company's stamps and book with what a device sent folded in: the union of station ids (the company's,
 * the device's list, and every station in the merged book) and of the books, all checked and capped.
 */
export function mergeStamps(have: { stamps?: unknown; book?: unknown } | null, sent: { stamps?: unknown; book?: unknown }, stampable: Stampable): { stamps: string[]; book: Book } {
	const book = capBook(mergeBooks(cleanBook(have?.book, stampable, false), cleanBook(sent.book, stampable, true)));
	const ids = (x: unknown, strict: boolean) =>
		(Array.isArray(x) ? x.slice(0, MAX_STAMPS) : []).filter((id): id is string => typeof id === 'string' && id.length <= 64 && (!strict || stampable(id) === true));
	const stamps = [...new Set([...ids(have?.stamps, false), ...ids(sent.stamps, true), ...Object.keys(book)])].slice(0, MAX_STAMPS);
	return { book, stamps };
}
