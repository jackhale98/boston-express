// Audit 11 section 7, step 1: the in-town city job-moments where an in-town Commuter Rail way exists (FORCE
// pricing), on today's engine without the fast lane. The same 9 moments x 3 looks 20 minutes apart x 3 stages as
// audit 11's moments.ts. Writes the jobs (OUT, default crjobs.json) for timed.ts.
//   node scripts/audit/crfast/find.ts
import { writeFileSync } from 'node:fs';
import { C, E, M, PACK, S, STAGES, at, company, ctxAt, crTown, graph, net, takeable, town, waysAt, checkSampler, legsKey } from './setup.ts';
const MOMENTS: [string, number][] = (process.env.MOMENTS ?? '2026-12-15:8,2026-12-15:12.5,2026-12-15:17.5,2026-12-15:21,2026-12-16:9,2026-12-16:14,2026-12-16:18,2026-12-19:13,2026-12-20:11')
	.split(',')
	.map((x) => [x.split(':')[0], Number(x.split(':')[1])]);
const OFFSETS = (process.env.OFFSETS ?? '0,20,40').split(',').map(Number);
const found: any[] = [];
let jm = 0,
	inTown = 0,
	checked = 0;
for (const [sname, st] of Object.entries(STAGES)) {
	for (const [day, hour] of MOMENTS) {
		for (const off of OFFSETS) {
			const now = at(day, hour) + off * 60_000;
			const s = company(st, now);
			const ctx = ctxAt(now);
			const jobs = [...C.dailyBoard(net, graph, day), ...C.rushJobs(net, graph, day, now)];
			for (const c of jobs) {
				if (!takeable(c, now)) continue;
				if (M.kindTier(PACK, c.kind) > st.tier || M.kindTier(PACK, c.kind) < 0) continue;
				const ways = waysAt(s, ctx, c);
				if (!ways.length) continue;
				jm++;
				if (checked < 20) {
					checkSampler(s, now, ways[0], c);
					checked++;
				}
				if (!(town.has(c.from) && town.has(c.to)) || c.kind === 'mainline') continue;
				inTown++;
				const cr = ways.filter((o: any) => crTown(o.legs));
				if (!cr.length) continue;
				found.push({ stage: sname, day, hour, off, band: S.BANDS[S.bandAt(now, PACK.timezone)].id, job: c.id, kind: c.kind, from: c.from, to: c.to, found: cr.some((o: any) => !o.forced), cr: [...new Set(cr.map((o: any) => legsKey(o.legs)))] });
			}
		}
	}
	console.error(sname, found.length);
}
const out = process.env.OUT ?? 'crjobs.json';
writeFileSync(out, JSON.stringify(found, null, 1));
const jobs = new Map<string, any>();
for (const f of found) jobs.set(f.job, f);
console.log('job-moments', jm, 'in town', inTown, 'with an in-town CR way', found.length, 'found by the planner', found.filter((f) => f.found).length, 'distinct jobs', jobs.size, 'sampler checked', checked);
for (const [id, f] of jobs) console.log(id, f.kind, net.stations[f.from]?.name, '->', net.stations[f.to]?.name, found.filter((x) => x.job === id).length, 'moments;', f.cr[0]);
