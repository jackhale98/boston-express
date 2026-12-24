import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALIASES, stationMatch } from './stationNames';

describe('station search', () => {
	it('finds a station by its own name, from the start of any word', () => {
		expect(stationMatch('place-pktrm', 'Park Street', 'park')).toBe('Park Street');
		expect(stationMatch('place-pktrm', 'Park Street', 'street')).toBe('Park Street');
		expect(stationMatch('Boat-Hingham', 'Hingham (Hewitts Cove)', 'hewitts')).toBe('Hingham (Hewitts Cove)');
		expect(stationMatch('place-pktrm', 'Park Street', 'ark')).toBe('');
		expect(stationMatch('place-pktrm', 'Park Street', '')).toBe('Park Street');
	});

	it('finds the piers and the airport by the names riders know them by', () => {
		expect(stationMatch('place-aqucl', 'Aquarium', 'Long Wharf')).toBe('Long Wharf');
		expect(stationMatch('place-aqucl', 'Aquarium', 'wharf')).toBe('Long Wharf');
		expect(stationMatch('place-north', 'North Station', 'lovejoy')).toBe('Lovejoy Wharf');
		expect(stationMatch('place-aport', 'Airport', 'logan')).toBe('Logan Airport');
		expect(stationMatch('place-aqucl', 'Aquarium', 'aqua')).toBe('Aquarium');
	});

	it('names only stations the Boston network has', () => {
		const net = JSON.parse(readFileSync('static/data/cities/boston/network.json', 'utf8')) as { stations: Record<string, unknown> };
		// A dock may be out of season on the night the network is built.
		expect(Object.keys(ALIASES).filter((id) => !net.stations[id]).length).toBeLessThanOrEqual(2);
	});
});
