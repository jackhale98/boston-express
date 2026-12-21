// The Office's building at phone, tablet and desktop sizes: open the building, a room, an unfinished room, Jobs
// and On the way, for each city; check nothing scrolls sideways, rooms keep 44 px targets, the old addresses
// still land and the arrow keys move between rooms. Screenshots go to SHOTS when it is set.
//
//   BASE=http://localhost:4173 SHOTS=/tmp/shots node scripts/audit/hq.mjs
import { chromium } from 'playwright';

const BASE = (process.env.BASE ?? 'http://localhost:4173').replace(/\/$/, '');
const SHOTS = process.env.SHOTS;
const SIZES = {
	phone: { width: 390, height: 844 },
	'tablet-portrait': { width: 820, height: 1180 },
	'tablet-landscape': { width: 1180, height: 820 },
	desktop: { width: 1440, height: 900 }
};
const CITIES = { boston: 'Boston', nyc: 'New York' };
let failed = false;
const fail = (msg) => {
	failed = true;
	console.log(`FAILED ${msg}`);
};
const ok = (msg) => console.log(`ok ${msg}`);

const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
for (const [city, name] of Object.entries(CITIES).filter(([c]) => !process.env.CITY || c === process.env.CITY)) {
	const ctx = await b.newContext({ viewport: SIZES.phone, deviceScaleFactor: 2 });
	const p = await ctx.newPage();
	p.on('pageerror', (e) => fail(`${city}: page error ${e.message}`));
	await p.goto(`${BASE}/`);
	await p.evaluate((c) => (localStorage.setItem('bx.city', c), localStorage.setItem('bx.theme', 'day')), city);
	await p.reload();
	await p.getByRole('link', { name: 'Open the office' }).first().click();
	await p.getByRole('button', { name: new RegExp(`Open the office in ${name}`) }).click();
	await p.getByRole('group', { name: 'Rooms' }).waitFor({ timeout: 30_000 });
	await p.waitForTimeout(2500);
	// A job under way, so the dock has something to show.
	await p.goto(`${BASE}/#/jobs`);
	await p.locator('.job .row').first().click({ timeout: 15_000 }).catch(() => {});
	await p.waitForTimeout(1500);
	await p
		.getByRole('button', { name: /^Take it/ })
		.click({ timeout: 5000 })
		.then(() => ok(`${city}: took a job`))
		.catch(() => console.log(`note ${city}: no job taken`));
	await p.waitForTimeout(800);

	const sideways = async (label) => {
		const w = await p.evaluate(() => {
			const s = document.querySelector('.scroll');
			return { doc: document.documentElement.scrollWidth - innerWidth, frame: s ? s.scrollWidth - s.clientWidth : 0 };
		});
		if (w.doc > 0 || w.frame > 0) fail(`${label}: scrolls sideways (${w.doc}, ${w.frame} px)`);
	};
	const shot = async (label) => {
		if (SHOTS) await p.screenshot({ path: `${SHOTS}/${label}.png` });
	};
	for (const [size, vp] of Object.entries(SIZES)) {
		const at = `${city} ${size}`;
		await p.setViewportSize(vp);
		await p.goto(`${BASE}/#/`);
		const rooms = p.getByRole('group', { name: 'Rooms' });
		await rooms.waitFor({ timeout: 15_000 });
		await p.waitForTimeout(600);
		await sideways(`${at} building`);
		const small = await p.evaluate(() =>
			[...document.querySelectorAll('[data-room]')].map((r) => r.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length
		);
		if (small) fail(`${at}: ${small} rooms under 44 px`);
		await shot(`${city}-${size}-building`);
		ok(`${at} building`);

		// A finished room: the counting house, as a sheet (docked on a wide screen).
		await p.getByRole('button', { name: /^Counting house/ }).click();
		const sheet = p.locator('dialog.sheet[open]');
		await sheet.waitFor({ timeout: 5000 });
		if (!(await p.evaluate(() => location.hash.includes('room=counting')))) fail(`${at}: the room's address isn't in the URL`);
		const docked = await sheet.evaluate((d) => d.classList.contains('docked'));
		if ((vp.width >= 1000 && vp.width > vp.height) !== docked) fail(`${at}: docked ${docked}`);
		await sideways(`${at} room`);
		await p.waitForTimeout(300);
		await shot(`${city}-${size}-room`);
		// Docked, the building stays live: another room opens in the same panel.
		if (docked) {
			await p.getByRole('button', { name: /^Trophy case/ }).click();
			await p.waitForTimeout(300);
			if (!(await p.evaluate(() => location.hash.includes('room=trophy')))) fail(`${at}: switching rooms while docked`);
		}
		await p.keyboard.press('Escape');
		await p.waitForTimeout(300);
		if (await sheet.count()) fail(`${at}: Escape didn't close the room`);
		if (await p.evaluate(() => location.hash !== '#/')) fail(`${at}: closing the room left ${await p.evaluate(() => location.hash)}`);
		ok(`${at} room`);

		// An unfinished room: what it needs.
		const unf = p.locator('[data-room].unf').first();
		if (await unf.count()) {
			const label = await unf.innerText();
			if (!/unfinished/.test(label)) fail(`${at}: an unfinished room reads "${label}"`);
			await unf.click();
			await sheet.waitFor({ timeout: 5000 });
			await p.getByText('Opens with').waitFor({ timeout: 3000 }).catch(() => fail(`${at}: the unfinished room's sheet`));
			await shot(`${city}-${size}-unfinished`);
			await p.keyboard.press('Escape');
			await p.waitForTimeout(300);
			ok(`${at} unfinished room`);
		}

		for (const [path, label] of [
			['#/jobs', 'jobs'],
			['#/on-the-way', 'on-the-way']
		]) {
			await p.goto(`${BASE}/${path}`);
			await p.getByRole('link', { name: 'Back to the office' }).waitFor({ timeout: 10_000 });
			await p.waitForTimeout(1200);
			await sideways(`${at} ${label}`);
			await shot(`${city}-${size}-${label}`);
			ok(`${at} ${label}`);
		}
	}

	// The old addresses land on the Network tab's views; a room's address opens it over the building.
	await p.setViewportSize(SIZES.phone);
	for (const v of ['board', 'timetable', 'almanac']) {
		await p.goto(`${BASE}/#/${v}`);
		await p.waitForTimeout(800);
		const tab = await p.locator('nav.tabs a[aria-current="page"]').innerText();
		const view = await p.locator('nav.views a[aria-current="page"]').innerText();
		if (tab !== 'Network' || view.toLowerCase() !== v) fail(`${city} #/${v}: tab ${tab}, view ${view}`);
		else ok(`${city} #/${v}`);
	}
	await p.goto(`${BASE}/#/express`);
	await p.waitForTimeout(800);
	if (!(await p.getByRole('group', { name: 'Rooms' }).count())) fail(`${city} #/express`);
	await p.goto(`${BASE}/#/?room=porters`);
	await p.locator('dialog.sheet[open]').waitFor({ timeout: 8000 }).catch(() => fail(`${city}: #/?room=porters didn't open the room`));
	await p.keyboard.press('Escape');
	await p.waitForTimeout(400);
	// The arrow keys: from the front counter, up a floor and along it.
	await p.locator('[data-room="counter"]').focus();
	await p.keyboard.press('ArrowUp');
	const up = await p.evaluate(() => document.activeElement?.getAttribute('data-room'));
	await p.keyboard.press('ArrowRight');
	const right = await p.evaluate(() => document.activeElement?.getAttribute('data-room'));
	if (up !== 'porters' || right !== 'hoist') fail(`${city}: arrows went ${up}, ${right}`);
	else ok(`${city} arrow keys`);
	await ctx.close();
}
await b.close();
process.exit(failed ? 1 : 0);
