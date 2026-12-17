import { describe, expect, it } from 'vitest';
import { CAREER, careerProfit, careerRank, newGame, perks, type GameState, type LedgerEntry } from './engine';
import { migrate } from './engine/save';

const line = (payout: number, tariff: number): LedgerEntry => ({ day: '2026-12-17', kind: 'parcels', payout, tariff, onTime: true, routes: [] }) as unknown as LedgerEntry;
function company(profit: number, folded = 0): GameState {
	const s = newGame(Date.parse('2026-12-17T15:00:00Z'));
	s.ledger = profit ? [line(profit + 10, 10)] : [];
	s.totals = folded ? { boston: { profit: folded } as never } : {};
	return s;
}

describe('career ranks', () => {
	it('climb on lifetime profit, kept lines and folded totals together, and roughly double each step', () => {
		expect(careerProfit(company(400, 700))).toBe(1100);
		expect(careerRank(1100).rank.name).toBe('Agent');
		expect(careerRank(0).rank.name).toBe('Clerk');
		expect(careerRank(500_000).rank.name).toBe('Chairman');
		expect(careerRank(500_000).next).toBeNull();
		for (let i = 2; i < CAREER.length; i++) expect(CAREER[i].min / CAREER[i - 1].min).toBeGreaterThanOrEqual(1.9);
	});

	it('add up their perks', () => {
		expect(perks(company(0))).toMatchObject({ depot: 0, rush: 0, rent: 0, medalCap: 0.2 });
		expect(perks(company(16_000))).toMatchObject({ depot: 2, rush: 0.1, rent: 0.1, medalCap: 0.2 });
		expect(perks(company(600_000))).toMatchObject({ depot: 3, rush: 0.3, rent: 0.2, medalCap: 0.3 });
	});

	it('start an old save at the rank it has already earned, without a promotion for each', () => {
		const old = { ...company(8_000), v: 9 } as unknown as GameState;
		delete (old as { rank?: number }).rank;
		const s = migrate(old, Date.now());
		expect(s.rank).toBe(3);
		expect(s.log.some((e) => e.code === 'promoted')).toBe(false);
	});
});
