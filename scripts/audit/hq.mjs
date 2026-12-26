// The Office's building at phone, tablet and desktop sizes: open the building, a room, an unfinished room, Jobs
// and On the way, for each city; check nothing scrolls sideways, rooms keep 44 px targets, the old addresses
// still land and the arrow keys move between rooms. Then each city's building (Boston's, New York's) at each of
// its three stages, by day and at dusk, played locally (stages.mjs): every room of the stage drawn and reachable,
// the list naming every room, the next move's sheet and the move downtown on offer. Screenshots go to SHOTS when it
// is set.
//
//   BASE=http://localhost:4173 SHOTS=/tmp/shots node scripts/audit/hq.mjs
import { chromium } from 'playwright';
import { DRAWN, frames, playLocally, stageStates, TIMES } from './stages.mjs';

// Every room's id, from the registry the building is drawn from.
const ROOM_IDS = Object.values((await import('../../src/lib/game/hq/rooms.ts')).ROOM).filter((r) => !r.screen).map((r) => r.id);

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
	// A new company is in its first building: the keys follow that building's frame.
	const f = frames.frameFor({ id: city }, 1);
	const wantUp = frames.step(f, 'counter', 'ArrowUp');
	const wantRight = frames.step(f, wantUp, 'ArrowRight');
	if (up !== wantUp || right !== wantRight) fail(`${city}: arrows went ${up}, ${right} (not ${wantUp}, ${wantRight})`);
	else ok(`${city} arrow keys`);
	await ctx.close();
}

// Each city's three buildings, by day and at dusk.
for (const city of Object.keys(DRAWN).filter((c) => !process.env.CITY || c === process.env.CITY)) {
	for (const [time, now] of Object.entries(TIMES)) {
		const states = stageStates(now, city);
		for (const stage of [1, 2, 3]) {
			const ctx = await b.newContext({ viewport: SIZES.phone, deviceScaleFactor: 2 });
			await ctx.clock.setFixedTime(new Date(now));
			const p = await ctx.newPage();
			p.on('pageerror', (e) => fail(`${city} stage ${stage} ${time}: page error ${e.message}`));
			await playLocally(p, BASE, states[stage]);
			const frame = frames.frameFor({ id: city }, stage);
			const want = frames.roomsOf(frame);
			for (const [size, vp] of Object.entries(SIZES)) {
				const at = `${city} stage ${stage} ${time} ${size}`;
				await p.setViewportSize(vp);
				await p.waitForTimeout(500);
				const got = await p.evaluate(() => [...document.querySelectorAll('[data-room]')].map((r) => r.getAttribute('data-room')));
				if (got.length !== want.length || want.some((id) => !got.includes(id))) fail(`${at}: rooms drawn ${got.join(',')}`);
				const small = await p.evaluate(() =>
					[...document.querySelectorAll('[data-room], button.move')].map((r) => r.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length
				);
				if (small) fail(`${at}: ${small} targets under 44 px`);
				// Every room on paper (Inked.svelte), its clean drawing out of sight.
				await p
					.waitForFunction(() => [...document.querySelectorAll('[data-room]')].every((r) => r.querySelector('.paper svg') && r.querySelector('[data-clean]')), null, { timeout: 4000 })
					.catch(() => fail(`${at}: a room is not inked`));
				const dusk = await p.evaluate(() => document.querySelector('.building')?.classList.contains('dusk'));
				if (dusk !== (time === 'dusk')) fail(`${at}: dusk is ${dusk}`);
				const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
				if (w > 0) fail(`${at}: scrolls sideways (${w} px)`);
				if (SHOTS) await p.screenshot({ path: `${SHOTS}/${city}-stage${stage}-${size}-${time}.png` });
				ok(at);
			}
			await p.setViewportSize(SIZES.phone);
			// The roof opens the next move; downtown, the showpieces.
			const move = p.locator('button.move');
			if ((await move.count()) !== 1) fail(`${city} stage ${stage}: the roof's button`);
			if (stage === 3 && time === 'day') {
				await move.click();
				await p.locator('dialog.sheet[open] .pieces li').first().waitFor({ timeout: 5000 });
				if (!(await p.evaluate(() => location.hash.includes('room=pieces')))) fail(`${city} stage 3: the showpieces' address`);
				if ((await p.locator('.pieces li').count()) !== 15) fail(`${city} stage 3: not every showpiece is listed`);
				await p.waitForTimeout(400);
				if (SHOTS) await p.screenshot({ path: `${SHOTS}/${city}-stage3-phone-pieces.png` });
				await p.keyboard.press('Escape');
				await p.waitForTimeout(300);
				ok(`${city} stage 3 the showpieces`);
			}
			if (stage < 3 && time === 'day') {
				await move.click();
				const sheet = p.locator('dialog.sheet[open]');
				await sheet.waitFor({ timeout: 5000 });
				if (!(await p.evaluate(() => location.hash.includes('room=move')))) fail(`${city} stage ${stage}: the move's address`);
				if (stage === 2) {
					const buy = p.getByRole('button', { name: /^Move downtown for \$/ });
					if (!(await buy.isEnabled().catch(() => false))) fail(`${city} stage 2: the move downtown is not on offer`);
				}
				await p.waitForTimeout(400);
				if (SHOTS) await p.screenshot({ path: `${SHOTS}/${city}-stage${stage}-phone-move.png` });
				await p.keyboard.press('Escape');
				await p.waitForTimeout(300);
				ok(`${city} stage ${stage} the next move`);
			}
			if (time === 'day') {
				// A finished room and an unfinished one, as sheets with their drawing.
				await p.locator('[data-room="porters"]').click();
				await p.locator('dialog.sheet[open] .drawn').waitFor({ timeout: 5000 }).catch(() => fail(`${city} stage ${stage}: the room's drawing in its sheet`));
				await p.waitForTimeout(300);
				if (SHOTS) await p.screenshot({ path: `${SHOTS}/${city}-stage${stage}-phone-room.png` });
				await p.keyboard.press('Escape');
				await p.waitForTimeout(300);
				const unf = p.locator('[data-room].unf').first();
				if (await unf.count()) {
					await unf.click();
					await p.getByText('Opens with').waitFor({ timeout: 3000 }).catch(() => fail(`${city} stage ${stage}: the unfinished room's sheet`));
					await p.waitForTimeout(300);
					if (SHOTS) await p.screenshot({ path: `${SHOTS}/${city}-stage${stage}-phone-unfinished.png` });
					await p.keyboard.press('Escape');
					await p.waitForTimeout(300);
				}
				// Every room opens from its own address, with this company's real contents in it.
				const shut = [];
				await p.waitForFunction(() => !location.hash.includes('room='), null, { timeout: 4000 }).catch(() => {});
				await p.waitForTimeout(150);
				for (const id of ROOM_IDS) {
					await p.evaluate((h) => (location.hash = h), `#/?room=${id}`);
					await p.locator('dialog.sheet[open] > .bar').waitFor({ timeout: 4000 }).catch(() => shut.push(id));
					if (await p.getByText('Something broke').count()) {
						shut.push(`${id} broke the page`);
						break;
					}
					await p.keyboard.press('Escape');
					// Closed, and its own address gone, before the next one is asked for.
					await p.waitForFunction(() => !document.querySelector('dialog.sheet[open]') && !location.hash.includes('room='), null, { timeout: 4000 }).catch(() => shut.push(`${id} didn't close`));
					await p.waitForTimeout(150);
				}
				if (shut.length) fail(`${city} stage ${stage}: rooms that didn't open: ${shut.join(', ')}`);
				else ok(`${city} stage ${stage} every room opens`);
				// The list names every room, whatever the stage.
				await p.getByRole('button', { name: 'List', exact: true }).click();
				await p.waitForTimeout(300);
				const items = await p.locator('.room-list .item').allInnerTexts();
				const rooms = items.filter((t) => !/^(A building of your own|Headquarters downtown|Showpieces)/.test(t)).length;
				if (rooms !== 15) fail(`${city} stage ${stage}: the list names ${rooms} rooms`);
				if (items.length - rooms !== 1 || (stage === 3) !== items.some((t) => t.startsWith('Showpieces'))) fail(`${city} stage ${stage}: the list's last entry (the move, or the showpieces)`);
				await p.getByRole('button', { name: 'List', exact: true }).click();
				ok(`${city} stage ${stage} rooms, list`);
				// The keys follow this stage's frame.
				await p.locator('[data-room="counter"]').focus();
				await p.keyboard.press('ArrowUp');
				const up = await p.evaluate(() => document.activeElement?.getAttribute('data-room'));
				if (up !== frames.step(frame, 'counter', 'ArrowUp')) fail(`${city} stage ${stage}: ArrowUp went to ${up}`);
			}
			await ctx.close();
		}
	}
}
await b.close();
process.exit(failed ? 1 : 0);
