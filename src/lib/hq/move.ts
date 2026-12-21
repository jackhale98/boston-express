// The company's next move in a city, as the building shows it: the scaffold over the roof, its sheet and its line
// in the list. Into its own building (free, with the charter that opens branches), then downtown (bought, with the
// charter after it). None at headquarters, or where the city's pack offers no move yet.
import type { CityPack } from '#lib/game/city/pack.ts';
import { featureTier, tierIn } from '#lib/game/meta.ts';
import { moveCost, moveOpen, moveTier, nearness, progressOf, stageIn } from '#lib/game/engine.ts';
import type { GameState, Stage } from '#lib/game/engine/types.ts';

export interface NextMove {
	from: Stage;
	to: 2 | 3;
	/** The charter that brings it, and whether it's held. */
	charter: string;
	held: boolean;
	/** What it costs: nothing for the company's own building. */
	price: number;
	/** It can be bought now (the move downtown, with the charter held). */
	open: boolean;
	/** 0 to 1: how far the scaffold has risen. */
	near: number;
	name: string;
}

export function nextMove(s: GameState, city: CityPack): NextMove | null {
	const from = stageIn(s, city.id);
	if (from >= 3) return null;
	const at = from === 1 ? featureTier(city, 'branches') : moveTier(city);
	if (at < 0) return null;
	const near = nearness(s, city, progressOf(s, city.id).deliveries);
	return {
		from,
		to: from === 1 ? 2 : 3,
		charter: city.ladder[at].name,
		held: tierIn(s, city) >= at,
		price: from === 1 ? 0 : moveCost(city),
		open: moveOpen(s, city),
		near,
		name: from === 1 ? 'A building of your own' : 'Headquarters downtown'
	};
}
