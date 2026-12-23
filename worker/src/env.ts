import type { Dispatcher } from './dispatcher';

export interface Env {
	DB: D1Database;
	DISPATCHER: DurableObjectNamespace<Dispatcher>;
	/** Comma-separated origins allowed by CORS. */
	ALLOWED_ORIGINS: string;
	TICK_SECONDS: string;
	/** Optional override of https://api-v3.mbta.com, for local tests against a fake feed. */
	MBTA_BASE?: string;
	VAPID_SUBJECT: string;
	MBTA_API_KEY?: string;
	/** The MTA's Bus Time key for New York's bus positions (free, from the MTA). Without one the feed is asked plainly. */
	MTA_BUS_KEY?: string;
	VAPID_PUBLIC_KEY?: string;
	VAPID_PRIVATE_KEY?: string;
	/** The commit this deploy was built from, shown on /health. */
	BUILD?: string;
	/** Per-address rate limit on the /mbta/* pass-through (wrangler.jsonc "ratelimits"); absent in tests and local runs. */
	MBTA_PROXY_LIMIT?: RateLimit;
	/** Per-address limits on a company's requests, and on signing up, in and out (limits.ts). */
	API_LIMIT?: RateLimit;
	ACCOUNT_LIMIT?: RateLimit;
	/** Fingerprint of the game's rules (src/lib/game and what it reads), set at deploy; the app checks it matches its own. */
	RULES?: string;
}
