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
