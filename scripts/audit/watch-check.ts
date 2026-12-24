// What counts as something wrong with the live game (watch.ts asks and reports): read from the server's own /health,
// the files the site serves and the last runs of the repo's workflows. No request of its own, so it can be tested.
export interface Run {
	workflow: string;
	conclusion: string | null;
	at: number;
}
export interface Seen {
	now: number;
	/** The site's front door answered as it should. */
	site: boolean;
	/** The server's /health, or null when it didn't answer. */
	health: any;
	/** Each city's timetable's real dates (schedule.json's `on`), or null when the file couldn't be read. */
	dates: Record<string, string[] | null>;
	/** The last day the Almanac covers, or null when the file couldn't be read. */
	almanac: string | null;
	/** Finished runs on main, newest first. */
	runs: Run[];
}
/** `id` stays the same while a problem lasts, however its words change. */
export interface Problem {
	id: string;
	says: string;
}

const MIN = 60_000;
const DAY = 86_400_000;
export const NIGHTLY = ['City networks', 'Refresh Almanac data'];
const CITY = { boston: 'Boston', nyc: 'New York' } as Record<string, string>;

const local = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const hourOf = (t: number) => {
	const [h, m] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).format(new Date(t)).split(':').map(Number);
	return h + m / 60;
};

export function problems(s: Seen): Problem[] {
	const out: Problem[] = [];
	const say = (id: string, says: string) => out.push({ id, says });
	const mins = (t: number) => Math.round((s.now - t) / MIN);
	const hour = hourOf(s.now);
	/** Everything that carries riders by day is running by then, on a Sunday too. */
	const daytime = hour >= 8 && hour < 21;

	if (!s.site) say('site', 'The site doesn’t open.');

	const h = s.health;
	if (!h) say('server', 'The game server doesn’t answer.');
	else {
		if (s.now - h.lastRun > 6 * MIN) say('tick', `The game server hasn’t moved the game on for ${mins(h.lastRun)} minutes.`);
		if (s.now - h.at > 10 * MIN) say('boston-feed', `Boston’s trains haven’t been read for ${mins(h.at)} minutes.`);
		else if (hour >= 6.5 && hour < 23.5 && !h.vehicles) say('boston-feed', 'Boston shows no trains.');
		if (daytime && h.vehicles > 50 && !h.predictions?.vehicles) say('boston-predictions', 'Boston’s trains have no arrival predictions.');
		if (s.now - h.alertsAt > 30 * MIN) say('boston-alerts', `Boston’s service alerts haven’t been read for ${mins(h.alertsAt)} minutes.`);
		// Counted since the server started, which can be days: only while they are still failing.
		if (h.writes?.failed && s.now - (h.writes.failedAt ?? s.now) < 60 * MIN) say('saves', 'Companies aren’t being saved.');
		if (h.dataError) say('data', 'The game server can’t load a city’s network or timetable.');
		if (h.stats?.error) say('stats', 'The server’s record of delays isn’t updating.');
		// A frozen feed usually comes back by itself in minutes.
		const quiet = (x: any) => (x?.silent?.length && s.now - x.silentSince > 20 * MIN ? x.silent.length : 0);
		if (quiet(h)) say('boston-silent', `Boston has no live data for ${quiet(h)} of its lines.`);
		if (h.upkeep?.failing?.backups?.tries >= 3) say('backups', 'The daily copies of the companies keep failing.');
		const n = h.nyc;
		if (n) {
			if (quiet(n)) say('nyc-silent', `New York has no live data for ${quiet(n)} of its lines.`);
			if (s.now - n.at > 10 * MIN) say('nyc-feed', `New York’s trains haven’t been read for ${mins(n.at)} minutes.`);
			else if (!n.vehicles) say('nyc-feed', 'New York shows no trains.');
			else if (daytime) {
				if (!n.railroads?.lirr) say('nyc-lirr', 'New York shows no Long Island Rail Road trains.');
				if (!n.railroads?.metroNorth) say('nyc-mnr', 'New York shows no Metro-North trains.');
				if (n.buses?.asked && !n.buses.buses) say('nyc-buses', 'New York shows no buses.');
				for (const [k, name] of [['NF', 'NYC Ferry boats'], ['SF', 'Staten Island ferries']]) if (n.ferries?.[k]?.source === 'none') say(`nyc-${k}`, `New York shows no ${name}.`);
			}
			if (s.now - n.alertsAt > 30 * MIN) say('nyc-alerts', `New York’s service alerts haven’t been read for ${mins(n.alertsAt)} minutes.`);
		}
	}

	const today = local(s.now);
	for (const [city, on] of Object.entries(s.dates)) {
		// Each night's build covers the two days after it, so one missed night still leaves tomorrow.
		if (!on) say(`dates-${city}`, `${CITY[city] ?? city}’s timetable can’t be read from the site.`);
		else if (!on.some((d) => d > today)) say(`dates-${city}`, `${CITY[city] ?? city}’s timetable is running out: its last day is ${on.at(-1) ?? 'none'}.`);
	}
	if (!s.almanac) say('almanac', 'The Almanac’s data can’t be read from the site.');
	else if (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${s.almanac}T12:00:00Z`) > 5 * DAY) say('almanac', `The Almanac stops at ${s.almanac}.`);

	for (const w of new Set(s.runs.map((r) => r.workflow))) {
		const last = s.runs.find((r) => r.workflow === w && r.conclusion !== 'cancelled' && r.conclusion !== 'skipped');
		if (last && last.conclusion !== 'success') say(`run-${w}`, `“${w}” failed the last time it ran.`);
	}
	for (const w of NIGHTLY) {
		const good = s.runs.find((r) => r.workflow === w && r.conclusion === 'success');
		// Already said above when it failed; this is for a job that has stopped starting.
		if ((!good || s.now - good.at > 2.5 * DAY) && !out.some((p) => p.id === `run-${w}`)) say(`run-${w}`, `“${w}” hasn’t run for ${good ? `${Math.floor((s.now - good.at) / DAY)} days` : 'days'}.`);
	}
	return out;
}
