// Per-address rate limits (wrangler.jsonc "ratelimits"), counted per Cloudflare location. No binding (tests, local
// dev, an environment that doesn't declare it): no limit.

/** Whether this address may make another request of this kind now. */
export async function withinLimit(limiter: RateLimit | undefined, req: Request, kind: string): Promise<boolean> {
	if (!limiter) return true;
	try {
		const { success } = await limiter.limit({ key: `${kind}|${req.headers.get('cf-connecting-ip') ?? 'unknown'}` });
		return success;
	} catch (e) {
		// The limiter failing shouldn't take the game down with it.
		console.warn('rate limiter failed', e);
		return true;
	}
}

/** Signing up, in and out, codes, tests and deleting: a handful of times in a company's life. */
const ACCOUNT = /^\/(players|passkeys\/.+|link|link\/redeem|devices\/sign-out|push\/test)$/;
/** Answered from a copy kept for everyone, so asking often costs nothing (index.ts liveAnswer). */
const SHARED = /^\/(live|alerts|push\/key)$/;

/** Which limit a request counts against, if any. */
export function limitFor(method: string, path: string): 'account' | 'api' | null {
	if (SHARED.test(path)) return null;
	return ACCOUNT.test(path) || (method === 'DELETE' && path === '/account') ? 'account' : 'api';
}
