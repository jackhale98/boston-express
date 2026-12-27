// A new company's first steps (src/lib/game/guide.ts), played by tapping only what the slip over the tabs says: from
// the building to a job taken, its waybill, the first pay and the porters hired. In both cities, on a phone, a small
// phone and a wide screen. Whatever is ringed must be on the screen once the slip has been tapped, and the slip must
// be gone, with its room, at the end. Played on the device alone; the delivery itself is written into the save.
// Then once as a quick player, signed up on the server: nothing may pull them back out of the counter.
//
//   BASE=http://localhost:4173 node scripts/audit/first-steps.mjs
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = (process.env.BASE ?? 'http://localhost:4173').replace(/\/$/, '');
const SHOTS = 'audit-shots/first-steps';
mkdirSync(SHOTS, { recursive: true });
const VIEWS = {
	phone: { viewport: { width: 390, height: 844 }, city: 'Boston' },
	wide: { viewport: { width: 1280, height: 800 }, city: 'Boston' },
	small: { viewport: { width: 360, height: 640 }, city: 'New York', colorScheme: 'dark' }
};
const b = await chromium.launch();
let failed = false;

async function found(name, sync) {
	const { city, ...view } = VIEWS[name];
	const p = await (await b.newContext(view)).newPage();
	p.setDefaultTimeout(20_000);
	p.on('pageerror', (e) => ((failed = true), console.log(`FAILED ${name}: ${e.message}`)));
	await p.goto(`${BASE}/`);
	await p.evaluate((s) => (localStorage.setItem('bx.welcomed', '1'), localStorage.setItem('bx.sync', s)), sync);
	await p.goto(`${BASE}/`);
	await p.getByRole('button', { name: new RegExp(`Open the office in ${city}`) }).click({ timeout: 60_000 });
	await p.locator('[data-room="counter"]').waitFor();
	return p;
}
/** The slip in view: an open sheet's own, or the page's. */
const slip = (p) => p.locator('.guide.in-sheet').or(p.locator('.shell > .guide')).first();
const tap = (p) => slip(p).locator('button.say').click();

async function play(name) {
	const p = await found(name, '0');
	let n = 0;
	/** The slip says this, and what it means (if anything) is ringed, once, and in reach. */
	const expect = async (say, ring) => {
		await slip(p).getByText(say).waitFor();
		await p.waitForTimeout(700);
		await p.screenshot({ path: `${SHOTS}/${name}-${n++}.png` });
		const rung = await p.evaluate(() =>
			[...document.querySelectorAll('[data-point]')].map((e) => {
				const r = e.getBoundingClientRect();
				const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
				return { text: e.textContent.trim().replace(/\s+/g, ' ').slice(0, 40), reach: !!hit && (e.contains(hit) || hit.contains(e)) };
			})
		);
		const ok = ring ? rung.length === 1 && rung[0].reach && ring.test(rung[0].text) : rung.length === 0;
		if (!ok) failed = true;
		console.log(`${ok ? 'ok' : 'FAILED'} ${name}: ${say}${ok ? '' : ` | ringed: ${JSON.stringify(rung)}`}`);
	};
	await expect(/Open the front counter/, /Front counter/);
	await tap(p);
	await expect(/Open (the trial parcels|a job)/, /./);
	await tap(p);
	await p.locator('dialog.sheet[open] .btn.primary').waitFor();
	await tap(p);
	await expect(/Pick a train, then take it/, /^Take it for \$/);
	await p.locator('[data-point]').click();
	await expect(/Go to the loading dock/, /Follow it/);
	await tap(p);
	await expect(/Open the waybill/, /./);
	await tap(p);
	await expect(/It rides the real train/, null);
	await p.locator('dialog.sheet[open] .bar .btn').click();
	await slip(p).getByRole('link', { name: 'Next job' }).waitFor();
	// It arrives: paid, in the ledger, nothing on its way.
	await p.evaluate(
		() =>
			new Promise((done, no) => {
				const q = indexedDB.open('keyval-store');
				q.onsuccess = () => {
					const st = q.result.transaction('keyval', 'readwrite').objectStore('keyval');
					const g = st.get('bx.game');
					g.onsuccess = () => {
						const s = g.result;
						const c = s.shipments[0].contract;
						s.shipments = [];
						s.cash = 88;
						s.ledger = [{ contractId: c.id, day: c.day ?? '2026-12-26', kind: c.kind, payout: 35, tariff: 7, minutes: 11, onTime: true, routes: [] }];
						const w = st.put(s, 'bx.game');
						w.onsuccess = () => done(true);
						w.onerror = no;
					};
				};
			})
	);
	await p.goto('about:blank');
	await p.goto(`${BASE}/`);
	await p.locator('[data-room="porters"]').waitFor();
	await p.waitForTimeout(800);
	// The first delivery's certificate.
	for (let i = 0; i < 5 && (await p.locator('dialog.fanfare[open]').count()); i++) {
		await p.keyboard.press('Escape');
		await p.waitForTimeout(400);
	}
	await expect(/Paid \$35\. Now hire porters/, /Porters/);
	await tap(p);
	await expect(/Hire them for \$/, /^\$/);
	await tap(p);
	await slip(p).getByText('Open for business').waitFor();
	await p.waitForTimeout(6000);
	const left = await p.evaluate(() => [document.querySelectorAll('.guide, [data-point]').length, parseFloat(document.documentElement.style.getPropertyValue('--guide-h')) || 0]);
	const gone = left[0] === 0 && left[1] === 0;
	if (!gone) failed = true;
	console.log(`${gone ? 'ok' : 'FAILED'} ${name}: hired, and the slip is gone${gone ? '' : ` | left: ${left}`}`);
	await p.context().close();
}

/** Straight to the counter while the server is still signing the company up. */
async function quick() {
	const p = await found('small', '1');
	await tap(p);
	await p.locator('.job').first().waitFor();
	await p.waitForTimeout(8000);
	const at = await p.evaluate(() => location.hash);
	const ok = at.startsWith('#/jobs');
	if (!ok) failed = true;
	console.log(`${ok ? 'ok' : 'FAILED'} a quick player stays at the counter${ok ? '' : ` | at ${at}`}`);
	await p.context().close();
}

const stopped = (name) => (e) => ((failed = true), console.log(`FAILED ${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`));
await Promise.all([...Object.keys(VIEWS).map((v) => play(v).catch(stopped(v))), quick().catch(stopped('a quick player'))]);
await b.close();
process.exit(failed ? 1 : 0);
