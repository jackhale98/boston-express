// Metro-North's realtime positions name each train only by its number ("1244"), while its trip updates
// use the timetable's trip ids. This writes the timetable's trip id -> train number for one railroad,
// so the server can match a position to its update (and so to its line and stops).
// Run: node scripts/cities/train-numbers.ts <gtfs dir> > static/data/cities/nyc/mnr-trains.json
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: train-numbers.ts <gtfs dir>');

const lines = readFileSync(join(dir, 'trips.txt'), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
/** Split one CSV line, honouring quotes. */
const split = (line: string) => {
	const out: string[] = [];
	let f = '',
		q = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (q) {
			if (ch === '"' && line[i + 1] === '"') (f += '"'), i++;
			else if (ch === '"') q = false;
			else f += ch;
		} else if (ch === '"') q = true;
		else if (ch === ',') (out.push(f), (f = ''));
		else f += ch;
	}
	out.push(f);
	return out;
};
const head = split(lines[0]);
const tripCol = head.indexOf('trip_id'),
	numCol = head.indexOf('trip_short_name');
const map: Record<string, string> = {};
if (tripCol >= 0 && numCol >= 0) {
	for (const line of lines.slice(1)) {
		const f = split(line);
		if (f[tripCol] && f[numCol]) map[f[tripCol]] = f[numCol];
	}
}
process.stdout.write(JSON.stringify(map));
console.error(`train numbers: ${Object.keys(map).length} trips`);
