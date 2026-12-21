// The /live answers, packed once per snapshot (not once per request) with a strong ETag each:
// - v2: everything in one, for apps that haven't reloaded since v3 came in;
// - v3: the trains without the alerts, naming the alerts' tag and when the server looks next;
// - alerts: the alerts alone, fetched by the app only when the tag in v3 differs from the one it holds.
import { packLive, packTrains, type PackedAlerts } from '../../src/lib/livewire';
import type { LiveSnapshot } from '../../src/lib/feed';
import { hashText } from './codec';

export type LivePart = 'v2' | 'v3' | 'alerts';

export interface LiveBody {
	body: string;
	/** A strong ETag: a hash of the body's bytes, quoted. */
	etag: string;
	/** When the server expects its next snapshot (its clock). */
	next: number;
}

export interface LiveBodies {
	/** The snapshot JSON these were packed from: a new one means packing again. */
	source: string;
	parts: Record<LivePart, LiveBody>;
}

const tag = (kind: string, body: string) => `"${kind}${hashText(body)}"`;

/** Pack a snapshot's three answers. `next` is when its city's trains are looked at again. */
export function buildBodies(source: string, next: (at: number) => number): LiveBodies {
	const snap = JSON.parse(source) as LiveSnapshot;
	const n = next(snap.at);
	const alerts = JSON.stringify({ alerts: snap.alerts } satisfies PackedAlerts);
	const alertsTag = tag('a', alerts);
	const v3 = JSON.stringify(packTrains(snap, alertsTag, n));
	const v2 = JSON.stringify(packLive(snap));
	return {
		source,
		parts: {
			v2: { body: v2, etag: tag('l', v2), next: n },
			v3: { body: v3, etag: tag('t', v3), next: n },
			alerts: { body: alerts, etag: alertsTag, next: n }
		}
	};
}

/** Whether an If-None-Match header names this ETag (or is "*"). Weak forms match too, as RFC 9110 has it for GET. */
export function matches(header: string | null, etag: string): boolean {
	if (!header) return false;
	return header.split(',').some((t) => {
		const x = t.trim();
		return x === '*' || x.replace(/^W\//, '') === etag;
	});
}
