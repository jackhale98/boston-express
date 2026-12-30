// How smoothly the maps zoom at an iPad's size, in Chrome and in WebKit (Safari's engine): a quick pinch's worth of
// zoom, in and back out, on the map beside the job board with a job open, on the way with a shipment open, and on the
// Network page. Two things may go wrong: the frames come slowly, or the lines are shown stretched for want of a new
// drawing of them (look() in RailMap.svelte trades one for the other). Then the open job is closed: its line has to stay
// on the map for as long as that draws back from it.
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
			// Not the first job: it goes, and its panel with it, as soon as this company's cargo on the way is delivered.
			const openOne = async () => {
				await p.locator('main button[aria-haspopup="dialog"]').filter({ hasNotText: 'First job' }).first().click();
				await p.locator('dialog.sheet[open]').waitFor();
				await p.waitForTimeout(2000);
			};
			if (at !== 'board') await openOne();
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
			if (at !== 'jobs') continue;
			// A job whose time ran out meanwhile has closed its own panel.
			if (!(await p.locator('dialog.sheet[open]').count())) await openOne();
			await p.getByRole('button', { name: 'Fit the whole area' }).first().click();
			await p.waitForTimeout(1500);
			const back = await map.evaluate(
				(svg) =>
					new Promise((done) => {
						const layer = svg.parentElement;
						const start = performance.now();
						let [was, moves, bare, stretch] = ['', 0, 0, 1];
						requestAnimationFrame(function step() {
							const now = `${svg.getAttribute('viewBox')} ${layer.style.transform}`;
							const k = Number(/scale\(([\d.e-]+)\)/.exec(layer.style.transform)?.[1] ?? 1);
							stretch = Math.max(stretch, k, 1 / k);
							if (was && now !== was) {
								moves++;
								if (!svg.querySelector(':scope > path.line')) bare++;
							}
							was = now;
							if (performance.now() - start < 2500) requestAnimationFrame(step);
							else done({ moves, bare, stretch: Number(stretch.toFixed(2)), left: svg.querySelectorAll(':scope > path.line').length });
						});
						[...document.querySelectorAll('dialog.sheet[open] button')].find((x) => x.textContent.trim() === 'Close').click();
					})
			);
			const kept = back.moves > 5 && back.bare === 0 && back.left === 0 && back.stretch <= STRETCH;
			if (!kept) failed = true;
			console.log(`${kept ? 'ok' : 'FAILED'} ${name} ${city} a job closed: ${back.moves} frames on the move, ${back.bare} without its line, lines stretched ${back.stretch} at most, ${back.left} left at the end`);
		}
		await p.context().close();
	}
	await b.close();
}
process.exit(failed ? 1 : 0);
