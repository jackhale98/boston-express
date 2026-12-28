// Temporary: photographs in the middle of a zoom, in WebKit.
import { webkit } from 'playwright';
import { mkdirSync } from 'node:fs';
import { playLocally, stageStates } from './stages.mjs';
const V = process.env.V, b = await webkit.launch();
mkdirSync('/tmp/mid', { recursive: true });
for (const [city, at] of [['boston', 'jobs'], ['nyc', 'board']]) {
	const p = await (await b.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, colorScheme: 'dark' })).newPage();
	await playLocally(p, 'http://localhost:4173', stageStates(Date.now(), city)[3], 'night');
	await p.goto('about:blank'); await p.goto(`http://localhost:4173/#/${at}`);
	await p.locator('svg[role=application]').first().waitFor({ timeout: 60_000 }); await p.waitForTimeout(2500);
	if (at === 'jobs') { await p.locator('main button[aria-haspopup="dialog"]').first().click(); await p.locator('dialog.sheet[open]').waitFor(); await p.waitForTimeout(2000); }
	console.log(`MID ${V} survey on ${await p.evaluate(() => (document.querySelector('canvas.whole') ? 'canvas (new)' : 'images (live)'))}`);
	for (const way of [-1, 1]) {
		await p.evaluate((way) => {
			const svg = document.querySelector('svg[role=application]'), r = svg.parentElement.parentElement.getBoundingClientRect(), t0 = performance.now(); let last = t0;
			requestAnimationFrame(function step() {
				const now = performance.now(), dt = Math.min(now - last, 100); last = now;
				svg.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, deltaY: way * dt * 0.45 }));
				if (now - t0 < 3000) requestAnimationFrame(step);
			});
		}, way);
		for (let i = 0; i < 3; i++) { await p.waitForTimeout(500); await p.screenshot({ path: `/tmp/mid/${V}-${city}-${way < 0 ? 'in' : 'out'}-${i}.png` }); }
		await p.waitForTimeout(3000);
	}
}
await b.close();
