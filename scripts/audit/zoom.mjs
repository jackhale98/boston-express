// How smoothly the maps zoom at an iPad's size, in Chrome and in WebKit (Safari's engine, which paints on the main
// thread, so a slow picture shows in the frame times): one step of zoom a frame, in and back out, on the map beside
// the job board with a job open, on the way with a shipment open, and on the Network page. Painting either map anew takes WebKit 50 to 300 ms on GitHub's
// machines, so a typical frame within the limit means the map is moved, not painted (look() in RailMap.svelte).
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
const STEPS = 45;
let failed = false;

for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
	if (process.env.ONLY && process.env.ONLY !== name) continue;
	const b = await engine.launch();
	for (const city of ['boston', 'nyc']) {
		const p = await (await b.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 })).newPage();
		// WebKit calls it an error that a page was left while its service worker was still loading.
		p.on('pageerror', (e) => !/service-worker/.test(e.message) && ((failed = true), console.log(`FAILED ${name} ${city}: ${e.message}`)));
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
			const zoom = (factor) =>
				map.evaluate(
					(svg, { factor, steps }) =>
						new Promise((done) => {
							const r = svg.getBoundingClientRect();
							const times = [];
							let last = performance.now();
							requestAnimationFrame(function step() {
								const now = performance.now();
								times.push(now - last);
								last = now;
								if (times.length > steps) {
									const sorted = times.slice(1).sort((a, b) => a - b);
									return done({ typical: Math.round(sorted[Math.floor(steps / 2)]), slow: Math.round(sorted[Math.floor(steps * 0.95)]), worst: Math.round(sorted.at(-1)) });
								}
								svg.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, deltaY: factor }));
								requestAnimationFrame(step);
							});
						}),
					{ factor, steps: STEPS }
				);
			const into = await zoom(-32);
			await p.waitForTimeout(900);
			await p.screenshot({ path: `${SHOTS}/${name}-${city}-${at}.png` });
			const out = await zoom(32);
			const ok = Math.max(into.typical, out.typical) <= LIMIT;
			if (!ok) failed = true;
			const say = (x) => `${x.typical} ms a frame (slow ${x.slow}, worst ${x.worst})`;
			console.log(`${ok ? 'ok' : 'FAILED'} ${name} ${city} ${at}: in ${say(into)}, out ${say(out)}`);
		}
		await p.context().close();
	}
	await b.close();
}
process.exit(failed ? 1 : 0);
