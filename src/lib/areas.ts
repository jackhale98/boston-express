// Which neighbourhood and borough a station stands in, from published neighbourhood boundaries. Used when
// a city's network is built (scripts/cities/areas.ts), so the passport can say "86 St, Upper East Side".

type Ring = [number, number][]; // [lon, lat]
type Polygon = Ring[]; // outer ring, then holes
export interface AreaFeature {
	name: string;
	borough: string;
	polygons: Polygon[];
}

/** Ray casting: is the point inside the ring? */
function inRing(lon: number, lat: number, ring: Ring): boolean {
	let inside = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i];
		const [xj, yj] = ring[j];
		if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
	}
	return inside;
}

export function inPolygon(lon: number, lat: number, poly: Polygon): boolean {
	return poly.length > 0 && inRing(lon, lat, poly[0]) && !poly.slice(1).some((hole) => inRing(lon, lat, hole));
}

/**
 * A neighbourhood name the way people say it. New York's tabulation areas join neighbours with hyphens and
 * split big ones into parts ("Upper East Side-Carnegie Hill", "Harlem (North)"): the first name is the one
 * riders use.
 */
/** Neighbourhoods whose own name has a hyphen in it. */
const HYPHENATED = ['Bedford-Stuyvesant', 'Prospect-Lefferts Gardens'];

export function plainArea(name: string): string {
	const kept = HYPHENATED.find((h) => name.startsWith(h));
	if (kept) return kept;
	return name
		.replace(/\s*\([^)]*\)\s*/g, ' ')
		.split(/-(?=[A-Z])/)[0]
		.replace(/\s+/g, ' ')
		.trim();
}

/** The area a point falls in; a point just outside every boundary (a station on a pier) takes the nearest. */
export function areaAt(lon: number, lat: number, features: AreaFeature[]): AreaFeature | null {
	for (const f of features) if (f.polygons.some((p) => inPolygon(lon, lat, p))) return f;
	let best: AreaFeature | null = null;
	let bestD = Infinity;
	for (const f of features)
		for (const p of f.polygons)
			for (const [x, y] of p[0]) {
				const d = (x - lon) ** 2 + (y - lat) ** 2;
				if (d < bestD) {
					bestD = d;
					best = f;
				}
			}
	// About a kilometre: farther than that, it isn't in any of these places.
	return bestD < 0.0001 ? best : null;
}

/**
 * New York's tabulation areas include parks, airports and cemeteries (type other than 0). A station on Central
 * Park West stands in the Upper West Side, not in the park, so those are left out and the nearest
 * neighbourhood takes the station.
 */
export const nycResidential = (p: Record<string, unknown>) => p.ntatype === undefined || String(p.ntatype) === '0';

/** GeoJSON Polygon or MultiPolygon features into AreaFeatures, with the given property names. */
export function featuresFrom(
	geojson: { features: { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } | null }[] },
	nameKey: string,
	boroughKey: string,
	keep: (props: Record<string, unknown>) => boolean = () => true
): AreaFeature[] {
	const out: AreaFeature[] = [];
	for (const f of geojson.features) {
		if (!f.geometry || !keep(f.properties)) continue;
		const name = String(f.properties[nameKey] ?? f.properties[nameKey.toLowerCase()] ?? '');
		const borough = String(f.properties[boroughKey] ?? f.properties[boroughKey.toLowerCase()] ?? '');
		if (!name) continue;
		const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates as Polygon] : f.geometry.type === 'MultiPolygon' ? (f.geometry.coordinates as Polygon[]) : [];
		if (polygons.length) out.push({ name: plainArea(name), borough, polygons });
	}
	return out;
}
