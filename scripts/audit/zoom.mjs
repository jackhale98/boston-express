// How smoothly the maps zoom at an iPad's size, in Chrome and in WebKit (Safari's engine): a quick pinch's worth of
// zoom, in and back out, on the map beside the job board with a job open, on the way with a shipment open, and on the
// Network page. Two things may go wrong: the frames come slowly, or the lines are shown stretched for want of a new
// drawing of them (look() in RailMap.svelte trades one for the other).
//
//   BASE=http://localhost:4173 [ONLY=chromium] node scripts/audit/zoom.mjs
import { chromium, webkit } from 'playwright';
import { mkdirSync } from 'node:fs';
import { playLocally, stageStates } from './stages.mjs';

const BASE = (process.env.BASE ?? 'http://localhost:4173').replace(/\/$/, '');
const SHOTS = 'audit-shots/zoom';
mkdirSync(SHOTS, { recursive: true });
/** The typical frame may take this long, in milliseconds. */
const LIMIT = Number(process.env.LIMIT ?? 40);
/** A quick pinch: about four times in or out within this long. */
const MS = 800;
/** The lines may be stretched this far beyond how they were drawn before they are drawn again. */
const STRETCH = Number(process.env.STRETCH ?? 2);
let failed = false;

for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
	if (process.env.ONLY && process.env.ONLY !== name) continue;
	const b = await engine.launch();
	for (const city of ['boston', 'nyc']) {
		const p = await (await b.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 })).newPage();
		// WebKit calls it an error that a page was left while its scripts were still loading.
		p.on('pageerror', (e) => !/service-worker|Importing a module script/.test(e.message) && ((failed = true), console.log(`FAILED ${name} ${city}: ${e.message}`)));
		await playLocally(p, BASE, stageStates(Date.now(), city)[3]);
		for (const at of ['jobs', 'on-the-way', 'board']) {
			await p.goto('about:blank');
			await p.goto(`${BASE}/#/${at}`);
			const map = p.locator('svg[role=application]').first();
			await map.waitFor({ timeout: 60_000 });
			await p.waitForTimeout(2500);
			if (at !== 'board') {
				await p.locator('main button[aria-haspopup="dialog"]').first().click();
				await p.locator('dialog.sheet[open]').waitFor();
				await p.waitForTimeout(2000);
			}
			const zoom = (way) =>
				map.evaluate(
					(svg, { way, ms }) =>
						new Promise((done) => {
							const r = svg.getBoundingClientRect();
							const times = [];
							// How far the lines are stretched beyond how they were drawn.
							let stretch = 1;
							const layer = svg.parentElement;
							const start = performance.now();
							let last = start;
							requestAnimationFrame(function step() {
								const now = performance.now();
								const passed = now - last;
								times.push(passed);
								last = now;
								const k = Number(/scale\(([\d.e-]+)\)/.exec(layer.style.transform)?.[1] ?? 1);
								stretch = Math.max(stretch, k, 1 / k);
								if (now - start > ms && times.length > 12) {
									const sorted = times.slice(1).sort((a, b) => a - b);
									return done({ typical: Math.round(sorted[Math.floor(sorted.length / 2)]), slow: Math.round(sorted[Math.floor(sorted.length * 0.95)]), worst: Math.round(sorted.at(-1)), stretch: Number(stretch.toFixed(2)) });
								}
								svg.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, deltaY: way * Math.min(passed, 200) * 1.15 }));
								requestAnimationFrame(step);
							});
						}),
					{ way, ms: MS }
				);
			const into = await zoom(-1);
			await p.waitForTimeout(900);
			await p.screenshot({ path: `${SHOTS}/${name}-${city}-${at}.png` });
			const out = await zoom(1);
			const ok = Math.max(into.typical, out.typical) <= LIMIT && Math.max(into.stretch, out.stretch) <= STRETCH;
			if (!ok) failed = true;
			const say = (x) => `${x.typical} ms a frame (slow ${x.slow}, worst ${x.worst}), lines stretched ${x.stretch} at most`;
			console.log(`${ok ? 'ok' : 'FAILED'} ${name} ${city} ${at}: in ${say(into)}, out ${say(out)}`);
		}
		await p.context().close();
	}
	await b.close();
}
process.exit(failed ? 1 : 0);
