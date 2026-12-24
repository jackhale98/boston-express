// Job numbers belong to a city: a company with offices in Boston and New York keeps one list of the jobs it has taken.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { dailyBoard, liveContracts, rushJob, starterContract } from './contracts';
import { newGame, wasTaken, type AlertView, type GameState, type LedgerEntry } from './engine';
import { OfferBook } from './offers';
import { buildGraph } from './routing';

const load = (city: string) => ({ city, ...JSON.parse(readFileSync(new URL(`../../../static/data/cities/${city}/network.json`, import.meta.url), 'utf8')) }) as Network;
const boston = load('boston');
const nyc = load('nyc');
const graphs = { boston: buildGraph(boston), nyc: buildGraph(nyc) };
const DAY = '2026-12-15';
const NOON = Date.parse('2026-12-15T17:00:00Z');
const snow: AlertView = { id: 'snow', effect: 'SERVICE_CHANGE', severity: 3, routes: [], stops: [], short: 'Snow on the lines', lifecycle: 'NEW' };

/** Every job either city could post that day but those keyed by a station, a line or an alert of its own. */
function posted(net: Network, g: ReturnType<typeof buildGraph>): string[] {
	const rush = [0, 1, 2, 3].map((k) => rushJob(net, g, DAY, k));
	return [...dailyBoard(net, g, DAY), starterContract(net, g, DAY), ...rush, ...liveContracts(net, g, DAY, [snow], [], NOON)].flatMap((c) => (c ? [c.id] : []));
}

describe('job numbers', () => {
	it('are never shared by two cities, and Boston’s are as they were', () => {
		const a = posted(boston, graphs.boston);
		const b = posted(nyc, graphs.nyc);
		expect(a.length).toBeGreaterThan(15);
		expect(b.length).toBeGreaterThan(15);
		expect(a.filter((id) => b.includes(id))).toEqual([]);
		expect(a).toContain(`${DAY}#1`);
		expect(b).toContain(`nyc:${DAY}#1`);
		expect(b.some((id) => id.startsWith('event:snow:nyc:'))).toBe(true);
	});

	it('are honoured by the server as sent, New York’s also without its name (an app not reloaded yet)', () => {
		const say = new OfferBook().authority(nyc, graphs.nyc, NOON, newGame(NOON, 'nyc'), []);
		const own = dailyBoard(nyc, graphs.nyc, DAY)[2];
		expect(say.contract(own.id)).toMatchObject({ id: own.id, from: own.from });
		expect(say.contract(own.id.slice('nyc:'.length))).toMatchObject({ id: own.id, from: own.from });
		const rush = [0, 1, 2, 3, 4, 5].map((k) => rushJob(nyc, graphs.nyc, DAY, k)).find((c) => c)!;
		expect(say.contract(rush.id)?.id).toBe(rush.id);
		expect(say.contract(rush.id.slice('nyc:'.length))?.id).toBe(rush.id);
		const home = new OfferBook().authority(boston, graphs.boston, NOON, newGame(NOON), []);
		expect(home.contract(`${DAY}#1`)?.id).toBe(`${DAY}#1`);
		expect(home.contract(`nyc:${DAY}#1`)).toBeUndefined();
	});

	it('taken under New York’s old number stay taken there, and Boston’s take nothing off New York’s board', () => {
		const row = (city: string) => ({ contractId: `${DAY}#3`, city }) as LedgerEntry;
		const s = (over: Partial<GameState>): GameState => ({ ...newGame(NOON), taken: [`${DAY}#3`], ...over });
		expect(wasTaken(s({ ledger: [row('boston')] }), `${DAY}#3`, 'boston')).toBe(true);
		expect(wasTaken(s({ ledger: [row('boston')] }), `nyc:${DAY}#3`, 'nyc')).toBe(false);
		expect(wasTaken(s({ ledger: [row('nyc')] }), `nyc:${DAY}#3`, 'nyc')).toBe(true);
		expect(wasTaken(s({ taken: [`nyc:${DAY}#3`] }), `nyc:${DAY}#3`, 'nyc')).toBe(true);
		expect(wasTaken(s({ taken: [`nyc:${DAY}#3`] }), `${DAY}#3`, 'boston')).toBe(false);
	});
});
