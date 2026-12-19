// Accessibility check with axe-core across the app's pages, both themes, both cities, and the office's tabs
// with a job open. Fails on any serious or critical finding. The viewport's no-zoom is a choice (the app
// should feel like an app), so that one rule is off.
//
//   BASE=http://localhost:4173 node scripts/audit/a11y.mjs
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const BASE = (process.env.BASE ?? 'http://localhost:4173').replace(/\/$/, '');
const axe = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const CITIES = {
	boston: { name: 'Boston', pages: ['#/board', '#/passport', '#/almanac', '#/timetable', '#/station/place-pktrm', '#/line/Red', '#/settings'] },
	nyc: { name: 'New York', pages: ['#/board', '#/passport', '#/almanac', '#/timetable', '#/station/nyc:631', '#/line/nyc:4', '#/settings'] }
};
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let failed = false;
const check = async (p, label) => {
	await p.addScriptTag({ content: axe });
	const found = await p.evaluate(async () =>
		(await axe.run(document, { resultTypes: ['violations'], rules: { 'meta-viewport': { enabled: false } } })).violations.map((v) => ({
			id: v.id,
			impact: v.impact,
			where: v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')}: ${(n.failureSummary ?? '').split('\n')[1]?.trim()}`)
		}))
	);
	for (const v of found) {
		const bad = v.impact === 'serious' || v.impact === 'critical';
		if (bad) failed = true;
		console.log(`${bad ? 'FAILED' : 'note'} ${label}: ${v.id} (${v.impact})\n    ${v.where.join('\n    ')}`);
	}
	if (!found.length) console.log(`ok ${label}`);
};
for (const [city, { name, pages }] of Object.entries(CITIES).filter(([c]) => !process.env.CITY || c === process.env.CITY)) {
	for (const theme of ['day', 'night']) {
		const p = await b.newPage({ viewport: { width: 390, height: 800 } });
		await p.goto(`${BASE}/`);
		await p.evaluate(([c, t]) => (localStorage.setItem('bx.city', c), localStorage.setItem('bx.theme', t)), [city, theme]);
		await p.reload();
		await p.getByRole('link', { name: 'Open the office' }).first().click();
		await p.getByRole('button', { name: new RegExp(`Open the office in ${name}`) }).click();
		await p.waitForTimeout(2500);
		// The office's tabs come once the server has opened the company: if it hasn't (the server slow or out
		// of reach), the office can't be checked this time, which is no fault of the pages.
		const opened = await p
			.getByRole('tablist', { name: 'Express office' })
			.waitFor({ timeout: 30_000 })
			.then(() => true)
			.catch(() => false);
		await p.locator('.job').first().click().catch(() => {});
		await p.waitForTimeout(800);
		await check(p, `${city} ${theme} office, a job open`);
		// The job sheet is a modal: close it before reaching for the tabs behind it.
		await p.keyboard.press('Escape');
		await p.waitForTimeout(300);
		if (!opened) console.log(`note ${city} ${theme}: the company didn't open in time, so the office's tabs went unchecked`);
		for (const t of opened ? ['In transit', 'Company', 'Ledger'] : []) {
			// Whatever is still open over the office (the job sheet, a notice) is closed first; if the tab still
			// can't be reached, say what was in the way.
			// And back to the top, where the tabs aren't under the bar that sticks to the top once scrolled.
			await p.evaluate(() => {
				document.querySelectorAll('dialog[open]').forEach((d) => d.close());
				document.querySelectorAll('.scroll').forEach((el) => el.scrollTo(0, 0));
				window.scrollTo(0, 0);
			});
			await p.getByRole('tab', { name: new RegExp(t) }).click({ timeout: 10_000 }).catch(async (e) => {
				const open = await p.evaluate(() => [...document.querySelectorAll('dialog[open], [role=dialog]')].map((d) => `${d.tagName} ${d.className} ${(d.textContent ?? '').slice(0, 60).replace(/\s+/g, ' ')}`));
				await p.screenshot({ path: `audit-shots/a11y-${city}-${theme}-${t.replace(/\s+/g, '-')}.png` }).catch(() => {});
				throw new Error(`${city} ${theme}: couldn't reach the ${t} tab (open: ${open.join(' | ') || 'nothing'}): ${e.message.split('\n').slice(0, 8).join(' / ')}`);
			});
			await p.waitForTimeout(600);
			await check(p, `${city} ${theme} office, ${t}`);
		}
		for (const path of pages) {
			await p.goto('about:blank');
			await p.goto(`${BASE}/${path}`);
			await p.waitForTimeout(2500);
			await check(p, `${city} ${theme} ${path}`);
		}
		await p.close();
	}
}
await b.close();
process.exit(failed ? 1 : 0);
