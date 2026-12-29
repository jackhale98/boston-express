// Checks in and stamps the ticket book at a few stations in each city, in Chrome and in Safari's engine (WebKit),
// and reports anything that throws: the stamp is where an iPhone has shown the error page.
//
//   BASE=http://localhost:4173 [ONLY=chromium] node scripts/audit/stamp.mjs
import { chromium, webkit } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = (process.env.BASE ?? 'http://localhost:4173').replace(/\/$/, '');
mkdirSync('audit-shots/stamps', { recursive: true });
const SPOTS = {
	boston: [
		['Haymarket', 42.363, -71.0583],
		['Roxbury Crossing', 42.3314, -71.0954],
		['Park Street', 42.3564, -71.0624],
		['Long Wharf', 42.3602, -71.0498]
	],
	nyc: [
		['Times Sq', 40.7559, -73.9871],
		['Atlantic Av', 40.6843, -73.9773],
		['Wall St Pier 11', 40.7032, -74.0067]
	]
};
const NAMES = { boston: 'Boston', nyc: 'New York' };

let failed = false;
for (const [label, engine, city] of [
	['chromium', chromium, 'boston'],
	['webkit', webkit, 'boston'],
	['chromium', chromium, 'nyc'],
	['webkit', webkit, 'nyc']
]) {
	if (process.env.ONLY && process.env.ONLY !== label) continue;
	const browser = await engine.launch();
	const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, permissions: ['geolocation'], geolocation: { latitude: 42.363, longitude: -71.0583, accuracy: 30 } });
	const page = await ctx.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(`${e.message}\n${(e.stack ?? '').split('\n').slice(0, 6).join('\n')}`));
	page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|Access-Control|access control|CORS/.test(m.text()) && errors.push(`console: ${m.text()}`));
	await page.addInitScript((c) => localStorage.setItem('bx.city', c), city);
	await page.goto(`${BASE}/`);
	await page.waitForTimeout(1500);
	await page.getByRole('link', { name: 'Open the office' }).first().click({ timeout: 4000 }).catch(() => {});
	await page.getByText(`Open the office in ${NAMES[city]}`).click({ timeout: 60_000 });
	await page.waitForTimeout(2000);
	await page.goto(`${BASE}/#/passport`);
	await page.waitForSelector('h1', { timeout: 30_000 });
	for (const [name, lat, lon] of SPOTS[city]) {
		const before = errors.length;
		await ctx.setGeolocation({ latitude: lat, longitude: lon, accuracy: 30 });
		await page.getByRole('button', { name: /Check in at this station|Not here/ }).first().click();
		const stamp = page.getByRole('button', { name: /^Stamp / });
		await stamp.waitFor({ timeout: 15_000 }).catch(() => {});
		const text = await page.locator('.checkin').innerText().catch(() => '');
		if (await stamp.count()) await stamp.click();
		await page.waitForTimeout(2500);
		const broke = await page.getByText('Something broke on this page').count();
		const detail = broke ? await page.locator('.detail, .where').allInnerTexts() : [];
		await page.screenshot({ path: `audit-shots/stamps/${label}-${city}-${name.replace(/ /g, '-')}.png` });
		const ok = !broke && errors.length === before;
		if (!ok) failed = true;
		console.log(`${label} ${city} ${name}: ${ok ? 'ok' : 'FAILED'} | ${text.replace(/\n+/g, ' / ').slice(0, 160)}`);
		for (const d of detail) console.log(`   page: ${d}`);
		for (const e of errors.slice(before)) console.log(`   ${e.replace(/\n/g, '\n   ')}`);
		// Close the stamp's card, or come back from the error page.
		if (broke) await page.goto(`${BASE}/#/passport`);
		else await page.keyboard.press('Escape');
		await page.waitForTimeout(800);
	}
	await browser.close();
}
process.exit(failed ? 1 : 0);
