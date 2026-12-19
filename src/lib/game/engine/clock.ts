// Boston service time: the service day, the trains’ night off and last call.
import { bostonClock } from '../meta.ts';

// ---------- the trains' night off ----------
// The subway and Commuter Rail stop for a few hours each night. Cargo can't move then, but the
// delivery clock keeps running: a job taken late is a gamble on making the last trains. A city whose
// trains run all night (New York) has no night off: pass its pack and these say so.

/** What the clock needs to know about a city. */
type Night = { allNight?: boolean } | undefined;
export const NIGHT_START = 120; // 2:00 am Boston: every line has stopped by now, Friday and Saturday nights too
export const NIGHT_END = 330; // 5:30 am: the first trains are running again
/** The last trains may already be gone from 12:15 am (an hour later on Friday and Saturday nights). */
export const LAST_TRAINS = 15; // 12:15 am
/** When the last trains may already be gone tonight: 12:15 am, or 1:15 am after a Friday or Saturday. */
export const lastTrainsMinute = (t: number) => endOfServiceMinute(t) - 15;

export const bostonMinute = (t: number) => {
	const c = bostonClock(t);
	return c.hour * 60 + c.minute + (t % 60_000) / 60_000;
};

/**
 * When the night's last trains leave, in minutes after midnight: about 12:30 am, and about 1:30 am after
 * Friday and Saturday (the MBTA's late-night service since 2025; the trains finish their runs near 2). A
 * rule of thumb for the whole network: where the timetable is loaded, each line's own last trains
 * (schedule.ts, Fridays included) decide.
 */
export function endOfServiceMinute(t: number): number {
	const { weekday } = bostonClock(t);
	const m = bostonMinute(t);
	// After midnight the night belongs to the day before.
	const night = m < NIGHT_END ? (weekday + 6) % 7 : weekday;
	return night === 5 || night === 6 ? 90 : 30;
}

/** Has tonight's service ended (and not yet restarted) at `t`? */
export const serviceOver = (t: number, city?: Night) => {
	if (city?.allNight) return false;
	const m = bostonMinute(t);
	return m < NIGHT_END && m >= endOfServiceMinute(t);
};
/** Kept for callers that ask whether it's the dead of night. */
export const isNight = serviceOver;

/** The moment tonight's service ends, or `t` itself if it already has. */
export function serviceEnd(t: number, city?: Night): number {
	if (city?.allNight) return Number.POSITIVE_INFINITY;
	if (serviceOver(t)) return t;
	const m = bostonMinute(t);
	const end = endOfServiceMinute(t);
	return m < NIGHT_END ? t + (end - m) * 60_000 : t + (1440 - m + end) * 60_000;
}

/** When cargo can move again, if `t` falls after the last trains; otherwise `t`. */
export function afterNight(t: number, city?: Night): number {
	if (city?.allNight) return t;
	const m = bostonMinute(t);
	return serviceOver(t) ? t + (NIGHT_END - m) * 60_000 : t;
}

/** No longer subtracted from anything: the clock runs overnight. Kept for older callers. */
export function nightMinutes(_a: number, _b: number): number {
	return 0;
}

/** Minutes of the delivery window a shipment has used by `when`. The clock runs overnight. */
export function activeMinutes(sh: { acceptedAt: number }, when: number): number {
	return Math.max(0, (when - sh.acceptedAt) / 60_000);
}

/**
 * Last call: will a trip of `minutes`, starting now, finish before tonight's service ends?
 * Null when the end of service is more than three hours away.
 */
export function lastCall(now: number, minutes: number, city?: Night): { status: 'close' | 'miss'; minutesLeft: number } | null {
	const end = serviceEnd(now, city);
	if (!Number.isFinite(end)) return null;
	const left = Math.round((end - now) / 60_000);
	if (left > 180) return null;
	if (minutes > left) return { status: 'miss', minutesLeft: left };
	if (minutes > left - 10) return { status: 'close', minutesLeft: left };
	return null;
}

/** A moment as a clock time in Boston and New York, for messages: "5:12 am". */
export function clockWords(t: number): string {
	return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(new Date(t)).toLowerCase().replace(':00', '');
}

/** "12:30 am" or "1 am": tonight's end of service, for messages. */
export function endOfServiceWords(t: number): string {
	return endOfServiceMinute(t) === 60 ? '1 am' : '12:30 am';
}

/** What a shipment pays if it is delivered `minutes` after it was accepted. */

// ---------- service day, objectives, weekly ledger ----------

/** The service day: trains after midnight still belong to yesterday until 4 am, as in the timetables. */
export function dayOf(now: number): string {
	const d = new Date(now - 4 * 3600_000);
	const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
	return parts; // en-CA formats as YYYY-MM-DD
}

export function hash(str: string): number {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
	return h >>> 0;
}
