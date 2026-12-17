// The ticket book travels with the company: merging two devices' books never loses a stamp.
export interface Stamp {
	station: string;
	firstAt: number;
	visits: number;
	trains: { label: string; routeId: string; at: number }[];
}

export type Book = Record<string, Stamp>;

export function mergeBooks(a: Book | null | undefined, b: Book | null | undefined): Book {
	const out: Book = { ...(a ?? {}) };
	for (const [id, s] of Object.entries(b ?? {})) {
		if (!s || typeof s !== 'object' || typeof s.station !== 'string') continue;
		const t = out[id];
		if (!t) {
			out[id] = { station: s.station, firstAt: s.firstAt, visits: s.visits ?? 1, trains: (s.trains ?? []).slice(0, 20) };
			continue;
		}
		const seen = new Set<string>();
		const trains = [...t.trains, ...(s.trains ?? [])]
			.filter((x) => {
				const k = `${x.at}|${x.label}`;
				if (seen.has(k)) return false;
				seen.add(k);
				return true;
			})
			.sort((x, y) => y.at - x.at)
			.slice(0, 20);
		out[id] = { station: t.station, firstAt: Math.min(t.firstAt, s.firstAt ?? t.firstAt), visits: Math.max(t.visits, s.visits ?? 0), trains };
	}
	return out;
}
