// After a deploy: the live site as a player meets it. Waits for the site (EXPECT) or the server (EXPECT_SERVER)
// to report the commit just deployed, reads the server's health, then in a browser, for each city: the Board shows
// live lines and trains and the Alerts count, the Almanac shows its figures; and the Office opens with a company
// played on this device alone (stages.mjs, nothing sent to the server) and survives a change of city. Any error on
// the page fails it. And the front page's way-bill shows a live train while the trains run. It only reads: every request but a GET is stopped before it leaves the browser.
//
//   BASE=https://standclear.org SERVER=https://boston-express.fonur.workers.dev EXPECT=abc1234 node scripts/audit/live.mjs
import { chromium } from 'playwright';
import { playLocally, stageStates } from './stages.mjs';

const BASE = (process.env.BASE || 'https://standclear.org').replace(/\/$/, '');
const SERVER = (process.env.SERVER || 'https://boston-express.fonur.workers.dev').replace(/\/$/, '');
const SHOTS = process.env.SHOTS;
const WAIT_MS = Number(process.env.WAIT_MIN ?? 15) * 60_000;
const CITIES = { boston: 'Boston', nyc: 'New York' };

let failed = false;
const fail = (msg) => ((failed = true), console.log(`FAILED ${msg}`));
const ok = (msg) => console.log(`ok ${msg}`);
const note = (msg) => console.log(`note ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(url) {
	const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store' });
	if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
	return res.json();
}

/** Polls until `read` gives `want`, for up to WAIT_MS. */
async function waitFor(label, read, want) {
	const until = Date.now() + WAIT_MS;
	let got;
	for (;;) {
		got = await read().catch((e) => `(${e.message})`);
		if (got === want) return ok(`${label} reports ${want}`);
		if (Date.now() > until) return fail(`${label} still reports ${got}, not ${want}, after ${WAIT_MS / 60_000} min`);
		await sleep(20_000);
	}
}

// ---- what was deployed ----
if (process.env.EXPECT) await waitFor('site', async () => (await json(`${BASE}/_app/version.json`)).version, process.env.EXPECT);
if (process.env.EXPECT_SERVER) await waitFor('server', async () => (await json(`${SERVER}/health`)).build, process.env.EXPECT_SERVER);

// ---- the server ----
try {
	const h = await json(`${SERVER}/health`);
	ok(`server build ${h.build}`);
	if (!(h.vehicles > 0)) fail(`server: no Boston vehicles (${h.vehicles})`);
	if (h.nyc && !(h.nyc.vehicles > 0)) fail(`server: no New York vehicles (${h.nyc.vehicles})`);
	if (h.dataError) fail(`server: data error ${h.dataError}`);
	if (h.writes?.failed) fail(`server: ${h.writes.failed} failed writes (${h.writes.lastError})`);
	if (h.lastError) note(`server: last error ${h.lastError}`);
	if (h.stats?.error) note(`server: stats error ${h.stats.error}`);
} catch (e) {
	fail(`server health: ${e.message}`);
}

// ---- the site, in a browser ----
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route('**/*', (route) => {
	const m = route.request().method();
	if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
	const path = new URL(route.request().url()).pathname;
	// Cloudflare's own page analytics aside, nothing should try.
	if (!path.startsWith('/cdn-cgi/')) note(`stopped a ${m} to ${path}`);
	return route.abort();
});
const page = await ctx.newPage();
page.on('pageerror', (e) => fail(`page error at ${page.url()}: ${e.message}`));
const shot = async (label) => {
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/live-${label}.png` }).catch(() => {});
};
/** Waits up to `ms` for `count()` to reach `n`. */
async function reaches(count, n, ms) {
	const until = Date.now() + ms;
	let c = 0;
	while ((c = await count()) < n && Date.now() < until) await sleep(1000);
	return c;
}

// The Office first: a company played on this device alone, its building, then a change of city.
try {
	const now = Date.now();
	await playLocally(page, BASE, stageStates(now)[3]);
	ok('boston: the Office opens');
	await shot('office-boston');
	await page.locator('header select').first().selectOption('nyc');
	await page.getByRole('group', { name: 'Rooms' }).waitFor({ timeout: 30_000 });
	await page.waitForTimeout(1500);
	if (await page.getByText('Something broke').count()) fail('nyc: "Something broke" after the change of city');
	else ok('nyc: the Office opens after the change of city');
	await shot('office-nyc');
} catch (e) {
	fail(`the Office: ${e.message.split('\n')[0]}`);
	await shot('office-failed');
}

// The Board and the Almanac, city by city, with that company still on the device (the first screen asks for one).
for (const city of Object.keys(CITIES)) {
	await page.evaluate((c) => {
		localStorage.setItem('bx.city', c);
		localStorage.setItem('bx.cheered', String(Number.MAX_SAFE_INTEGER));
	}, city);

	// The Board: each line's health (only shown with live data), trains on the map, the Alerts count.
	await page.goto('about:blank');
	await page.goto(`${BASE}/#/board`);
	const lines = await reaches(() => page.locator('b[class*="health-"]').count(), 1, 90_000);
	if (lines) ok(`${city}: the Board shows ${lines} lines live`);
	else fail(`${city}: the Board shows no live lines${(await page.locator('.nodata').count()) ? ' ("No live data")' : ''}`);
	const trains = await reaches(() => page.locator('svg .train').count(), 1, 30_000);
	if (trains) ok(`${city}: ${trains} trains on the map`);
	else fail(`${city}: no trains on the map`);
	const alerts = await page.getByRole('tab', { name: /^Alerts/ }).textContent().catch(() => '');
	if (/\d/.test(alerts ?? '')) ok(`${city}: alerts counted (${alerts?.replace(/\D+/g, '')})`);
	else fail(`${city}: the Alerts tab has no count`);
	await shot(`${city}-board`);

	// The Almanac: its figures.
	await page.goto(`${BASE}/#/almanac`);
	const figures = await reaches(() => page.locator('main .num').count(), 3, 45_000);
	if (figures >= 3) ok(`${city}: the Almanac shows ${figures} figures`);
	else fail(`${city}: the Almanac shows ${figures} figures`);
	await shot(`${city}-almanac`);
}

// The front page's way-bill: a real train while the trains run (it reads the server's live feed itself).
{
	await page.goto(`${BASE}/welcome/`);
	const bill = async () => (await page.locator('#b-note').textContent().catch(() => '')) ?? '';
	const until = Date.now() + 30_000;
	while (!/real train|asleep/i.test(await bill()) && Date.now() < until) await sleep(1000);
	const text = (await bill()).trim();
	const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
	if (/real train/i.test(text)) ok(`the front page shows a live train (${(await page.locator('#b-count').textContent())?.trim()})`);
	else if (hour >= 6 && hour < 23) fail(`the front page shows no live train at ${hour}:00 in Boston: "${text}"`);
	else note(`the front page: "${text}" (night in Boston)`);
	const rooms = await page.locator('.home svg').count();
	if (rooms > 10) ok('the front page has its pictures');
	else fail('the front page was built without its pictures (scripts/welcome/art.mjs)');
	await shot('welcome');
}

await browser.close();
if (failed) {
	console.log('The live site has a problem (above).');
	process.exit(1);
}
console.log('The live site is working.');
