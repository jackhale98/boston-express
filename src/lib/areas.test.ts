import { describe, expect, it } from 'vitest';
import { areaAt, featuresFrom, inPolygon, nycResidential, plainArea } from './areas';

const square = (x: number, y: number, s = 0.01): [number, number][] => [
	[x, y],
	[x + s, y],
	[x + s, y + s],
	[x, y + s],
	[x, y]
];

describe('station areas', () => {
	it('names neighbourhoods the way riders say them', () => {
		expect(plainArea('Upper East Side-Carnegie Hill')).toBe('Upper East Side');
		expect(plainArea('Harlem (North)')).toBe('Harlem');
		expect(plainArea('Midtown South-Flatiron-Union Square')).toBe('Midtown South');
		expect(plainArea('Bedford-Stuyvesant (West)')).toBe('Bedford-Stuyvesant');
		expect(plainArea('Park Slope')).toBe('Park Slope');
	});

	it('finds the area a station stands in, holes and all, and the nearest for one just outside', () => {
		const geo = {
			features: [
				{ properties: { ntaname: 'Harlem (South)', boroname: 'Manhattan' }, geometry: { type: 'Polygon', coordinates: [square(-73.95, 40.8), square(-73.946, 40.804, 0.002)] } },
				{ properties: { ntaname: 'Astoria (Central)', boroname: 'Queens' }, geometry: { type: 'MultiPolygon', coordinates: [[square(-73.92, 40.76)]] } }
			]
		};
		const fs = featuresFrom(geo, 'ntaname', 'boroname');
		expect(fs.map((f) => `${f.name}, ${f.borough}`)).toEqual(['Harlem, Manhattan', 'Astoria, Queens']);
		expect(inPolygon(-73.945, 40.801, fs[0].polygons[0])).toBe(true);
		expect(inPolygon(-73.945, 40.805, fs[0].polygons[0])).toBe(false); // in the hole
		expect(areaAt(-73.915, 40.765, fs)?.name).toBe('Astoria');
		expect(areaAt(-73.9205, 40.765, fs)?.name).toBe('Astoria'); // a few dozen metres outside
		expect(areaAt(-74.5, 40.0, fs)).toBeNull();
	});

	it('gives a station by a park the neighbourhood beside it', () => {
		const geo = {
			features: [
				{ properties: { ntaname: 'Central Park', boroname: 'Manhattan', ntatype: '9' }, geometry: { type: 'Polygon', coordinates: [square(-73.97, 40.78)] } },
				{ properties: { ntaname: 'Upper West Side (Central)', boroname: 'Manhattan', ntatype: '0' }, geometry: { type: 'Polygon', coordinates: [square(-73.9805, 40.78)] } }
			]
		};
		const fs = featuresFrom(geo, 'ntaname', 'boroname', nycResidential);
		expect(areaAt(-73.9698, 40.785, fs)?.name).toBe('Upper West Side');
	});
});
