// A ferry's timetable for the server, which places boats from it when they report no live position (the
// Staten Island Ferry publishes none). Each trip's stops as seconds after the service day's midnight, and
// the calendar that says which days each trip runs.
// Run: node scripts/cities/timetable.ts <gtfs dir> <key> > static/data/cities/nyc/<key>-timetable.json
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, key] = process.argv.slice(2);
if (!dir || !key) throw new Error('usage: timetable.ts <gtfs dir> <key>');

function csv(file: string): Record<string, string>[] {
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
	return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

const secs = (hms: string) => {
	const [h, m, s] = hms.split(':').map(Number);
	return h * 3600 + m * 60 + (s || 0);
};
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const services: Record<string, { days: string; start: string; end: string; add: string[]; drop: string[] }> = {};
for (const c of csv('calendar.txt')) services[c.service_id] = { days: DAYS.map((d) => c[d] || '0').join(''), start: c.start_date, end: c.end_date, add: [], drop: [] };
for (const d of csv('calendar_dates.txt')) {
	const s = (services[d.service_id] ??= { days: '0000000', start: d.date, end: d.date, add: [], drop: [] });
	(d.exception_type === '1' ? s.add : s.drop).push(d.date);
}

const times = new Map<string, [number, string, number][]>();
for (const st of csv('stop_times.txt')) {
	const t = st.departure_time || st.arrival_time;
	if (!t) continue;
	(times.get(st.trip_id) ?? times.set(st.trip_id, []).get(st.trip_id)!).push([Number(st.stop_sequence), st.stop_id, secs(t)]);
}
// Boats only: NYC Ferry's feed also carries its Rockaway shuttle buses (route_type 3).
const boats = new Set(csv('routes.txt').filter((r) => !r.route_type || r.route_type === '4' || r.route_type.startsWith('12')).map((r) => r.route_id));
const trips = csv('trips.txt')
	.filter((t) => boats.has(t.route_id))
	.flatMap((t) => {
		const list = times.get(t.trip_id);
		if (!list || list.length < 2) return [];
		list.sort((a, b) => a[0] - b[0]);
		return [{ id: t.trip_id, route: t.route_id, service: t.service_id, stops: list.map(([, stop, s]) => [stop, s] as [string, number]) }];
	})
	.sort((a, b) => a.stops[0][1] - b.stops[0][1]);

process.stdout.write(JSON.stringify({ key, services, trips }));
console.error(`${key} timetable: ${trips.length} trips, ${Object.keys(services).length} services`);
