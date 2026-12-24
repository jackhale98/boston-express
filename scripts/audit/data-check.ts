// What makes a newly built network or timetable unfit to publish, against the one the site has now (data.ts runs it).
// The agencies' files are downloaded every night, and one that didn't arrive, or arrived cut short, must not
// take a railroad or the ferries off the map until the next night. On an ordinary night the lines and stations
// don't change at all and a system's trains by a few in a hundred.
import type { Network } from '../../src/lib/netbuild.ts';
import type { Schedule } from '../../src/lib/schedule.ts';

export interface CityData {
	network: Pick<Network, 'routes' | 'stations' | 'patterns'>;
	schedule: Schedule;
}
export interface Verdict {
	/** Reasons not to publish. */
	refuse: string[];
	/** Changes worth a look that may well be real. */
	note: string[];
}

/** The operator a line belongs to: each comes from a download of its own. */
export function systemOf(route: { id: string; mode: string }): string {
	const m = /^nyc:(CR-LI|CR-MN|NF|SF|B)(?=[-\d])/.exec(route.id);
	if (m) return { 'CR-LI': 'Long Island Rail Road', 'CR-MN': 'Metro-North', NF: 'NYC Ferry', SF: 'Staten Island Ferry', B: 'buses' }[m[1]]!;
	return { subway: 'subway', light: 'light rail', commuter: 'Commuter Rail', ferry: 'ferries', bus: 'buses' }[route.mode] ?? route.mode;
}
const KINDS = ['weekday', 'Saturday', 'Sunday'];
/** Trains a day by kind of day, for each system. */
function trains(d: CityData): Map<string, number[]> {
	const out = new Map<string, number[]>();
	for (const r of d.network.routes) {
		const rs = d.schedule.r[r.id];
		if (!rs) continue;
		const sum = out.get(systemOf(r)) ?? [0, 0, 0];
		out.set(systemOf(r), sum);
		for (const dir of Object.values(rs.d)) for (const c of dir.c) (Array.isArray(c.w) ? c.w : [c.w ?? 0]).forEach((n, i) => i < 3 && (sum[i] += n));
	}
	return out;
}
const list = (xs: string[]) => (xs.length > 6 ? `${xs.slice(0, 6).join(', ')} and ${xs.length - 6} more` : xs.join(', '));

/** `today` is the local date (YYYY-MM-DD). */
export function checkData(was: CityData | null, is: CityData, today: string): Verdict {
	const refuse: string[] = [];
	const note: string[] = [];
	const { routes, stations } = is.network;
	if (!routes?.length || !Object.keys(stations ?? {}).length || !Object.keys(is.schedule?.r ?? {}).length) return { refuse: ['the network or the timetable is empty'], note };

	// The timetable by itself: it covers today, and was read from days near it.
	const day = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
	if (is.schedule.on && !is.schedule.on.includes(day(0)) && !is.schedule.on.includes(day(1))) refuse.push(`the timetable has no real trains for ${day(0)} or ${day(1)} (it has ${is.schedule.on.join(', ') || 'none'})`);
	for (const [feed, dates] of Object.entries(is.schedule.dates)) if ((dates.weekday ?? '') < day(-14)) refuse.push(`${feed}'s weekday was read from ${dates.weekday ?? 'no day'}: its timetable has run out`);
	const missing = new Set(is.network.patterns.flatMap((p) => p.stops).filter((id) => !stations[id]));
	if (missing.size) refuse.push(`lines call at stations that aren't there: ${list([...missing])}`);
	if (!was) return { refuse, note };

	// Against the last good one: what is gone.
	const systems = new Map<string, { had: string[]; lost: string[] }>();
	const now = new Set(routes.map((r) => r.id));
	for (const r of was.network.routes) {
		const s = systems.get(systemOf(r)) ?? { had: [], lost: [] };
		systems.set(systemOf(r), s);
		s.had.push(r.name);
		if (!now.has(r.id)) s.lost.push(r.name);
	}
	for (const [name, { had, lost }] of systems) {
		if (!lost.length) continue;
		if (lost.length === had.length) refuse.push(`every line of the ${name} is gone (${list(lost)})`);
		else if (lost.length > 1 && lost.length >= had.length / 4) refuse.push(`${lost.length} of the ${name}'s ${had.length} lines are gone (${list(lost)})`);
		else note.push(`${name}: ${list(lost)} gone`);
	}
	const before = new Set(was.network.routes.map((r) => r.id));
	const added = routes.filter((r) => !before.has(r.id)).map((r) => r.name);
	if (added.length) note.push(`new lines: ${list(added)}`);

	const had = Object.keys(was.network.stations);
	const gone = had.filter((id) => !stations[id]).map((id) => was.network.stations[id].name);
	if (gone.length > Math.max(3, had.length * 0.03)) refuse.push(`${gone.length} of ${had.length} stations are gone (${list(gone)})`);
	else if (gone.length) note.push(`stations gone: ${list(gone)}`);
	const fresh = Object.keys(stations).filter((id) => !was.network.stations[id]).map((id) => stations[id].name);
	if (fresh.length) note.push(`new stations: ${list(fresh)}`);

	const timed = (d: CityData) => new Set(d.network.routes.filter((r) => d.schedule.r[r.id]).map((r) => r.id));
	const untimed = [...timed(was)].filter((id) => now.has(id) && !is.schedule.r[id]);
	if (untimed.length > 2) refuse.push(`${untimed.length} lines lost their timetable (${list(untimed)})`);
	else if (untimed.length) note.push(`no timetable for ${list(untimed)}`);

	const nowRuns = trains(is);
	for (const [name, ran] of trains(was)) {
		const runs = nowRuns.get(name);
		if (!runs) continue; // counted above
		ran.forEach((n, i) => {
			if (n < 40) return;
			const change = Math.round((runs[i] / n - 1) * 100);
			// Boats halve their sailings between seasons; a subway or a railroad doesn't.
			if (n >= 400 ? change <= -35 || change >= 60 : !runs[i]) refuse.push(`${name}: ${runs[i]} trips on a ${KINDS[i]}, ${n} before (${change > 0 ? '+' : ''}${change}%)`);
			else if (Math.abs(change) >= 12) note.push(`${name}: ${runs[i]} trips on a ${KINDS[i]}, ${n} before (${change > 0 ? '+' : ''}${change}%)`);
		});
	}
	return { refuse, note };
}
