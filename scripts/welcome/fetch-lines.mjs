// Fetches the line drawings the front page's hero map is made from: subway, Silver Line and ferry
// shapes with their stations, straight from the MBTA. Run by .github/workflows/welcome-map.yml
// (the build machines can reach the MBTA); scripts/welcome/hero.py then draws the picture.
//   node scripts/welcome/fetch-lines.mjs > lines.json
const BASE = 'https://api-v3.mbta.com';
const KEY = process.env.MBTA_API_KEY;

async function get(path, params) {
	const u = new URL(BASE + path);
	for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
	if (KEY) u.searchParams.set('api_key', KEY);
	for (let attempt = 0; ; attempt++) {
		const res = await fetch(u, { headers: { accept: 'application/vnd.api+json' } });
		if (res.ok) return res.json();
		if (res.status === 429 && attempt < 5) {
			await new Promise((r) => setTimeout(r, 15_000));
			continue;
		}
		throw new Error(`${res.status} ${u}`);
	}
}

const SILVER = ['741', '742', '743', '746', '749', '751'];
const routesDoc = await get('/routes', { 'filter[type]': '0,1,4', 'fields[route]': 'color,short_name,long_name,type' });
const silverDoc = await get('/routes', { 'filter[id]': SILVER.join(','), 'fields[route]': 'color,short_name,long_name,type' });
const routes = [...routesDoc.data, ...silverDoc.data].map((r) => ({
	id: r.id,
	name: r.attributes.short_name || r.attributes.long_name,
	color: `#${r.attributes.color}`,
	mode: r.attributes.type === 4 ? 'ferry' : SILVER.includes(r.id) ? 'silver' : r.attributes.type === 0 ? 'light' : 'subway',
	shapes: []
}));

for (const r of routes) {
	const doc = await get('/route_patterns', {
		'filter[route]': r.id,
		include: 'representative_trip.shape',
		'fields[shape]': 'polyline',
		'fields[trip]': '',
		'fields[route_pattern]': 'typicality'
	});
	const shapes = new Map((doc.included ?? []).filter((x) => x.type === 'shape').map((x) => [x.id, x.attributes.polyline]));
	const tripShape = new Map((doc.included ?? []).filter((x) => x.type === 'trip').map((x) => [x.id, x.relationships?.shape?.data?.id]));
	for (const p of doc.data) {
		if (p.attributes.typicality > 2) continue;
		const s = shapes.get(tripShape.get(p.relationships?.representative_trip?.data?.id));
		if (s && !r.shapes.includes(s)) r.shapes.push(s);
	}
}

const stations = {};
for (const r of routes) {
	const doc = await get('/stops', { 'filter[route]': r.id, 'fields[stop]': 'name,latitude,longitude' });
	for (const s of doc.data) {
		const st = (stations[s.id] ??= { id: s.id, name: s.attributes.name, lat: s.attributes.latitude, lon: s.attributes.longitude, routes: [] });
		st.routes.push(r.id);
	}
}

process.stdout.write(JSON.stringify({ fetchedAt: new Date().toISOString(), routes, stations: Object.values(stations) }));
