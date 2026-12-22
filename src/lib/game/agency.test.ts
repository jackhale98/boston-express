// Agencies (company.ts, AGENCY): a branch's second floor, with a freight desk or a baggage room.
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { AGENCY, branchCost, DESK_LOADS } from './company';
import { branchContracts } from './contracts';
import { checkUpload, depotUsed, newGame, settle, slots, totalRent, type Ctx, type GameEvent, type GameState, type Shipment } from './engine';
import { fixtureNet } from './fixtures';
import { chartersTo } from './meta';
import { buildGraph } from './routing';

const T0 = Date.parse('2026-12-21T15:00:00Z');
const net = fixtureNet();
const graph = buildGraph(net);
const ctx = (now = T0): Ctx => ({ now, net, graph, city: BOSTON });
const company = (cash = 20_000): GameState => ({
	...newGame(T0),
	cash,
	charters: chartersTo(BOSTON, 6),
	branches: [
		{ station: 'a3', openedAt: T0, day: '2026-12-21' },
		{ station: 'b2', openedAt: T0, day: '2026-12-21' }
	]
});
const raise = (s: GameState, room: 'desk' | 'baggage', station = 'a3') => settle(s, { type: 'branch-room', station, room }, ctx());
const jobs = (s: GameState) => branchContracts(net, graph, '2026-12-21', { ...s, served: ['a3', 'a2'] });
const active = (from: string, to: string, over: Partial<Shipment> = {}) =>
	({ id: `${from}-${to}`, status: 'active', lots: [], ...over, contract: { id: `${from}-${to}`, kind: 'parcels', from, to } }) as unknown as Shipment;

describe('an agency', () => {
	it('costs its price once, and more rent every day', () => {
		const s = company();
		const a = raise(s, 'desk');
		expect(a.cash).toBe(s.cash - AGENCY.price);
		expect(totalRent(a) - totalRent(s)).toBe(AGENCY.rent);
		expect(a.log.map((e) => e.code)).toContain('branch-raised');
	});

	it('changes its room for part of the price, and the same room for nothing', () => {
		const a = raise(company(), 'desk');
		const b = raise(a, 'baggage');
		expect(b.cash).toBe(a.cash - AGENCY.change);
		expect(b.branches[0].room).toBe('baggage');
		expect(totalRent(b)).toBe(totalRent(a));
		expect(raise(b, 'baggage').cash).toBe(b.cash);
	});

	it('asks for the cash, a branch, a real room, and not headquarters', () => {
		expect(() => raise(company(AGENCY.price - 1), 'desk')).toThrow(/costs \$2,500/);
		expect(() => raise(company(), 'desk', 'a1')).toThrow(/no branch there/);
		expect(() => settle(company(), { type: 'branch-room', station: 'a3', room: 'constructor' } as unknown as GameEvent, ctx())).toThrow(/No such room/);
		const hq: GameState = { ...company(), building: { stage: 3, station: 'a3' } as GameState['building'] };
		expect(() => raise(hq, 'desk')).toThrow(/Headquarters/);
	});

	it('posts a third job, leaving the two already posted as they were', () => {
		const s = company();
		const own = (x: GameState) => jobs(x).filter((c) => c.branch === 'a3');
		const plain = own(s);
		const agency = own(raise(s, 'baggage'));
		expect(agency).toHaveLength(plain.length + 1);
		for (const c of plain) expect(agency).toContainEqual(c);
		expect(new Set(agency.map((c) => c.id)).size).toBe(agency.length);
		expect(jobs(raise(s, 'baggage')).filter((c) => c.branch === 'b2')).toEqual(jobs(s).filter((c) => c.branch === 'b2'));
	});

	it('posts bigger loads with a freight desk', () => {
		const small = jobs(raise(company(), 'baggage'));
		const big = jobs(raise(company(), 'desk'));
		const local = small.filter((c) => c.branch === 'a3' && !c.id.includes('canvass'));
		expect(local).toHaveLength(2);
		for (const c of local) expect(big.find((x) => x.id === c.id)!.crates).toBe(Math.round(c.crates * DESK_LOADS));
	});

	it('returns 40% of what it cost when it closes, by hand or for unpaid rent', () => {
		const a = raise(company(), 'desk');
		const back = Math.round((branchCost(1) + AGENCY.price) * 0.4);
		expect(settle(a, { type: 'close-branch', station: 'a3' }, ctx()).cash).toBe(a.cash + back);
		// A plain one, only its own.
		expect(settle(a, { type: 'close-branch', station: 'b2' }, ctx()).cash).toBe(a.cash + Math.round(branchCost(1) * 0.4));
	});

	it('is checked when a save is uploaded', () => {
		const bad = { ...company(), branches: [{ station: 'a3', openedAt: T0, day: '2026-12-21', room: 'vault' }] };
		expect(() => checkUpload(bad as unknown as GameState, T0)).toThrow(/branch/);
	});
});

describe('the baggage room', () => {
	const with3 = (shipments: Shipment[], rooms: Record<string, 'baggage' | 'desk'>) => {
		const s = company();
		return { ...s, shipments, branches: s.branches.map((b) => ({ ...b, room: rooms[b.station] })) } as GameState;
	};

	it('keeps one job that starts or ends there out of the depot', () => {
		const three = [active('a3', 'a1'), active('a2', 'a3'), active('a1', 'a2')];
		expect(depotUsed(with3(three, {}), 'boston')).toBe(3);
		expect(depotUsed(with3(three, { a3: 'desk' }), 'boston')).toBe(3);
		expect(depotUsed(with3(three, { a3: 'baggage' }), 'boston')).toBe(2);
	});

	it('gives a job between two rooms only one of them, leaving the other for a job that needs it', () => {
		const both = { a3: 'baggage', b2: 'baggage' } as const;
		expect(depotUsed(with3([active('a3', 'b2')], both), 'boston')).toBe(0);
		expect(depotUsed(with3([active('a3', 'b2'), active('a3', 'a1')], both), 'boston')).toBe(0);
		expect(depotUsed(with3([active('a3', 'b2'), active('a3', 'a1'), active('b2', 'a1')], both), 'boston')).toBe(1);
	});

	it('counts no mail, no job in hand, and no other city’s work', () => {
		const mail = active('a1', 'a2');
		mail.contract.kind = 'mail';
		const s = with3([mail, active('a1', 'a2', { carry: { stage: 'pickup', deadline: 0 } } as Partial<Shipment>), active('x', 'y', { city: 'nyc' })], {});
		expect(depotUsed(s, 'boston')).toBe(0);
		expect(depotUsed(s, 'nyc')).toBe(1);
	});

	it('makes room for one more job when the depot is full', () => {
		const cap = slots(0);
		const full = Array.from({ length: cap }, (_, i) => active('a1', `a${2 + (i % 2) * 2}`));
		const s = with3(full, { a3: 'baggage' });
		expect(depotUsed(s, 'boston')).toBe(cap);
		expect(depotUsed(s, 'boston', { from: 'a3', to: 'a1' })).toBe(cap);
		expect(depotUsed(s, 'boston', { from: 'a1', to: 'a2' })).toBe(cap + 1);
	});
});
