// Temporary: where a zoom's time goes in WebKit.
import { webkit } from 'playwright';
import { playLocally, stageStates } from './stages.mjs';
const BASE = 'http://localhost:4173';
const b = await webkit.launch();
const VARIANTS = {
	'as it is': '',
	'no survey canvas': 'canvas.old{display:none!important}',
	'canvas without opacity': 'canvas.old{opacity:1!important}',
	'no lines or stations (svg empty)': 'svg[role=application] > *{display:none!important}',
	'no svg at all, canvas only': 'svg[role=application]{visibility:hidden!important}',
	'no canvas, svg empty': 'canvas.old{display:none!important} svg[role=application] > *{display:none!important}',
	'no names': 'svg[role=application] text{display:none!important}',
	'no edge fades': '.fade{display:none!important}',
	'own layer': 'svg[role=application], canvas.old{will-change:transform}'
};
async function measure(p, how) {
	return p.evaluate(
		(how) =>
			new Promise((done) => {
				const svg = document.querySelector('svg[role=application]'), r = svg.getBoundingClientRect(), frames = [], js = [];
				let last = 0, n = 0;
				if (how === 'transform') for (const e of [svg, document.querySelector('canvas.old')]) if (e) e.style.willChange = 'transform', (e.style.transformOrigin = '50% 50%');
				requestAnimationFrame(function step(t) {
					const now = performance.now();
					if (last) frames.push(now - last), js.push(now - t);
					last = now;
					if (n++ > 40) {
						const mid = (a) => Math.round(a.sort((x, y) => x - y)[Math.floor(a.length / 2)]);
						for (const e of [svg, document.querySelector('canvas.old')]) if (e) e.style.transform = e.style.willChange = '';
						return done(`${mid(frames)} ms a frame, of it ${mid(js)} before painting`);
					}
					if (how === 'transform') for (const e of [svg, document.querySelector('canvas.old')]) e && (e.style.transform = `scale(${1 + n / 60})`);
					else if (how === 'viewBox') { const v = svg.getAttribute('viewBox').split(' ').map(Number); svg.setAttribute('viewBox', [v[0] + v[2] * 0.01, v[1] + v[3] * 0.01, v[2] * 0.98, v[3] * 0.98].join(' ')); }
					else if (how === 'nothing') document.body.dataset.n = n;
					else svg.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, deltaY: n < 21 ? -40 : 40 }));
					requestAnimationFrame(step);
				});
			}),
		how
	);
}
for (const [city, at] of [['nyc', 'jobs'], ['nyc', 'board'], ['boston', 'jobs']]) {
	const p = await (await b.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 })).newPage();
	await playLocally(p, BASE, stageStates(Date.now(), city)[3]);
	await p.goto('about:blank'); await p.goto(`${BASE}/#/${at}`);
	await p.locator('svg[role=application]').first().waitFor({ timeout: 60_000 }); await p.waitForTimeout(2500);
	if (at === 'jobs') { await p.locator('main button[aria-haspopup="dialog"]').first().click(); await p.locator('dialog.sheet[open]').waitFor(); await p.waitForTimeout(2000); }
	console.log(`PROBE ${city} ${at} nodes ${await p.locator('svg[role=application] *').count()}`);
	for (const how of ['nothing', 'transform', 'viewBox']) console.log(`PROBE   ${how}: ${await measure(p, how)}`), await p.waitForTimeout(300);
	for (const [name, css] of Object.entries(VARIANTS)) {
		const tag = await p.addStyleTag({ content: css || '/**/' });
		await p.waitForTimeout(300);
		console.log(`PROBE   ${name}: ${await measure(p, 'wheel')}`);
		await tag.evaluate((e) => e.remove());
		await p.waitForTimeout(300);
	}
	await p.context().close();
}
await b.close();
