import { describe, expect, it } from 'vitest';
import { pathOf, roomOf, roomHref, tabOf, networkView, samePage, fullWidth, JOBS, ON_THE_WAY } from './nav.ts';

describe('the app’s addresses', () => {
	it('read a route without its room or anchor', () => {
		expect(pathOf('')).toBe('/');
		expect(pathOf('#/')).toBe('/');
		expect(pathOf('#/?room=depot')).toBe('/');
		expect(pathOf('#/jobs')).toBe('/jobs');
		expect(pathOf('#/almanac#rank')).toBe('/almanac');
		expect(pathOf('#/line/red?x=1')).toBe('/line/red');
	});

	it('open a room over the building, and only a real one', () => {
		expect(roomOf(roomHref('porters'))).toBe('porters');
		expect(roomOf('#/?room=maproom&x=1')).toBe('maproom');
		expect(roomOf(roomHref('move'))).toBe('move');
		expect(roomOf('#/?room=attic')).toBeNull();
		expect(roomOf('#/?room=constructor')).toBeNull();
		expect(roomOf('#/jobs?room=porters')).toBeNull();
		expect(roomOf('#/')).toBeNull();
	});

	it('light the right tab, old addresses included', () => {
		expect(tabOf('/')).toBe('office');
		expect(tabOf(pathOf(JOBS))).toBe('office');
		expect(tabOf(pathOf(ON_THE_WAY))).toBe('office');
		expect(tabOf('/express')).toBe('office');
		for (const v of ['/board', '/timetable', '/almanac', '/network', '/line/red', '/train/t1', '/station/park']) expect(tabOf(v), v).toBe('network');
		expect(tabOf('/passport')).toBe('passport');
		expect(tabOf('/settings')).toBeNull();
		expect(tabOf('/boardwalk')).toBeNull();
	});

	it('know the Network’s views', () => {
		expect(networkView('/board')).toBe('board');
		expect(networkView('/timetable')).toBe('timetable');
		expect(networkView('/almanac')).toBe('almanac');
		expect(networkView('/line/red')).toBeNull();
	});

	it('keep a room change on the same page, and give the Office the full width', () => {
		expect(samePage('#/', '#/?room=depot')).toBe(true);
		expect(samePage('#/', '#/jobs')).toBe(false);
		expect(fullWidth('/jobs')).toBe(true);
		expect(fullWidth('/almanac')).toBe(false);
	});
});
