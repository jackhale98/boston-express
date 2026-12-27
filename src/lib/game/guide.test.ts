import { describe, expect, it } from 'vitest';
import { KNOWS, nextStep, type Facts } from './guide.ts';

const f = (x: Partial<Facts> = {}): Facts => ({
	improved: false,
	deliveries: 0,
	active: 0,
	seen: false,
	path: '/',
	job: null,
	trial: true,
	waybill: false,
	room: null,
	cash: 60,
	price: 72,
	paid: 0,
	away: null,
	...x
});
const spot = (x: Partial<Facts>) => nextStep(f(x))?.spot;

describe('the first steps', () => {
	it('lead from the building to a job taken', () => {
		expect(nextStep(f())).toMatchObject({ stage: 1, spot: 'counter' });
		expect(nextStep(f({ path: '/jobs' }))).toMatchObject({ stage: 1, spot: 'job', say: 'Open the trial parcels' });
		expect(nextStep(f({ path: '/jobs', trial: false }))?.say).toBe('Open a job');
		expect(spot({ path: '/jobs', job: 'open' })).toBe('take');
		// Nothing to ring on a job with no way through.
		expect(spot({ path: '/jobs', job: 'stuck' })).toBe(null);
	});
	it('then to its train, and wait with it', () => {
		const on = { active: 1 };
		expect(spot({ ...on, path: '/jobs' })).toBe('follow');
		expect(spot(on)).toBe('dock');
		expect(spot({ ...on, path: '/on-the-way' })).toBe('waybill');
		expect(nextStep(f({ ...on, path: '/on-the-way', waybill: true, seen: true }))).toMatchObject({ stage: 2, spot: null });
		expect(nextStep(f({ ...on, seen: true }))).toMatchObject({ stage: 2, wait: true, spot: null });
	});
	it('then spend what it paid', () => {
		const paid = { deliveries: 1, cash: 88, paid: 35, seen: true };
		expect(nextStep(f(paid))).toMatchObject({ stage: 3, spot: 'porters', say: 'Paid $35. Now hire porters' });
		expect(spot({ ...paid, room: 'porters' })).toBe('hire');
		expect(spot({ ...paid, path: '/on-the-way' })).toBe('office');
	});
	it('point back to the counter while the porters are still too dear', () => {
		const poor = { deliveries: 1, cash: 61 };
		expect(nextStep(f(poor))).toMatchObject({ stage: 3, spot: 'counter', say: 'Porters cost $72' });
		expect(spot({ ...poor, path: '/jobs' })).toBe('job');
		expect(nextStep(f({ ...poor, active: 1 }))).toMatchObject({ wait: true, spot: null });
	});
	it('find the way back from anywhere', () => {
		for (const path of ['/board', '/passport', '/station/place-north']) {
			expect(spot({ path })).toBe('office');
			expect(spot({ path, active: 1 })).toBe('office');
			expect(spot({ path, deliveries: 1, cash: 90 })).toBe('office');
		}
		expect(nextStep(f({ away: 'Boston' }))).toMatchObject({ home: true, say: 'Back to Boston' });
	});
	it('end with the first improvement, and never start for a company that knows the way', () => {
		expect(nextStep(f({ deliveries: 1, improved: true }))).toBe(null);
		expect(nextStep(f({ deliveries: KNOWS }))).toBe(null);
		expect(nextStep(f({ deliveries: 400, improved: true, active: 2 }))).toBe(null);
	});
	it('say what to do in a few words', () => {
		for (const path of ['/', '/jobs', '/on-the-way', '/board'])
			for (const deliveries of [0, 1])
				for (const active of [0, 1])
					for (const job of ['open', 'stuck', null] as const)
						for (const cash of [10, 90]) {
							const st = nextStep(f({ path, deliveries, active, job, cash, paid: deliveries ? 35 : 0 }))!;
							expect(st.say.length).toBeLessThanOrEqual(31);
							expect(st.say.endsWith('.')).toBe(false);
						}
	});
});
