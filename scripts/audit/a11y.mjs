// Accessibility check with axe-core across the app's pages, both themes, both cities, and the Office: the
// building and its list, a room (the counting house, the telegraph) and an unfinished one, Jobs with a job open, and On the way; and each city's
// building at each of its three stages, by day and at dusk, with the next move's sheet.
// Fails on any serious or critical finding, the viewport's zoom included: pinch zoom stays on.
//
//   BASE=http://localhost:4173 node scripts/audit/a11y.mjs
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { DRAWN, playLocally, stageStates, TIMES } from './stages.mjs';

const BASE = (process.env.BASE ?? 'http://localhost:4173').replace(/\/$/, '');
const axe = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const CITIES = {
	boston: { name: 'Boston', pages: ['#/network', '#/board', '#/passport', '#/almanac', '#/timetable', '#/station/place-pktrm', '#/line/Red', '#/settings', '#/privacy'] },
	nyc: { name: 'New York', pages: ['#/network', '#/board', '#/passport', '#/almanac', '#/timetable', '#/station/nyc:631', '#/line/nyc:4', '#/settings', '#/privacy'] }
};
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let failed = false;
const check = async (p, label) => {
	// A certificate that came up meanwhile (live trains move the company's cargo) is closed first: it fades in, and
	// measured halfway its colours read faint.
	for (let i = 0; i < 8 && (await p.locator('dialog.fanfare[open]').count()); i++) {
		await p.keyboard.press('Escape');
		await p.waitForTimeout(400);
	}
	await p.addScriptTag({ content: axe });
	const found = await p.evaluate(async () =>
		(await axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => ({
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
		// The building comes once the server has opened the company: if it hasn't (the server slow or out of
		// reach), the Office can't be checked this time, which is no fault of the pages.
		const opened = await p
			.getByRole('group', { name: 'Rooms' })
			.waitFor({ timeout: 30_000 })
			.then(() => true)
			.catch(() => false);
		if (!opened) console.log(`note ${city} ${theme}: the company didn't open in time, so the Office went unchecked`);
		const at = async (hash, label, then) => {
			await p.goto('about:blank');
			await p.goto(`${BASE}/${hash}`);
			await p.waitForTimeout(1500);
			if (then) await then();
			await check(p, `${city} ${theme} ${label}`);
		};
		if (opened) {
			await check(p, `${city} ${theme} office, the building`);
			await p.getByRole('button', { name: 'List', exact: true }).click();
			await p.waitForTimeout(300);
			await check(p, `${city} ${theme} office, the list of rooms`);
			await p.getByRole('button', { name: 'List', exact: true }).click();
			await at('#/?room=counting', 'office, a room');
			await at('#/?room=telegraph', 'office, the telegraph room');
			await at('#/', 'office, an unfinished room', async () => {
				await p.locator('[data-room].unf').first().click();
				await p.waitForTimeout(500);
			});
			await at('#/jobs', 'jobs, a job open', async () => {
				await p.locator('.job .row').first().click().catch(() => {});
				await p.waitForTimeout(800);
			});
			for (const v of ['Contracts', 'Carry it'])
				await at('#/jobs', `jobs, ${v}`, async () => {
					await p.getByRole('tab', { name: new RegExp(`^${v}`) }).click();
					await p.waitForTimeout(500);
				});
			await p.getByRole('tab', { name: /^Board/ }).click();
			await at('#/on-the-way', 'on the way');
			// The room docked beside the building on a wide screen.
			await p.setViewportSize({ width: 1440, height: 900 });
			await at('#/?room=porters', 'office, a room docked (desktop)');
			await p.setViewportSize({ width: 390, height: 800 });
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
// Each city's three buildings, by day and at dusk, in both themes.
for (const city of Object.keys(DRAWN).filter((c) => !process.env.CITY || c === process.env.CITY)) {
	for (const [time, now] of Object.entries(TIMES)) {
		const states = stageStates(now, city);
		for (const theme of ['day', 'night'])
			for (const stage of [1, 2, 3]) {
				const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
				await ctx.clock.setFixedTime(new Date(now));
				const p = await ctx.newPage();
				await playLocally(p, BASE, states[stage], theme);
				await check(p, `${city} stage ${stage} ${time} ${theme} building`);
				{
					await p.locator('button.move').click();
					await p.waitForTimeout(600);
					await check(p, `${city} stage ${stage} ${time} ${theme} ${stage < 3 ? 'the next move' : 'the showpieces'}`);
				}
				if (stage > 1) {
					// The map room, with a branch opened and an agency's room looked at.
					await p.goto('about:blank');
					await p.goto(`${BASE}/#/?room=maproom`);
					await p.locator('.branches .row').last().click();
					await p.locator('.branches .pick').first().click();
					await p.waitForTimeout(600);
					await check(p, `${city} stage ${stage} ${time} ${theme} a branch`);
				}
				await ctx.close();
			}
	}
}
await b.close();
process.exit(failed ? 1 : 0);
