// Service time: the service day, the trains’ night off and last call, each by the city's own clock (its pack's
// time zone; Boston's, Eastern, where none is given).
import { bostonClock } from '../meta.ts';
import { DEFAULT_ZONE } from '../../schedule.ts';

// ---------- the trains' night off ----------
// The subway and Commuter Rail stop for a few hours each night. Cargo can't move then, but the
// delivery clock keeps running: a job taken late is a gamble on making the last trains. A city whose
// trains run all night (New York) has no night off: pass its pack and these say so.

/** What the clock needs to know about a city: whether its trains run all night, and its time zone. */
type Night = { allNight?: boolean; timezone?: string } | undefined;
export const NIGHT_START = 120; // 2:00 am Boston: every line has stopped by now, Friday and Saturday nights too
export const NIGHT_END = 330; // 5:30 am: the first trains are running again
/** The last trains may already be gone from 12:15 am (an hour later on Friday and Saturday nights). */
export const LAST_TRAINS = 15; // 12:15 am
/** When the last trains may already be gone tonight: 12:15 am, or 1:15 am after a Friday or Saturday. */
export const lastTrainsMinute = (t: number, zone?: string) => endOfServiceMinute(t, zone) - 15;

/** A moment of a service day by the city's clock: `hour` (11.5 is 11:30 am) local time on `day`. */
export function localAt(day: string, hour: number, zone: string): number {
	const t = Date.parse(`${day}T16:00:00Z`);
	const k = bostonClock(t, zone);
	return t + Math.round((hour - (k.hour + k.minute / 60)) * 60) * 60_000;
}

/** Minutes after local midnight (with the fraction), by a city's clock. */
export const bostonMinute = (t: number, zone?: string) => {
	const c = bostonClock(t, zone);
	return c.hour * 60 + c.minute + (t % 60_000) / 60_000;
};

/**
 * When the night's last trains leave, in minutes after midnight: about 12:30 am, and about 1:30 am after
 * Friday and Saturday (the MBTA's late-night service since 2025; the trains finish their runs near 2). A
 * rule of thumb for the whole network: where the timetable is loaded, each line's own last trains
 * (schedule.ts, Fridays included) decide.
 */
export function endOfServiceMinute(t: number, zone?: string): number {
	const { weekday } = bostonClock(t, zone);
	const m = bostonMinute(t, zone);
	// After midnight the night belongs to the day before.
	const night = m < NIGHT_END ? (weekday + 6) % 7 : weekday;
	return night === 5 || night === 6 ? 90 : 30;
}

/** Has tonight's service ended (and not yet restarted) at `t`? */
export const serviceOver = (t: number, city?: Night) => {
	if (city?.allNight) return false;
	const m = bostonMinute(t, city?.timezone);
	return m < NIGHT_END && m >= endOfServiceMinute(t, city?.timezone);
};
/** Kept for callers that ask whether it's the dead of night. */
export const isNight = serviceOver;

/** The moment tonight's service ends, or `t` itself if it already has. */
export function serviceEnd(t: number, city?: Night): number {
	if (city?.allNight) return Number.POSITIVE_INFINITY;
	if (serviceOver(t, city)) return t;
	const m = bostonMinute(t, city?.timezone);
	const end = endOfServiceMinute(t, city?.timezone);
	return m < NIGHT_END ? t + (end - m) * 60_000 : t + (1440 - m + end) * 60_000;
}

/** When cargo can move again, if `t` falls after the last trains; otherwise `t`. */
export function afterNight(t: number, city?: Night): number {
	if (city?.allNight) return t;
	const m = bostonMinute(t, city?.timezone);
	return serviceOver(t, city) ? t + (NIGHT_END - m) * 60_000 : t;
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

/** A moment as a clock time in a city's zone, for messages: "5:12 am". */
export function clockWords(t: number, zone: string = DEFAULT_ZONE): string {
	return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(t)).toLowerCase().replace(':00', '');
}

/** "12:30 am" or "1 am": tonight's end of service, for messages. */
export function endOfServiceWords(t: number, zone?: string): string {
	return endOfServiceMinute(t, zone) === 60 ? '1 am' : '12:30 am';
}

/** What a shipment pays if it is delivered `minutes` after it was accepted. */

// ---------- service day, objectives, weekly ledger ----------

const days = new Map<string, Intl.DateTimeFormat>();
/**
 * The service day in a city's zone: trains after midnight still belong to yesterday until 4 am, as in the
 * timetables. A city's own work (its board, its jobs) goes by its zone; the company's (rent, its week) by its home city's.
 */
export function dayOf(now: number, zone: string = DEFAULT_ZONE): string {
	let f = days.get(zone);
	if (!f) days.set(zone, (f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })));
	return f.format(new Date(now - 4 * 3600_000)); // en-CA formats as YYYY-MM-DD
}

export function hash(str: string): number {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
	return h >>> 0;
}
