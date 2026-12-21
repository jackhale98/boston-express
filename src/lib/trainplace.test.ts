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
