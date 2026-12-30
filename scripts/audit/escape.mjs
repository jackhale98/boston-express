// Certificates over an open job, on a wide screen, by keyboard: Escape turns them one at a time, and only then closes
// the job, whichever of the two came up first.
//
//   BASE=http://localhost:4173 node scripts/audit/escape.mjs
import { chromium } from 'playwright';
import { stageStates } from './stages.mjs';

const BASE = (process.env.BASE ?? 'http://localhost:4173').replace(/\/$/, '');
let failed = false;
const b = await chromium.launch();

/** Saves the company with `n` new medals in its log, as another tab would, and sends word of it. */
const save = (p, state, n) =>
	p.evaluate(
		async ([s, n]) => {
			const stamp = `another-tab:${n}`;
			const from = s.logSeq + 1000;
			for (let i = 1; i <= n; i++) s.log.push({ id: from + i, t: Date.now(), code: 'medal', text: `Medal ${i}. A test.` });
			if (n) s.logSeq = from + n;
			await new Promise((done, fail) => {
				const r = indexedDB.open('keyval-store');
				r.onupgradeneeded = () => r.result.createObjectStore('keyval');
				r.onerror = fail;
				r.onsuccess = () => {
					const tx = r.result.transaction('keyval', 'readwrite');
					tx.objectStore('keyval').put(s, 'bx.game');
					tx.objectStore('keyval').put(stamp, 'bx.saved');
					tx.oncomplete = done;
					tx.onerror = fail;
				};
			});
			localStorage.setItem('bx.saved', stamp);
			dispatchEvent(new StorageEvent('storage', { key: 'bx.saved', newValue: stamp }));
		},
		[state, n]
	);
const seen = (p) =>
	p.evaluate(() => {
		const c = document.querySelector('dialog.fanfare[open]');
		return `${c ? /Medal \d/.exec(c.textContent)?.[0] ?? 'another certificate' : 'no certificate'}, ${document.querySelector('dialog.sheet[open]') ? 'job open' : 'job closed'}`;
	});

for (const first of ['job', 'certificates']) {
	const ctx = await b.newContext({ viewport: { width: 1180, height: 820 } });
	const p = await ctx.newPage();
	p.on('pageerror', (e) => ((failed = true), console.log(`FAILED ${first} first: ${e.message}`)));
	// Without the live trains, no cargo is delivered to bring a certificate of its own.
	await p.route('**/live*', (r) => r.abort());
	const state = stageStates(Date.now(), 'boston')[3];
	await p.goto(`${BASE}/`);
	await p.evaluate(() => Object.entries({ 'bx.city': 'boston', 'bx.sync': '0', 'bx.welcomed': '1', 'bx.guide': 'off' }).forEach(([k, v]) => localStorage.setItem(k, v)));
	await save(p, state, 0);
	await p.goto('about:blank');
	await p.goto(`${BASE}/#/jobs`);
	const job = p.locator('main button[aria-haspopup="dialog"]').first();
	await job.waitFor({ timeout: 60_000 });
	await p.waitForTimeout(1500);
	const open = async () => {
		// Under a certificate the page takes no clicks: a job opens there from an address, or here from a script.
		await job.evaluate((x) => x.click());
		await p.locator('dialog.sheet[open]').waitFor();
	};
	if (first === 'job') await open();
	await save(p, state, 2);
	await p.locator('dialog.fanfare[open]').waitFor();
	if (first !== 'job') await open();
	const got = [await seen(p)];
	for (let i = 0; i < 3; i++) {
		await p.keyboard.press('Escape');
		await p.waitForTimeout(400);
		got.push(await seen(p));
	}
	const want = ['Medal 1, job open', 'Medal 2, job open', 'no certificate, job open', 'no certificate, job closed'];
	const ok = got.join() === want.join();
	if (!ok) failed = true;
	console.log(`${ok ? 'ok' : 'FAILED'} ${first} first: ${got.join(' > ')}`);
	await ctx.close();
}
await b.close();
process.exit(failed ? 1 : 0);
