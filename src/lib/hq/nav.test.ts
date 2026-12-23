import { describe, expect, it } from 'vitest';
import { pathOf, roomOf, roomHref, tabOf, networkView, samePage, fullWidth, backTo, jobHref, jobOf, JOBS, ON_THE_WAY, TELEGRAPH } from './nav.ts';

describe('the app’s addresses', () => {
	it('name a shipment, as notifications do', () => {
		expect(jobHref('S7')).toBe('#/on-the-way?job=S7');
		expect(jobOf(jobHref('a b&c'))).toBe('a b&c');
		expect(jobOf('#/on-the-way')).toBeNull();
		expect(jobOf('#/jobs?job=S7')).toBeNull();
	});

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
		expect(roomOf(roomHref('pieces'))).toBe('pieces');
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
		expect(fullWidth('/board')).toBe(true);
		expect(fullWidth('/line/Red')).toBe(true);
		expect(fullWidth('/timetable')).toBe(false);
		expect(fullWidth('/almanac')).toBe(false);
	});

	it('keep a way back from a station or a train to the Office screen it came from', () => {
		expect(backTo('#/on-the-way', '#/station/place-pktrm', null)).toEqual({ href: ON_THE_WAY, label: 'On the way' });
		expect(backTo('#/jobs', '#/train/y1234', null)).toEqual({ href: JOBS, label: 'Jobs' });
		expect(backTo('#/', '#/station/place-pktrm', null)).toEqual({ href: '#/', label: 'Office' });
		// A room's sheet closes before the page changes: its address comes separately.
		expect(backTo('#/', '#/station/place-pktrm', null, roomHref('maproom'))).toEqual({ href: roomHref('maproom'), label: 'Map room' });
		expect(backTo('#/', '#/station/x', null, TELEGRAPH)).toEqual({ href: TELEGRAPH, label: 'Telegraph' });
		expect(backTo('#/?room=parlour', '#/station/x', null)).toEqual({ href: roomHref('parlour'), label: 'Parlour' });
		expect(backTo('#/?room=move', '#/station/x', null)).toEqual({ href: '#/', label: 'Office' });
		// On from a station to a train, or a line, it is kept.
		const kept = { href: ON_THE_WAY, label: 'On the way' };
		expect(backTo('#/station/place-pktrm', '#/train/y1234', kept)).toBe(kept);
		expect(backTo('#/train/y1234', '#/line/Red', kept)).toBe(kept);
		// From the Network's views, the Passport, or straight in: none, as before.
		for (const from of ['#/board', '#/timetable', '#/almanac', '#/passport', '#/settings', null]) expect(backTo(from, '#/station/place-pktrm', kept), String(from)).toBeNull();
		// Anywhere but a station, train or line: none.
		expect(backTo('#/on-the-way', '#/board', kept)).toBeNull();
		expect(backTo('#/station/x', '#/on-the-way', kept)).toBeNull();
	});
});
