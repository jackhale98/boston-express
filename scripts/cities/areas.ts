// Adds each station's neighbourhood and borough to a city network, from a GeoJSON of neighbourhood
// boundaries. If the boundaries couldn't be fetched, keeps the areas the last build had.
//   node scripts/cities/areas.ts <network.json> <areas.geojson|-> [previous network.json] [name key] [borough key]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { areaAt, featuresFrom, nycResidential } from '../../src/lib/areas.ts';
import type { Network } from '../../src/lib/netbuild.ts';

const [netPath, geoPath, prevPath, nameKey = 'ntaname', boroughKey = 'boroname'] = process.argv.slice(2);
const net = JSON.parse(readFileSync(netPath, 'utf8')) as Network;
const prev = prevPath && existsSync(prevPath) ? (JSON.parse(readFileSync(prevPath, 'utf8')) as Network) : null;

let features: ReturnType<typeof featuresFrom> = [];
if (geoPath && geoPath !== '-' && existsSync(geoPath)) {
	try {
		features = featuresFrom(JSON.parse(readFileSync(geoPath, 'utf8')), nameKey, boroughKey, nycResidential);
	} catch (e) {
		console.error(`areas: couldn't read ${geoPath}: ${(e as Error).message}`);
	}
}

let found = 0,
	kept = 0,
	none = 0;
for (const st of Object.values(net.stations)) {
	const f = features.length ? areaAt(st.lon, st.lat, features) : null;
	if (f) {
		st.area = f.name;
		st.borough = f.borough;
		found++;
		continue;
	}
	const old = prev?.stations[st.id];
	if (old?.area) {
		st.area = old.area;
		st.borough = old.borough;
		kept++;
	} else none++;
}
writeFileSync(netPath, JSON.stringify(net));
console.error(`areas: ${found} stations placed from ${features.length} areas, ${kept} kept from the last build, ${none} without one`);
