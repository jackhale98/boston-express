// When the open app talks to the Dispatcher. One cycle for everything, timed off the server's own: it looks at
// the trains every 15 s by day (every 2 min overnight) and says in each /live answer when it will look next, so
// the app asks just after that, and the radio can rest between bursts instead of waking for two timers.

/** The server's tick by day, and the app's step when it has nothing better to go on. */
export const CYCLE_MS = 15_000;
/** How long after the server's look to ask: its fetch from the agencies and packing take a second or two. */
export const LAG_MS = 3_000;
/** Asked on time and nothing new yet (a slow fetch upstream): ask again this soon, for a little while. */
const LATE_RETRY_MS = 3_000;
const LATE_FOR_MS = 20_000;
/** The longest between two looks (overnight the server looks every two minutes). */
const MAX_WAIT_MS = 130_000;

/**
 * How long to wait before the next /live. `next` is when the server said it looks again (its clock), `now` the
 * server's clock as this device reckons it, `changed` whether the last answer brought a new snapshot.
 */
export function liveDelay(next: number | null, now: number, changed: boolean): number {
	if (next) {
		const due = next + LAG_MS - now;
		if (due >= 1000) return Math.min(due, MAX_WAIT_MS);
		// Already past its next look and still the old snapshot: it's running a little late.
		if (!changed && due > -LATE_FOR_MS) return LATE_RETRY_MS;
	}
	return CYCLE_MS;
}

/**
 * Pulling the company (GET /save?since=) rides on the same cycle: right after a look at /live, when one is due.
 * While cargo moves and the app is in view, every cycle, however long the player only watches: a delivery is
 * never shown late. Otherwise, the longer nothing happens (no action, no touch, no change from the server), the
 * fewer: every cycle for two minutes, then every minute, then every two. Anything happening brings it back to
 * every cycle. Hidden, none at all: notifications tell of news, and coming back pulls at once.
 */
export const PULL_STEPS: readonly (readonly [quietFor: number, every: number])[] = [
	[0, CYCLE_MS],
	[2 * 60_000, 60_000],
	[10 * 60_000, 120_000]
];
/** A cycle a little early still counts (the look lands a second or two either side of the server's). */
const PULL_SLACK_MS = 3_000;

export interface PullScene {
	/** The app is in view. */
	visible: boolean;
	/** The company has cargo on its way. */
	cargo: boolean;
	/** Since anything last happened: the player acted or touched the screen, the server's copy changed, the app came into view. */
	quietMs: number;
}

/** How long between pulls in this scene, or null for none. */
export function pullEvery(s: PullScene): number | null {
	if (!s.visible) return null;
	if (s.cargo) return CYCLE_MS;
	let every = CYCLE_MS;
	for (const [quiet, e] of PULL_STEPS) if (s.quietMs >= quiet) every = e;
	return every;
}

/** Whether a pull is due now, the last one having been at `last`. */
export function pullDue(last: number, now: number, every: number | null): boolean {
	return every !== null && now - last >= every - PULL_SLACK_MS;
}
