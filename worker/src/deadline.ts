/**
 * Fetch and read an answer within `ms`, or throw a TimeoutError. The timer goes as soon as the answer is read:
 * AbortSignal.timeout's keeps running to its end, and Cloudflare counts (and bills) a Durable Object as busy
 * while a timer is pending, so each tick of a second or two was charged as 15 to 20.
 */
export async function fetchWithin<T>(ms: number, url: string | URL, init: RequestInit, read: (res: Response) => Promise<T>): Promise<T> {
	const stop = new AbortController();
	const timer = setTimeout(() => stop.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), ms);
	try {
		return await read(await fetch(url, { ...init, signal: stop.signal }));
	} finally {
		clearTimeout(timer);
	}
}
