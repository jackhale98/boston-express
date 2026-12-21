// Boston companies at each stage of the building, for the audits (hq.mjs, a11y.mjs): made with the game's own
// engine, then played locally in the browser (no server), so the drawing can be checked by day and at dusk.
//   1: the rented room (Heavy freight), 2: its own building with the move downtown offered (Mainline),
//   3: headquarters downtown (every charter).
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url).pathname;
const { newGame, settle, HQ_PRICE } = await import(`${root}src/lib/game/engine.ts`);
const { BOSTON } = await import(`${root}src/lib/game/city/boston.ts`);
const { withTier } = await import(`${root}src/lib/game/meta.ts`);
const { buildGraph, options } = await import(`${root}src/lib/game/routing.ts`);
const { dayOf } = await import(`${root}src/lib/game/engine/clock.ts`);
export const frames = await import(`${root}src/lib/game/hq/frames.ts`);

const net = JSON.parse(readFileSync(`${root}static/data/cities/boston/network.json`, 'utf8'));
const graph = buildGraph(net);
const MIN = 60_000;
const DAY = 86_400_000;
const JOBS = [
	['place-bbsta', 'place-knncl'],
	['place-dwnxg', 'place-harsq'],
	['place-north', 'place-sstat'],
	['place-pktrm', 'place-jfk'],
	['place-gover', 'place-aport'],
	['place-haecl', 'place-forhl']
];

function make(now, tier, o) {
	const ctx = (t) => ({ city: BOSTON, net, graph, now: t });
	let s = withTier(newGame(now - 30 * DAY, 'boston'), BOSTON, tier);
	s.cash = 60_000;
	Object.assign(s.upgrades, o.upgrades);
	for (const b of o.branches ?? []) s = settle(s, { type: 'open-branch', station: b }, ctx(now - 20 * DAY));
	JOBS.slice(0, o.jobs).forEach(([from, to], i) => {
		const t = now - (10 + i) * MIN;
		const day = dayOf(t, BOSTON.timezone);
		const opt = options(net, graph, from, to, { handlingMinutes: 4 });
		const c = { id: `${day}#audit${i}`, day, kind: 'parcels', goods: 'parcels', crates: 3, from, to, km: 4, bestMin: 20, windowMin: 60, rate: 1.6 };
		s = settle(s, { type: 'accept', contract: c, option: opt.find((x) => x.service === 'standard') ?? opt[0] }, ctx(t));
	});
	if (s.shipments.length > 2) s.shipments[1].stranded = 'Held by a signal problem';
	if (o.downtown) s = settle(s, { type: 'move' }, ctx(now - 2 * DAY));
	s.cash = o.cash;
	s.medals = Array.from({ length: o.medals ?? 0 }, (_, i) => ({ routeId: ['Red', 'Orange', 'Blue', 'Green-B'][i % 4], t: now - i * DAY }));
	s.milestones = Array.from({ length: o.records ?? 0 }, (_, i) => ({ id: ['first', 'ten', 'hundred', 'rush', 'rescue'][i % 5], t: now - i * DAY }));
	s.mail = Array.from({ length: o.mail ?? 0 }, (_, i) => ({ id: `m${i}`, from: 'place-sstat', to: 'place-bbsta', crates: 2, everyMin: 120, rate: 1.4, nextAt: now + 3600_000, runs: 3 }));
	s.clients = { transcript: { trust: 4, delivered: 20 }, tremont: { trust: 4, delivered: 12 } };
	return s;
}

/** The three companies, as of `now`. */
export function stageStates(now) {
	return {
		1: make(now, 1, { upgrades: { porters: 1, depot: 1 }, jobs: 2, cash: 640 }),
		2: make(now, 4, { upgrades: { porters: 4, depot: 3, telegraph: 2, hoist: 2, cold: 1, charters: 1 }, jobs: 4, cash: HQ_PRICE + 1_200, branches: ['place-dwnxg'] }),
		3: make(now, 8, {
			upgrades: { porters: 6, depot: 5, telegraph: 3, insurance: 2, wagons: 3, hoist: 3, cold: 3, charters: 2 },
			jobs: 6,
			cash: 18_450,
			branches: ['place-dwnxg', 'place-north'],
			downtown: true,
			mail: 3,
			medals: 4,
			records: 5
		})
	};
}

/** Noon and twenty to six on the shortest day, Boston time: day, and dusk with the lamps lit. */
export const TIMES = { day: Date.parse('2026-12-21T17:00:00Z'), dusk: Date.parse('2026-12-21T22:40:00Z') };

/** Play a company locally on this page (no server), at a fixed clock. */
const calmed = new WeakSet();
export async function playLocally(page, base, state, theme = 'day') {
	// With live trains the company's cargo moves on and can meet an objective mid-audit: its certificate is closed
	// whenever it comes up, before the next click.
	if (!calmed.has(page)) {
		calmed.add(page);
		await page.addLocatorHandler(page.locator('dialog.fanfare[open]'), async (d) => {
			for (let i = 0; i < 8 && (await d.isVisible()); i++) {
				await page.keyboard.press('Escape');
				await page.waitForTimeout(400);
			}
		});
	}
	await page.goto(`${base}/`);
	await page.evaluate(
		async ([s, t]) => {
			localStorage.setItem('bx.city', s.city);
			localStorage.setItem('bx.theme', t);
			localStorage.setItem('bx.sync', '0');
			// A bigger company loaded after a smaller one: its charters aren't news to cheer (Fanfare.svelte).
			localStorage.setItem('bx.cheered', String(Number.MAX_SAFE_INTEGER));
			await new Promise((done, fail) => {
				const r = indexedDB.open('keyval-store');
				r.onupgradeneeded = () => r.result.createObjectStore('keyval');
				r.onsuccess = () => {
					const tx = r.result.transaction('keyval', 'readwrite');
					tx.objectStore('keyval').put(s, 'bx.game');
					tx.oncomplete = done;
					tx.onerror = fail;
				};
				r.onerror = fail;
			});
		},
		[state, theme]
	);
	await page.goto(`${base}/#/`);
	await page.reload();
	await page.getByRole('group', { name: 'Rooms' }).waitFor({ timeout: 30_000 });
	await page.waitForTimeout(1200);
}

