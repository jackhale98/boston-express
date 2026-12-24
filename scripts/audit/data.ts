// Before a newly built network and timetable are committed (cities.yml): are they fit to publish? Compares the files
// in static/data/cities/<city>/ with the ones last committed (data-check.ts). Refusing leaves last night's in place.
// Run: node scripts/audit/data.ts [boston|nyc ...]   (exits 1 if any is refused; ACCEPT=1 publishes it anyway, for a
// change that turned out to be real)
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { checkData, type CityData } from './data-check.ts';

const cities = process.argv.slice(2);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const say = (line: string) => {
	console.log(line);
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
};
let bad = false;
for (const city of cities.length ? cities : ['boston', 'nyc']) {
	const path = (f: string) => `static/data/cities/${city}/${f}.json`;
	const read = (get: (p: string) => string): CityData => ({ network: JSON.parse(get(path('network'))), schedule: JSON.parse(get(path('schedule'))) });
	let was: CityData | null = null;
	try {
		was = read((p) => execFileSync('git', ['show', `HEAD:${p}`], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
	} catch {
		say(`${city}: nothing committed yet to compare with`);
	}
	const { refuse, note } = checkData(was, read((p) => readFileSync(p, 'utf8')), today);
	for (const n of note) say(`${city}: ${n}`);
	for (const r of refuse) say(`${city} REFUSED: ${r}`);
	if (refuse.length) {
		if (process.env.ACCEPT === '1') say(`${city}: published anyway, as asked`);
		else bad = true;
	} else say(`${city}: fit to publish`);
}
process.exit(bad ? 1 : 0);
