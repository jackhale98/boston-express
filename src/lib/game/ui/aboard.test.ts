import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Vehicle } from '../../feed';
import type { Network } from '../../network.svelte';
import { buildGraph, plan } from '../routing';
import { otherTrains, plannedLines } from './aboard';

const net = JSON.parse(readFileSync(new URL('../../../../static/data/cities/boston/network.json', import.meta.url), 'utf8')) as Network;
const legs = plan(net, buildGraph(net), 'place-forhl', 'place-harsq')!;
const train = (id: string, routeId: string, stop: string, o: Partial<Vehicle> = {}): Vehicle => {
	const leg = legs.find((l) => l.routeId === routeId);
	return {
		id, label: id, routeId, direction: leg?.accept[0]?.direction ?? 0, lat: 0, lon: 0, bearing: 0, status: 'IN_TRANSIT_TO', stop, prevStop: null,
		headsign: '', tripId: null, updatedAt: 0, carriages: [], occupancy: null, ...o
	} as Vehicle;
};
const lot = (leg = 0, vehicleId = 'messenger') => ({ legs, leg, at: legs[leg].from, vehicleId });
const change = legs[1].from;

describe('which train the player is on', () => {
	it('rides Orange, then Red', () => expect(legs.map((l) => l.routeId)).toEqual(['Orange', 'Red']));

	it('lists each line of the trip by itself, however many buses stand at the start', () => {
		const buses = Array.from({ length: 14 }, (_, i) => train(`bus${i}`, '39', 'place-forhl', { status: 'STOPPED_AT' }));
		const lines = plannedLines(lot(), [...buses, train('o1', 'Orange', legs[0].stops[1]), train('r1', 'Red', change)]);
		expect(lines.map((l) => [l.routeId, l.trains.map((t) => t.v.id)])).toEqual([
			['Orange', ['o1']],
			['Red', ['r1']]
		]);
	});

	it('puts the train at the platform where they change first, then the one just gone', () => {
		const red = plannedLines(lot(0, 'o1'), [
			train('far', 'Red', legs[1].stops[3]),
			train('coming', 'Red', change),
			train('gone', 'Red', legs[1].stops[1]),
			train('here', 'Red', change, { status: 'STOPPED_AT' })
		])[1];
		expect(red.trains.map((t) => t.v.id)).toEqual(['here', 'gone', 'coming', 'far']);
		expect(red.trains[0].at).toBeUndefined();
	});

	it('lets a wrong tap be put right: back on the first line, from where it was boarded', () => {
		const orange = plannedLines(lot(1, 'r1'), [train('o1', 'Orange', legs[0].stops[2])])[0];
		expect(orange.trains).toMatchObject([{ v: { id: 'o1' }, at: 'place-forhl' }]);
	});

	it('offers other lines where their train is now, rail before buses', () => {
		const on = train('o1', 'Orange', 'place-haecl', { prevStop: 'place-state' });
		const got = otherTrains(net, lot(0, 'o1'), [on, train('b', '39', 'place-forhl', { status: 'STOPPED_AT' }), train('g', 'Green-D', 'place-haecl', { status: 'STOPPED_AT' }), train('elsewhere', 'Blue', 'place-wondl')]);
		expect(got.map((t) => [t.v.id, t.at])).toEqual([
			['g', 'place-haecl'],
			['b', 'place-forhl']
		]);
	});
});
