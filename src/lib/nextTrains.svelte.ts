// When the next trains that can carry a leg leave its first station, from the live feeds: Boston's from the
// MBTA's predictions (through the Dispatcher), New York's from the trip updates the Dispatcher already reads.
// Only for the job open on screen, so a few requests a minute at most.
import { get, relId } from './api.svelte.ts';
import { city } from './city.svelte.ts';
import { SERVER_URL } from './dispatcher.svelte.ts';
import { legRouteIds, WALK, type Leg } from './game/routing.ts';

/** Predictions this old are asked for again. */
const FRESH_MS = 45_000;
/** How far ahead predictions are worth having: past this the measured gaps say as much. */
const AHEAD_MS = 45 * 60_000;

interface Entry {
	at: number;
	/** Epoch ms of each train's predicted departure, soonest first; empty when none are predicted. */
	times: number[];
}
const cache = $state<Record<string, Entry>>({});
const asking = new Set<string>();

const keyOf = (l: Leg) => `${city.id}|${l.from}|${legRouteIds(l).join(',')}|${l.accept[0]?.direction ?? 0}|${l.reject.join(',')}`;

/**
 * The predicted departures of trains that can carry a leg (soonest first, those leaving in the next 45
 * minutes), once they've been fetched; undefined until then, and a fetch is started. Reactive: reading it in
 * a template updates the template when they arrive.
 */
export function nextTrains(l: Leg | undefined): Entry | undefined {
	if (!l || l.routeId === WALK) return undefined;
	const k = keyOf(l);
	const e = cache[k];
	if (!e || Date.now() - e.at > FRESH_MS) void fetchFor(k, l);
	return e;
}

async function fetchFor(k: string, l: Leg) {
	if (asking.has(k)) return;
	asking.add(k);
	const now = Date.now();
	const dir = l.accept[0]?.direction ?? 0;
	const ids = legRouteIds(l);
	// Trains of the same line that don't go on to this leg's end (the other branch) don't count.
	const serves = (headsign: string) => !l.reject.includes(headsign);
	try {
		let times: number[] = [];
		if (city.mbta) {
			const doc = await get('/predictions', {
				'filter[stop]': l.from,
				'filter[route]': ids.join(','),
				'filter[direction_id]': String(dir),
				'fields[prediction]': 'departure_time',
				'fields[trip]': 'headsign',
				include: 'trip',
				sort: 'departure_time'
			});
			const heads = new Map((doc.included ?? []).filter((x) => x.type === 'trip').map((x) => [x.id, String(x.attributes.headsign ?? '')]));
			for (const p of doc.data) {
				const t = p.attributes.departure_time as string | null;
				if (!t) continue; // skipped or cancelled here, or this is where it ends
				const head = heads.get(relId(p, 'trip') ?? '') ?? '';
				if (head && !serves(head)) continue;
				times.push(Date.parse(t));
			}
		} else if (SERVER_URL) {
			const res = await fetch(`${SERVER_URL}/departures?city=${encodeURIComponent(city.id)}&stop=${encodeURIComponent(l.from)}`);
			if (!res.ok) throw new Error(String(res.status));
			const body = (await res.json()) as { departures: { routeId: string; direction: number; headsign: string; at: number }[] };
			times = body.departures.filter((d) => ids.includes(d.routeId) && d.direction === dir && serves(d.headsign)).map((d) => d.at);
		}
		times = [...new Set(times)].filter((t) => t > now - 60_000 && t < now + AHEAD_MS).sort((a, b) => a - b);
		cache[k] = { at: now, times };
	} catch {
		// Nothing to go on this time: the timetable and the measured gaps decide, and we ask again later.
		cache[k] = { at: now, times: [] };
	} finally {
		asking.delete(k);
	}
}
