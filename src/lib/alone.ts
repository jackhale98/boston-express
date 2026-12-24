// The app can be open in more than one tab (or window) on one device. They share its storage: these keep them from
// getting in each other's way.

/** How long to wait for another tab before going ahead regardless: a phone can put a tab to sleep in mid-request. */
const WAIT_MS = 10_000;

/** Run `fn` while no other tab is running it under the same name. In a browser without locks, just run it. */
export async function alone<T>(name: string, fn: () => Promise<T>): Promise<T> {
	const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
	if (!locks) return fn();
	const giveUp = new AbortController();
	const timer = setTimeout(() => giveUp.abort(), WAIT_MS);
	let ran = false;
	try {
		return (await locks.request(name, { signal: giveUp.signal }, () => {
			ran = true;
			clearTimeout(timer);
			return fn();
		})) as T;
	} catch (e) {
		if (ran) throw e;
		return fn();
	} finally {
		clearTimeout(timer);
	}
}
