// The company's career: a rank earned by lifetime profit, from Clerk to Chairman, that never resets.
// Every rank brings a title, and most bring a small lasting advantage. The steps roughly double, so the
// first come in days and the last after months of play.
import { MEDAL_PAY } from '../company.ts';
import type { GameState } from './types.ts';

export interface CareerRank {
	name: string;
	/** Lifetime profit (pay less tariffs, every city) that earns it. */
	min: number;
	/** What it brings, in a few words; ranks without one bring the title alone. */
	perk?: string;
	/** Extra shipments the depot holds. */
	depot?: number;
	/** Extra pay on rush jobs, as a share. */
	rush?: number;
	/** Branch rent taken off, as a share. */
	rent?: number;
	/** What each line medal adds on a job that rides its line, as a share. */
	medalPay?: number;
}

export const CAREER: CareerRank[] = [
	{ name: 'Clerk', min: 0 },
	{ name: 'Agent', min: 1_000, perk: 'The depot holds one more shipment', depot: 1 },
	{ name: 'Route agent', min: 3_000, perk: 'Rush jobs pay 10% more', rush: 0.1 },
	{ name: 'Division agent', min: 7_000, perk: 'Branch rent 10% lower', rent: 0.1 },
	{ name: 'Superintendent', min: 15_000, perk: 'The depot holds one more shipment', depot: 1 },
	{ name: 'General superintendent', min: 30_000, perk: 'Rush jobs pay 20% more', rush: 0.2 },
	{ name: 'Traffic manager', min: 60_000, perk: 'Branch rent 20% lower', rent: 0.2 },
	{ name: 'Vice president', min: 120_000, perk: 'The depot holds one more shipment', depot: 1 },
	{ name: 'President', min: 250_000, perk: 'Jobs on a medal line pay 6% more', medalPay: 0.06 },
	{ name: 'Chairman', min: 500_000, perk: 'Jobs on a medal line pay 7% more, and rush jobs 30% more', medalPay: 0.07, rush: 0.3 }
];

/** Lifetime profit: every delivery's pay less its tariff, from the folded totals and the kept ledger. */
export function careerProfit(s: GameState): number {
	const folded = Object.values(s.totals ?? {}).reduce((a, t) => a + (t.profit ?? 0), 0);
	return Math.round(folded + s.ledger.reduce((a, l) => a + l.payout - l.tariff, 0));
}

/** The rank this profit earns, the next one and how far off it is. */
export function careerRank(profit: number) {
	let i = 0;
	for (let k = 0; k < CAREER.length; k++) if (profit >= CAREER[k].min) i = k;
	const next = CAREER[i + 1];
	return { index: i, rank: CAREER[i], next: next ?? null, toNext: next ? next.min - profit : 0 };
}

/** Everything the company's ranks so far bring, added up. */
export function perks(s: GameState) {
	const { index } = careerRank(careerProfit(s));
	const held = CAREER.slice(0, index + 1);
	return {
		depot: held.reduce((a, r) => a + (r.depot ?? 0), 0),
		rush: Math.max(0, ...held.map((r) => r.rush ?? 0)),
		rent: Math.max(0, ...held.map((r) => r.rent ?? 0)),
		medalPay: Math.max(MEDAL_PAY, ...held.map((r) => r.medalPay ?? 0))
	};
}
