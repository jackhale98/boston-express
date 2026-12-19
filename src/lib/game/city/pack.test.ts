// City packs: Boston's must hang together, and the check must catch a pack that doesn't.
import { describe, expect, it } from 'vitest';
import { CARGO, LOGBOOK, UPGRADES } from '../engine';
import type { CargoKind, UpgradeKey } from '../meta';
import { featureTier, lineModesFor, modesFor, modeTier, objectiveOpen, reached, tierIndex, unlocked } from '../meta';
import { BOSTON } from './boston';
import { checkPack, type CityPack } from './pack';

const all = { kinds: Object.keys(CARGO) as CargoKind[], upgrades: Object.keys(UPGRADES) as UpgradeKey[], logbook: Object.keys(LOGBOOK) };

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
				{ ...BOSTON.ladder[2], kinds: ['parcels'], need: { deliveries: 5 }, days: 4, logbook: ['rush', 'moonwalk'] },
				{ ...BOSTON.ladder[3], days: 2, logbook: ['rush'] }
			],
			objectives: [{ id: 'x', text: 'x', reward: 1, after: 'harbor' }]
		};
		const problems = checkPack(broken, all).join('\n');
		expect(problems).toMatch(/needs nothing/);
		expect(problems).toMatch(/parcels comes with both/);
		expect(problems).toMatch(/level cap moon/);
		expect(problems).toMatch(/waits on harbor/);
		expect(problems).toMatch(/more deliveries/);
		expect(problems).toMatch(/fewer good days/);
		expect(problems).toMatch(/logbook entry moonwalk doesn't exist/);
		expect(problems).toMatch(/rush is asked for by both/);
	});
});

describe('rules ask the ladder by name', () => {
	it('finds charters, features and services where Boston puts them', () => {
		expect(BOSTON.ladder[tierIndex(BOSTON, 'harbor')].name).toBe('Harbor');
		expect(tierIndex(BOSTON, 'moon')).toBe(-1);
		expect(reached(BOSTON, tierIndex(BOSTON, 'mail'), 'harbor')).toBe(true);
		expect(reached(BOSTON, 99, 'moon')).toBe(false);
		expect(featureTier(BOSTON, 'branches')).toBe(tierIndex(BOSTON, 'perishables'));
		expect(unlocked(BOSTON, tierIndex(BOSTON, 'perishables') - 1, 'branches')).toBe(false);
		expect(unlocked(BOSTON, tierIndex(BOSTON, 'perishables'), 'branches')).toBe(true);
		expect(modeTier(BOSTON, 'ferry')).toBe(tierIndex(BOSTON, 'harbor'));
		expect(modeTier(BOSTON, 'subway')).toBe(0);
	});

	it('opens services and map lines with their charters', () => {
		expect(modesFor(BOSTON, 0)).toEqual(['subway', 'light', 'commuter']);
		expect(lineModesFor(BOSTON, 0)).toEqual(['subway', 'light']);
		expect(lineModesFor(BOSTON, tierIndex(BOSTON, 'mainline'))).toContain('commuter');
		expect(modesFor(BOSTON, tierIndex(BOSTON, 'street'))).toContain('bus');
		expect(modesFor(BOSTON, tierIndex(BOSTON, 'street'))).not.toContain('ferry');
		expect(modesFor(BOSTON, tierIndex(BOSTON, 'harbor'))).toContain('ferry');
	});

	it('offers objectives once their charter is held', () => {
		const boat = BOSTON.objectives.find((o) => o.id === 'boat')!;
		expect(objectiveOpen(BOSTON, boat, tierIndex(BOSTON, 'harbor') - 1)).toBe(false);
		expect(objectiveOpen(BOSTON, boat, tierIndex(BOSTON, 'harbor'))).toBe(true);
	});
});
