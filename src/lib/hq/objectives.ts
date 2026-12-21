// Today's objectives as filters on the Jobs screen: the jobs on the board that would count towards one, judged
// the way the engine counts it (engine/progress.ts objectiveMet), from the job and the lines it would likely
// ride. Objectives that any delivery helps (two on time, $150 profit, three lines) filter nothing.
import type { Contract } from '#lib/game/engine.ts';
import { isCommuterId } from '#lib/netbuild.ts';
import { isBoatRoute, isBusRoute } from '#lib/game/routing.ts';

export interface JobFacts {
	/** The lines the job would most likely ride (as the job row's dashes show them). */
	lines: string[];
	/** Stations the company has delivered to before today, in this city. */
	served: Set<string>;
}

/** Whether a job counts towards an objective, or null where every job does (the chip is not a filter). */
export function counts(objective: string, c: Contract, f: () => JobFacts): boolean | null {
	switch (objective) {
		case 'nochange':
			return new Set(f().lines).size <= 1;
		case 'newstation':
			return !f().served.has(c.to);
		case 'heavy':
			return c.kind === 'heavy';
		case 'fresh':
			return c.kind === 'perishables';
		case 'commuter':
			return f().lines.some(isCommuterId);
		case 'rescue':
			return !!c.rescue;
		case 'event':
			return !!c.event;
		case 'branch':
			return !!c.branch;
		case 'bus':
			return f().lines.some(isBusRoute);
		case 'boat':
			return f().lines.some(isBoatRoute);
	}
	return null;
}

/** Objectives that can filter the board. */
export const FILTERS = new Set(['nochange', 'newstation', 'heavy', 'fresh', 'commuter', 'rescue', 'event', 'branch', 'bus', 'boat']);

/** A few words for each objective's chip (the pack's sentence is its accessible name). */
export const SHORT: Record<string, string> = {
	ontime2: 'Two on time',
	nochange: 'No changes',
	lines3: 'Three lines',
	profit150: '$150 profit',
	newstation: 'A new station',
	heavy: 'Heavy freight',
	fresh: 'Perishables on time',
	commuter: 'By railroad',
	rescue: 'A rescue',
	event: 'A live job',
	branch: 'A branch’s job',
	bus: 'By bus',
	boat: 'By boat'
};
