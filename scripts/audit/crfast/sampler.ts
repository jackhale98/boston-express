// A copy of delays.ts tripSamples (today's rules, no fast lane), with one harness-only switch:
//  exact: railroads and boats always wait for their actual next train by the timetable, even where trains of
//         several lines together come under every 30 minutes (the gauge otherwise draws a random wait there).
// With it off it gives exactly what the engine's tripsOf gives (the harness checks this).
export async function makeSampler(R: string, stats: any) {
	const Rt = await import(R + 'src/lib/game/routing.ts');
	const D = await import(R + 'src/lib/game/delays.ts');
	const S = await import(R + 'src/lib/schedule.ts');
	const T = await import(R + 'src/lib/game/engine/tuning.ts');
	const { RUN_EDGES, GAP_EDGES, fallbackRun } = D;
	const { WALK } = Rt;
	const MIN = 40;
	function histFor(routeId: string, dir: number, kind: 'run' | 'gap', band: number): number[] | null {
		const e = stats?.r[`${routeId}|${dir}`]?.[kind];
		if (!e) return null;
		const row = e[band];
		if (row && row.reduce((a: number, b: number) => a + b, 0) >= MIN) return row;
		const all = e.reduce((acc: number[], r: number[]) => acc.map((x, i) => x + (r[i] ?? 0)), Array(e[0].length).fill(0));
		return all.reduce((a: number, b: number) => a + b, 0) >= MIN ? all : null;
	}
	const lo = (edges: number[], i: number) => (i === 0 ? edges[0] * 0.6 : edges[i - 1]);
	const hi = (edges: number[], i: number) => (i === edges.length ? edges[edges.length - 1] * 1.4 : edges[i]);
	function draw(row: number[], edges: number[], r: () => number, bias?: (m: number) => number): number {
		const w = row.map((n, i) => n * (bias ? bias((lo(edges, i) + hi(edges, i)) / 2) : 1));
		let pick = r() * w.reduce((a, b) => a + b, 0);
		let i = 0;
		while (i < w.length - 1 && pick > w[i]) pick -= w[i++];
		return lo(edges, i) + r() * (hi(edges, i) - lo(edges, i));
	}
	function legHeadway(l: any, band: number, at?: number): number | null {
		let per = 0,
			known = false;
		for (const id of Rt.legRouteIds(l)) {
			const h = S.headway(id, l.from, l.to, band, at);
			if (h === null) continue;
			known = true;
			if (h > 0) per += 1 / h;
		}
		return known && per ? 1 / per : null;
	}
	function rng(seed: number) {
		let x = seed >>> 0 || 1;
		return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
	}
	return function samples(o: any, c: any, seed: number, opt: { exact?: boolean } = {}): number[] {
		const n = c.samples ?? 300;
		const r = rng(seed);
		const service = c.service ?? (c.economy ? 'economy' : undefined);
		const out: number[] = [];
		for (let k = 0; k < n; k++) {
			const start = c.at;
			let t = start;
			for (let i = 0; i < o.legs.length; i++) {
				const l = o.legs[i];
				t += ((i > 0 ? c.handling : 0) + Rt.doorMinutes(l, service)) * 60_000;
				if (l.routeId === WALK) {
					t += l.minutes * (c.snow ? 1 + Rt.SNOW_SLOW.walk : 1) * 60_000;
					continue;
				}
				const id = l.routeId;
				const band = S.bandAt(t, S.zoneOf(id));
				const dir = l.accept[0]?.direction ?? 0;
				const timing = T.classRates() && service === 'priority' ? Rt.boardTiming(l, t, service) : Rt.legTiming(l, t);
				const h = legHeadway(l, band, t);
				let wait = timing.wait;
				const frequent = h !== null && h < 30 && !(opt.exact && Rt.isTimedLeg(l));
				const gaps = frequent ? histFor(id, dir, 'gap', band) : null;
				const gap = () => (gaps ? draw(gaps, GAP_EDGES, r, (m) => m) : r() < Rt.reliability(id) ? 0.8 + r() * 0.4 : 0.5 + r() * 1.8);
				if (frequent) {
					const g = gap();
					wait = r() * g * h!;
					const skip = service === 'economy' ? Rt.economySkips(l, t) : 0;
					for (let guard = 0; skip > 0 && guard < 12 && r() < skip; guard++) wait += gap() * h!;
				}
				const loads = c.crates && c.space ? D.trainloads(c.crates, c.space(l)) : 1;
				for (let kk = 1; kk < loads; kk++) wait += (h ?? 10) * (gaps ? draw(gaps, GAP_EDGES, r) : 1);
				const runs = histFor(id, dir, 'run', band);
				let ratio = runs ? draw(runs, RUN_EDGES, r) / S.measured(id, band) : fallbackRun(id, r);
				if (c.delayed?.has(id)) ratio *= 1.25;
				if (c.snow) ratio *= 1 + Rt.SNOW_SLOW[l.mode];
				t += (wait + timing.ride * ratio) * 60_000;
			}
			out.push((t - start) / 60_000);
		}
		return out.sort((a, b) => a - b);
	};
}
