// What a job's minutes are worth, on Boston's real timetable: the ride and an ordinary wait, not the hours
// between trains at a stop where few call; and a late train's job only while a train can still make it.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { useSchedule } from '../schedule';
import { liveContracts } from './contracts';
import { basePay, type AlertView, type Contract } from './engine';
import { buildGraph, estimateMinutes, paidMinutes, plan, type Graph } from './routing';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../../../static/data/cities/boston/${f}`, import.meta.url), 'utf8'));
let net: Network;
let g: Graph;
beforeAll(() => {
	net = { ...read('network.json'), schedule: read('schedule.json') } as Network;
	useSchedule(net.schedule);
	g = buildGraph(net);
});

const DAY = '2026-12-15';
const late = (n: number): AlertView => ({ id: `late${n}`, effect: 'DELAY', severity: 5, routes: ['CR-Fitchburg'], stops: [], short: 'Delays', lifecycle: 'ONGOING' });
const jobs = (iso: string) =>
	Array.from({ length: 120 }, (_, n) => liveContracts(net, g, DAY, [late(n)], [], Date.parse(iso)).find((c) => c.event?.type === 'delay')).filter((c): c is Contract => !!c);

describe('what a job is paid by', () => {
	it('counts an ordinary wait whole and no more than an hour of a rare train’s', () => {
		const often = plan(net, g, 'place-pktrm', 'place-harsq')!;
		expect(paidMinutes(often, 3)).toBe(estimateMinutes(often, 3));
		const rare = plan(net, g, 'place-portr', 'place-FR-0147')!; // Silver Hill: a few trains a day
		expect(paidMinutes(rare, 3)).toBeLessThan(120);
		expect(paidMinutes(rare, 3)).toBeLessThanOrEqual(estimateMinutes(rare, 3));
	});

	it('pays a late train’s job for its trip, wherever it goes', () => {
		const all = jobs(`${DAY}T16:00:00-05:00`);
		expect(all.length).toBeGreaterThan(20);
		for (const c of all) expect(basePay({ ...c, crates: 14 })).toBeLessThan(600);
	});

	it('offers a late train’s job only while a train can make its deadline', () => {
		const day = jobs(`${DAY}T16:00:00-05:00`);
		const night = jobs(`${DAY}T21:56:00-05:00`);
		expect(night.length).toBeLessThan(day.length);
		for (const c of night) {
			const at = Date.parse(`${DAY}T21:56:00-05:00`);
			expect(estimateMinutes(plan(net, g, c.from, c.to, { at })!, 3, at)).toBeLessThanOrEqual(c.windowMin);
		}
		expect(jobs('2026-12-16T02:00:00-05:00')).toEqual([]);
	});
});
