import { onTestFinished } from 'vitest';
import { BALANCE } from './engine/tuning';

/** For a test of the first balance's rules (BALANCE.rules 1), which the game shipped with: back to the default after. */
export function firstBalance() {
	const was = BALANCE.rules;
	BALANCE.rules = 1;
	onTestFinished(() => {
		BALANCE.rules = was;
	});
}
