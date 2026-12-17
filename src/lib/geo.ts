export type LngLat = [number, number];

const R = 6371; // km

/** Great-circle distance in kilometres. */
export function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
	const toRad = Math.PI / 180;
	const dLat = (bLat - aLat) * toRad;
	const dLon = (bLon - aLon) * toRad;
	const s =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(aLat * toRad) * Math.cos(bLat * toRad) * Math.sin(dLon / 2) ** 2;
	return 2 * R * Math.asin(Math.sqrt(s));
}

/** Decode a Google encoded polyline (as served by the MBTA /shapes endpoint) to [lng, lat] pairs. */
export function decodePolyline(str: string): LngLat[] {
	const out: LngLat[] = [];
	let index = 0,
		lat = 0,
		lng = 0;
	while (index < str.length) {
		let result = 0,
			shift = 0,
			b: number;
		do {
			b = str.charCodeAt(index++) - 63;
			result |= (b & 0x1f) << shift;
			shift += 5;
		} while (b >= 0x20);
		lat += result & 1 ? ~(result >> 1) : result >> 1;
		result = 0;
		shift = 0;
		do {
			b = str.charCodeAt(index++) - 63;
			result |= (b & 0x1f) << shift;
			shift += 5;
		} while (b >= 0x20);
		lng += result & 1 ? ~(result >> 1) : result >> 1;
		out.push([lng / 1e5, lat / 1e5]);
	}
	return out;
}

/** Drop points closer than `minDeg` to the previous kept point; enough to shrink shapes ~5x. */
export function thin(points: LngLat[], minDeg = 0.0004): LngLat[] {
	if (points.length < 3) return points;
	const out: LngLat[] = [points[0]];
	for (let i = 1; i < points.length - 1; i++) {
		const [x, y] = points[i];
		const [px, py] = out[out.length - 1];
		if (Math.abs(x - px) + Math.abs(y - py) >= minDeg) out.push([+x.toFixed(5), +y.toFixed(5)]);
	}
	out.push(points[points.length - 1]);
	return out;
}
