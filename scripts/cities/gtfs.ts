// Reading GTFS files: small ones whole, stop_times.txt (hundreds of megabytes for New York's buses) line by line.
import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

/** A small CSV reader: GTFS quotes fields that hold commas. An absent file has no rows. */
export function csv(dir: string, file: string): Record<string, string>[] {
	let text: string;
	try {
		text = readFileSync(join(dir, file), 'utf8').replace(/^\uFEFF/, '');
	} catch {
		return [];
	}
	const rows: string[][] = [];
	let row: string[] = [],
		f = '',
		q = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (q) {
			if (c === '"' && text[i + 1] === '"') (f += '"'), i++;
			else if (c === '"') q = false;
			else f += c;
		} else if (c === '"') q = true;
		else if (c === ',') (row.push(f), (f = ''));
		else if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			row.push(f);
			f = '';
			if (row.length > 1 || row[0] !== '') rows.push(row);
			row = [];
		} else f += c;
	}
	if (f || row.length) rows.push([...row, f]);
	const [head, ...body] = rows;
	if (!head) return [];
	return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

const secs = (t: string | undefined): number | null => {
	const m = t ? /^(\d+):(\d\d):(\d\d)$/.exec(t.trim()) : null;
	return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};

/** stop_times.txt line by line, keeping only the trips wanted; stops without a time are left out. */
export async function stopTimes(dir: string, keep: { has(trip: string): boolean }, each: (trip: string, seq: number, stop: string, arr: number, dep: number) => void) {
	const rl = createInterface({ input: createReadStream(join(dir, 'stop_times.txt')), crlfDelay: Infinity });
	let idx: Record<string, number> | null = null;
	for await (let line of rl) {
		if (!idx) {
			const head = line.replace(/^\uFEFF/, '').split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
			idx = Object.fromEntries(head.map((h, i) => [h, i]));
			continue;
		}
		if (!line) continue;
		// Quoted fields are rare in stop_times; strip any quotes and split.
		if (line.includes('"')) line = line.replace(/"/g, '');
		const p = line.split(',');
		const trip = p[idx.trip_id];
		if (!keep.has(trip)) continue;
		const arr = secs(p[idx.arrival_time]);
		const dep = secs(p[idx.departure_time]);
		if (arr === null && dep === null) continue; // untimed stops
		each(trip, Number(p[idx.stop_sequence]), p[idx.stop_id], arr ?? dep!, dep ?? arr!);
	}
}
