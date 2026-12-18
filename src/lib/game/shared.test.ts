import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { buildGraph, legRouteIds, options, plan, riskFor, waitFor, WAIT } from './routing';

const net = JSON.parse(readFileSync(new URL('../../../static/data/cities/nyc/network.json', import.meta.url), 'utf8')) as Network;
const g = buildGraph(net);
const key = (legs: { routeId: string; mode: never; accept: never; from: string; to: string }[]) =>
	legs.map((l) => `${legRouteIds(l).sort().join('+')}:${l.from}:${l.to}`).join('/');

describe('shared track', () => {
	it('treats the Lexington Avenue trains between 125 St and Grand Central as one service', () => {
		const legs = plan(net, g, 'nyc:621', 'nyc:631')!;
		expect(legs).toHaveLength(1);
		expect(legRouteIds(legs[0])).toEqual(expect.arrayContaining(['nyc:4', 'nyc:5', 'nyc:6']));
		expect(waitFor(legs[0])).toBeLessThan(WAIT.subway);
		// The same stretch on any of its routes carries the same risk.
		const other = legs.map((l) => ({ ...l, routeId: l.routeId === 'nyc:4' ? 'nyc:6' : 'nyc:4' }));
		expect(riskFor(other)).toBeCloseTo(riskFor(legs), 6);
	});

	it('never offers the same trip twice under two route names', () => {
		const opts = options(net, g, 'nyc:621', 'nyc:631');
		const sigs = opts.map((o) => `${o.service}|${key(o.legs as never)}`);
		expect(new Set(sigs).size).toBe(sigs.length);
	});
});
