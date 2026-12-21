import { describe, expect, it } from 'vitest';
import { fixtureNet } from './game/fixtures';
import { hopMinutes, placeWords, trainPlace } from './trainplace';

const net = fixtureNet();
const T = Date.parse('2026-12-21T17:00:00Z');
const v = (status: string, extra: Partial<Parameters<typeof trainPlace>[1]> = {}) => ({ routeId: 'A', status, stop: 'a3', prevStop: 'a2', updatedAt: T, ...extra });

describe('where a train most likely is', () => {
	it('takes a stop or an arrival as reported', () => {
		expect(trainPlace(net, v('STOPPED_AT'), T + 60_000)).toEqual({ kind: 'at', station: 'a3' });
		expect(trainPlace(net, v('INCOMING_AT'), T)).toEqual({ kind: 'arriving', station: 'a3' });
	});

	it('places a train on its way by when it left: leaving, then between, then arriving once a hop has passed', () => {
		const hop = hopMinutes(net, 'a2', 'a3', 'A') * 60_000;
		const moving = v('IN_TRANSIT_TO', { leftAt: T });
		expect(trainPlace(net, moving, T + 5_000)?.kind).toBe('leaving');
		expect(trainPlace(net, moving, T + 30_000)?.kind).toBe(hop > 30_000 ? 'between' : 'arriving');
		expect(trainPlace(net, moving, T + hop + 1)).toEqual({ kind: 'arriving', station: 'a3' });
		expect(placeWords(net, moving, T + 5_000)).toMatch(/^leaving /);
	});

	it('never says "at" the station a train has left', () => {
		for (const dt of [0, 10_000, 60_000, 600_000]) expect(trainPlace(net, v('IN_TRANSIT_TO', { leftAt: T }), T + dt)?.kind).not.toBe('at');
	});
});

describe('where a train is, by its predicted arrivals', () => {
	const moving = (arrivals: [string, number][], extra = {}) => v('IN_TRANSIT_TO', { leftAt: T - 10 * 60_000, arrivals, ...extra });

	it('is arriving within half a minute of its predicted arrival, or past it', () => {
		expect(trainPlace(net, moving([['a3', T + 25_000]]), T)).toEqual({ kind: 'arriving', station: 'a3' });
		expect(trainPlace(net, moving([['a3', T - 20_000]]), T)).toEqual({ kind: 'arriving', station: 'a3' });
		expect(placeWords(net, moving([['a3', T + 25_000]]), T)).toMatch(/^arriving at /);
	});

	it('is still between stations while its arrival is further off, however long ago it left', () => {
		// Left ten minutes ago: the estimate alone would say arriving long since.
		expect(trainPlace(net, moving([['a3', T + 90_000], ['a4', T + 200_000]]), T)).toEqual({ kind: 'between', from: 'a2', to: 'a3' });
		expect(trainPlace(net, v('INCOMING_AT', { leftAt: T - 60_000, arrivals: [['a3', T + 90_000]] }), T)?.kind).toBe('between');
		expect(trainPlace(net, v('INCOMING_AT', { leftAt: T - 60_000, arrivals: [['a3', T + 50_000]] }), T)?.kind).toBe('arriving');
	});

	it('has left a station its predictions have moved on from, though the report still says it is there', () => {
		expect(trainPlace(net, v('STOPPED_AT', { arrivals: [['a4', T + 100_000]] }), T)).toEqual({ kind: 'between', from: 'a3', to: 'a4' });
		expect(trainPlace(net, v('STOPPED_AT', { arrivals: [['a4', T + 10_000]] }), T)).toEqual({ kind: 'arriving', station: 'a4' });
		expect(trainPlace(net, v('STOPPED_AT', { arrivals: [['a3', T - 60_000], ['a4', T + 100_000]] }), T)).toEqual({ kind: 'at', station: 'a3' });
	});

	it('falls back to the estimate without predictions', () => {
		expect(trainPlace(net, moving([]), T)).toEqual({ kind: 'arriving', station: 'a3' });
		expect(trainPlace(net, v('IN_TRANSIT_TO', { leftAt: T }), T + 5_000)?.kind).toBe('leaving');
	});
});
