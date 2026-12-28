// Opens every line page of one city in a real browser and checks the map draws it: the line's own track is
// there and in view, its stations are on the map, the strip below lists them, and nothing throws.
// Saves a screenshot of each page's map for a person to look over.
//
//   CITY=boston BASE=http://localhost:4173 node scripts/audit/pages.mjs
//
// The list of lines comes from the app's own timetable page, so it is whatever the app lists.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const CITY = process.env.CITY ?? 'boston';
const BASE = (process.env.BASE ?? 'http://localhost:4173').replace(/\/$/, '');
const OUT = process.env.OUT ?? `audit-shots/${CITY}`;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 400, height: 860 } });
await page.addInitScript((c) => localStorage.setItem('bx.city', c), CITY);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

// Past the welcome page, then found a company in the city being checked.
const NAMES = { boston: 'Boston', nyc: 'New York' };
await page.goto(`${BASE}/`);
await page.waitForTimeout(1500);
await page.getByRole('link', { name: 'Open the office' }).first().click({ timeout: 4000 }).catch(() => {});
await page.getByText(`Open the office in ${NAMES[CITY] ?? CITY}`).click({ timeout: 30_000 });
await page.waitForTimeout(1500);
await page.goto(`${BASE}/#/timetable`);
await page.waitForSelector('a[href^="#/line/"]', { timeout: 60_000 });
await page.waitForTimeout(2000);
const ids = [...new Set(await page.$$eval('a[href^="#/line/"]', (as) => as.map((a) => decodeURIComponent(a.getAttribute('href').slice('#/line/'.length)))))];

const bad = [];
for (const id of ids) {
	const before = errors.length;
	await page.goto(`${BASE}/#/line/${encodeURIComponent(id)}`);
	await page.waitForSelector('main h1', { timeout: 10_000 }).catch(() => {});
	await page.waitForTimeout(500);
	const r = await page.evaluate(() => {
		const svg = document.querySelector('.wrap svg');
		const vb = svg?.getAttribute('viewBox')?.split(' ').map(Number);
		// The page's own line is drawn at full strength; every other line is faded.
		const own = [...document.querySelectorAll('.wrap svg path.line')].filter((x) => {
			const o = x.getAttribute('stroke-opacity');
			return o === null || o === '1';
		});
		const inView = own.some((p) => {
			const b = p.getBBox();
			return vb && b.x < vb[0] + vb[2] && b.x + b.width > vb[0] && b.y < vb[1] + vb[3] && b.y + b.height > vb[1];
		});
		return {
			h1: document.querySelector('main h1')?.textContent ?? null,
			own: own.length,
			inView,
			rows: new Set([...document.querySelectorAll('.strip a.name')].map((a) => a.getAttribute('href'))).size,
			missing: [...new Set([...document.querySelectorAll('.strip a.name')].map((a) => a.getAttribute('href').replace('#/station/', '')))].filter(
				(id) => !document.querySelector(`.wrap svg g.stn[data-station="${CSS.escape(id)}"]:not([opacity])`)
			)
		};
	});
	const problems = [];
	if (r.h1 === null || r.h1 === 'Unknown line') problems.push('page did not open');
	if (!r.own) problems.push('no track drawn');
	else if (!r.inView) problems.push('track out of view');
	if (!r.rows) problems.push('no stations in the strip');
	if (r.missing.length) problems.push(`${r.missing.length} of ${r.rows} stations missing from the map (${r.missing.slice(0, 4).join(', ')})`);
	if (errors.length > before) problems.push(`errors: ${errors.slice(before).join('; ')}`);
	if (problems.length) bad.push(`${id} (${r.h1}): ${problems.join(', ')}`);
	await page.screenshot({ path: `${OUT}/${id.replace(/[^\w-]+/g, '_')}.png`, clip: { x: 0, y: 0, width: 400, height: 420 } });
}

console.log(`${CITY}: ${ids.length} line pages checked; ${bad.length} problems`);
for (const b of bad) console.log(`  ${b}`);
await browser.close();
if (bad.length) process.exitCode = 1;
