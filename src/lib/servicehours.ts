// A line's service through the day at one station, in a few words an hour (components/LineHours.svelte).
import type { ServiceHours } from './schedule';

/** An hour of the clock, 0 to 23: "7 am". */
export const hourWords = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
/** Minutes after a service day's midnight (may pass 1440) as a clock time. */
export function minuteWords(m: number): string {
	const h = Math.floor(m / 60) % 24;
	return `${h % 12 || 12}:${String(Math.floor(m) % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/**
 * What a rider would want to know of an hour: the next train where none leaves in it, the first or last in the hour
 * service starts or ends, the times themselves where only one or two go, and otherwise how often they come.
 */
export function serviceWords(day: ServiceHours, hour: number): { text: string; none?: boolean } {
	const n = day.counts[hour];
	const from = (hour < 4 ? hour + 24 : hour) * 60;
	const within = (m: number) => m >= from && m < from + 60;
	if (!n) {
		const next = day.at.find((m) => m >= from) ?? (day.first >= from ? day.first : undefined);
		return { text: next === undefined ? 'done for today' : `next ${minuteWords(next)}`, none: true };
	}
	const allNight = day.counts.every((c) => c > 0);
	if (!allNight && within(day.first)) return { text: `from ${minuteWords(day.first)}` };
	if (!allNight && within(day.last)) return { text: `until ${minuteWords(day.last)}` };
	const times = n <= 2 ? day.at.filter(within) : [];
	if (times.length === 1) return { text: minuteWords(times[0]) };
	if (times.length) return { text: times.map((m) => minuteWords(m).replace(/ [ap]m$/, '')).join(', ') };
	return { text: `every ${Math.max(1, Math.round(60 / n))} min` };
}
