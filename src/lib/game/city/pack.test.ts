// City packs: Boston's must hang together, and the check must catch a pack that doesn't.
import { describe, expect, it } from 'vitest';
import { CARGO, UPGRADES } from '../engine';
import type { CargoKind, UpgradeKey } from '../meta';
import { featureTier, lineModesFor, modesFor, modeTier, objectiveOpen, reached, tierIndex, TIERS, unlocked } from '../meta';
import { BOSTON } from './boston';
import { checkPack, type CityPack } from './pack';

const all = { kinds: Object.keys(CARGO) as CargoKind[], upgrades: Object.keys(UPGRADES) as UpgradeKey[] };

describe('city packs', () => {
	it('Boston hangs together', () => {
		expect(checkPack(BOSTON, all)).toEqual([]);
	});

	it('Boston carries every cargo kind and sells every upgrade', () => {
		for (const k of all.kinds) expect(BOSTON.ladder.some((t) => t.kinds.includes(k)), k).toBe(true);
		for (const u of all.upgrades) expect(BOSTON.ladder.some((t) => t.upgrades.includes(u)), u).toBe(true);
	});

	it('catches a pack that does not', () => {
		const broken: CityPack = {
			...BOSTON,
			id: 'nowhere',
			levelCap: 'moon',
			ladder: [
				{ ...BOSTON.ladder[0] },
				{ ...BOSTON.ladder[1], need: {} },
				{ ...BOSTON.ladder[2], kinds: ['parcels'], need: { deliveries: 5 } }
			],
			objectives: [{ id: 'x', text: 'x', reward: 1, after: 'harbor' }]
		};
		const problems = checkPack(broken, all).join('\n');
		expect(problems).toMatch(/needs nothing/);
		expect(problems).toMatch(/parcels comes with both/);
		expect(problems).toMatch(/level cap moon/);
		expect(problems).toMatch(/waits on harbor/);
		expect(problems).toMatch(/more deliveries/);
	});
});

describe('rules ask the ladder by name', () => {
	it('finds charters, features and services where Boston puts them', () => {
		expect(TIERS[tierIndex('harbor')].name).toBe('Harbor');
		expect(tierIndex('moon')).toBe(-1);
		expect(reached(tierIndex('mail'), 'harbor')).toBe(true);
		expect(reached(99, 'moon')).toBe(false);
		expect(featureTier('branches')).toBe(tierIndex('perishables'));
		expect(unlocked(tierIndex('perishables') - 1, 'branches')).toBe(false);
		expect(unlocked(tierIndex('perishables'), 'branches')).toBe(true);
		expect(modeTier('ferry')).toBe(tierIndex('harbor'));
		expect(modeTier('subway')).toBe(0);
	});

	it('opens services and map lines with their charters', () => {
		expect(modesFor(0)).toEqual(['subway', 'light', 'commuter']);
		expect(lineModesFor(0)).toEqual(['subway', 'light']);
		expect(lineModesFor(tierIndex('mainline'))).toContain('commuter');
		expect(modesFor(tierIndex('street'))).toContain('bus');
		expect(modesFor(tierIndex('street'))).not.toContain('ferry');
		expect(modesFor(tierIndex('harbor'))).toContain('ferry');
	});

	it('offers objectives once their charter is held', () => {
		const boat = BOSTON.objectives.find((o) => o.id === 'boat')!;
		expect(objectiveOpen(boat, tierIndex('harbor') - 1)).toBe(false);
		expect(objectiveOpen(boat, tierIndex('harbor'))).toBe(true);
	});
});
