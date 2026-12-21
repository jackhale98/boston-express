// Day or dusk in the city: the sun's height over its centre at a moment, near enough for lamps (a degree or so).
// The building's lamps come on once the sun is low.

const RAD = Math.PI / 180;

/** The sun's altitude in degrees at `t` (ms) over a place. */
export function sunAltitude(t: number, lat: number, lon: number): number {
	const d = t / 86_400_000 - 10_957.5; // days since J2000
	const g = (357.529 + 0.98560028 * d) * RAD;
	const q = 280.459 + 0.98564736 * d;
	const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
	const e = (23.439 - 0.00000036 * d) * RAD;
	const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
	const dec = Math.asin(Math.sin(e) * Math.sin(l));
	const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
	const ha = (gmst * 15 + lon) * RAD - ra;
	return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha)) / RAD;
}

/** Dusk and night: the sun under four degrees, when the lamps are lit. */
export const isDusk = (t: number, at: { lat: number; lon: number }) => sunAltitude(t, at.lat, at.lon) < 4;
