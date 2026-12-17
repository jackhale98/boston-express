// Metro-North's realtime positions name each train only by its number ("1244"), with no line or stop, and its
// trip updates use other ids. This writes each train number's line (the timetable's route id) for one railroad,
// so the server can put a train on its line and find its station from the reported position.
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
const routeCol = head.indexOf('route_id'),
	numCol = head.indexOf('trip_short_name');
// A number nearly always keeps to one line; where the timetable disagrees, the line it runs on most wins.
const counts = new Map<string, Map<string, number>>();
if (routeCol >= 0 && numCol >= 0) {
	for (const line of lines.slice(1)) {
		const f = split(line);
		const num = f[numCol]?.trim(),
			route = f[routeCol]?.trim();
		if (!num || !route) continue;
		const m = counts.get(num) ?? new Map<string, number>();
		m.set(route, (m.get(route) ?? 0) + 1);
		counts.set(num, m);
	}
}
const map: Record<string, string> = {};
for (const [num, m] of [...counts].sort(([a], [b]) => a.localeCompare(b))) map[num] = [...m].sort((a, b) => b[1] - a[1])[0][0];
process.stdout.write(JSON.stringify(map));
console.error(`train numbers: ${Object.keys(map).length}`);
