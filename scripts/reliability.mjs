// Turns the Almanac's records into the share of trips that keep close to their usual time, line by line,
// for the game's risk scores. Writes src/lib/game/reliability.gen.ts, which the app and the Dispatcher
// both build from, so they always agree.
//
// Boston's subway: the MBTA's regularity, the share of departures whose gap is no more than one and a half times
// the scheduled one, averaged over the last complete month on record. The Green Line is measured as one
// line, so its branches share a figure.
// New York: one minus the MTA's share of riders more than five minutes late, over the last three months.
//
// Figures are rounded and taken over whole months, so the file changes about once a month: each change
// redeploys the Dispatcher, and the app and the server briefly disagree until both have it.
import { readFileSync, writeFileSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const round = (x) => Math.round(Math.min(0.99, Math.max(0.5, x)) * 100) / 100;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const out = {};
const notes = [];

// ---- Boston ----
try {
	const lines = read('static/data/history/lines.json');
	const { coverage } = read('static/data/history/manifest.json');
	// The last month the records cover in full: the one before the newest day's, unless that day ends its month.
	const last = new Date(`${coverage.last}T12:00:00Z`);
	const endsMonth = new Date(last.getTime() + 86400000).getUTCDate() === 1;
	const m = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - (endsMonth ? 0 : 1), 1)).toISOString().slice(0, 7);
	const BRANCHES = { Green: ['Green-B', 'Green-C', 'Green-D', 'Green-E'] };
	for (const [trunk, rec] of Object.entries(lines)) {
		let days = (rec.regularity ?? []).filter(([d]) => d.startsWith(m)).map(([, r]) => r);
		if (days.length < 10) days = (rec.regularity ?? []).slice(-30).map(([, r]) => r);
		if (days.length < 10) continue;
		for (const id of BRANCHES[trunk] ?? [trunk]) out[id] = round(mean(days));
	}
	notes.push(`Boston subway: MBTA regularity, ${m}`);
} catch (e) {
	console.warn(`Boston skipped: ${e.message}`);
}

// ---- Boston's buses ----
// The MBTA's bus reliability: the share of observed trips that kept to their schedule or their gap, for the
// last complete month on file, route by route (the Silver Line too).
try {
	const buses = read('static/data/history/buses.json');
	const m = buses.last_month;
	let n = 0;
	for (const [id, r] of Object.entries(buses.routes ?? {})) {
		const row = r.months.find(([month]) => month === m);
		if (!row) continue;
		out[id] = round(row[1]);
		n++;
	}
	if (n) notes.push(`Boston buses: MBTA bus reliability, ${m}`);
} catch (e) {
	console.warn(`Boston's buses skipped: ${e.message}`);
}

// ---- New York ----
try {
	const lines = read('static/data/cities/nyc/history/lines.json');
	const net = read('static/data/cities/nyc/network.json');
	const months = new Set();
	for (const rec of Object.values(lines)) {
		const recent = rec.months.filter((x) => typeof x.late5 === 'number').slice(-3);
		if (recent.length < 2) continue;
		recent.forEach((x) => months.add(x.month));
		const r = round(1 - mean(recent.map((x) => x.late5)));
		for (const id of rec.routes) out[id] = r;
	}
	// Express runs (the 6X, 7X, FX) keep their line's record.
	for (const r of net.routes) if (!(r.id in out) && r.id.endsWith('X') && r.id.slice(0, -1) in out) out[r.id] = out[r.id.slice(0, -1)];
	const ms = [...months].sort();
	notes.push(`New York: MTA riders more than five minutes late, ${ms[0]} to ${ms[ms.length - 1]}`);
} catch (e) {
	console.warn(`New York skipped: ${e.message}`);
}

const body = Object.keys(out)
	.sort()
	.map((k) => `\t${JSON.stringify(k)}: ${out[k]},`)
	.join('\n');
writeFileSync(
	new URL('../src/lib/game/reliability.gen.ts', import.meta.url),
	`// Made by scripts/reliability.mjs from the Almanac's records. Don't edit by hand.\n${notes.map((n) => `// ${n}.`).join('\n')}\nexport const RELIABILITY: Record<string, number> = {\n${body}\n};\n`
);
console.log(`${Object.keys(out).length} lines: ${notes.join('; ')}`);
