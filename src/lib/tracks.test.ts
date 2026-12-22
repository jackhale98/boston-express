import { describe, expect, it } from 'vitest';
import type { Network } from './netbuild';
import { alongOf, cut, onLine, pointAt, rideAlong, section, trackOf, type Pt } from './tracks';

// A line that runs east, turns a corner to the north, and has three stations; a second line with no path drawn.
const at = (lon: number, lat: number) => ({ lon, lat });
const net = {
	stations: { A: at(-71, 42.3), B: at(-70.97, 42.3), C: at(-70.95, 42.33) },
	shapes: { L: [[[-71.01, 42.3], [-70.95, 42.3], [-70.95, 42.34]]] }
} as unknown as Network;
const STOPS = ['A', 'B', 'C'];
const train = (lon: number, lat: number, stop: string | null, status = 'IN_TRANSIT_TO') => ({ lon, lat, stop, status }) as never;

describe('a line’s path between stations', () => {
	it('follows the drawn line round the corner, either way', () => {
		const s = section(net, 'L', 'B', 'C');
		expect(s[0]).toEqual([-70.97, 42.3]);
		expect(s).toContainEqual([-70.95, 42.3]);
		expect(section(net, 'L', 'C', 'B')).toEqual([...s].reverse());
	});
	it('goes straight where nothing is drawn', () => {
		expect(section(net, 'WALK', 'A', 'C')).toHaveLength(2);
	});
	it('knows where each station is along a leg', () => {
		const t = trackOf(net, 'L', STOPS)!;
		expect(t.stops).toHaveLength(3);
		expect(t.stops[0]).toBe(0);
		expect(t.stops[2]).toBeCloseTo(t.length);
		expect(trackOf(net, 'L', ['A'])).toBeNull();
	});
	it('reaches a station that stands off the track', () => {
		const off = { ...net, stations: { ...net.stations, A: at(-71, 42.302) } } as unknown as Network;
		const t = trackOf(off, 'L', STOPS)!;
		expect(t.pts[0]).toEqual([-71, 42.302]);
		expect(pointAt(t, t.stops[1])[0]).toBeCloseTo(-70.97);
		expect(pointAt(t, t.stops[2])[1]).toBeCloseTo(42.33);
	});
});

describe('a train on its leg', () => {
	const t = trackOf(net, 'L', STOPS)!;
	const close = (a: Pt, b: Pt) => (expect(a[0]).toBeCloseTo(b[0], 4), expect(a[1]).toBeCloseTo(b[1], 4));
	it('is on the track nearest where it was reported, and the two parts of the line meet there', () => {
		const k = rideAlong(t, STOPS, train(-70.949, 42.31, 'C'));
		close(pointAt(t, k), [-70.95, 42.31]);
		close(cut(t, 0, k).at(-1)!, pointAt(t, k));
		close(cut(t, k, t.length)[0], pointAt(t, k));
	});
	it('stands at the platform when it is stopped there', () => {
		expect(rideAlong(t, STOPS, train(-70.968, 42.301, 'B', 'STOPPED_AT'))).toBe(t.stops[1]);
	});
	it('stays between the stations the words name', () => {
		expect(rideAlong(t, STOPS, train(-70.99, 42.3, 'C'))).toBeCloseTo(t.stops[1]);
		expect(rideAlong(t, STOPS, train(-71.005, 42.3, 'A'))).toBe(0);
	});
	it('is placed by position alone when its next stop is not on the leg', () => {
		expect(rideAlong(t, STOPS, train(-70.97, 42.3, 'Z'))).toBeCloseTo(t.stops[1]);
	});
	it('that reports only halfway between stations is put on the line, and one far off it is left alone', () => {
		const p = onLine(net, { routeId: 'L', prevStop: 'B', stop: 'C', status: 'IN_TRANSIT_TO', lon: -70.96, lat: 42.315 });
		expect(alongOf(t, p).off).toBeLessThan(0.001);
		expect(onLine(net, { routeId: 'L', prevStop: 'B', stop: 'C', status: 'IN_TRANSIT_TO', lon: -71.2, lat: 42.5 })).toEqual([-71.2, 42.5]);
	});
});
