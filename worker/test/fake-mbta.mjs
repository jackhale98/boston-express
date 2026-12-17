// A tiny stand-in for the MBTA V3 API: one line A (s1-s2-s3-s4) with one train that advances a stop
// on every /vehicles request, and one alert. Used to run the Dispatcher locally end to end.
import http from 'node:http';
const stops = ['s1', 's2', 's3', 's4'];
const coords = { s1: [42.36, -71.1], s2: [42.36, -71.08], s3: [42.36, -71.06], s4: [42.36, -71.04] };
let tick = 0;
const stopRes = (id) => ({ id: 'c-' + id, type: 'stop', attributes: { name: id.toUpperCase(), latitude: coords[id][0], longitude: coords[id][1] }, relationships: { parent_station: { data: { id, type: 'stop' } } } });
const send = (res, body) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
http.createServer((req, res) => {
	const u = new URL(req.url, 'http://x');
	if (u.pathname === '/routes') return send(res, { data: [{ id: 'A', type: 'route', attributes: { long_name: 'A Line', short_name: 'A', color: 'DA291C', text_color: 'FFFFFF', type: 1, direction_names: ['South', 'North'], direction_destinations: ['S4', 'S1'], sort_order: 1 } }] });
	if (u.pathname === '/route_patterns') return send(res, {
		data: [{ id: 'A-0', type: 'route_pattern', attributes: { direction_id: 0, name: 'S1 - S4' }, relationships: { route: { data: { id: 'A', type: 'route' } }, representative_trip: { data: { id: 'canon-A', type: 'trip' } } } }],
		included: [{ id: 'canon-A', type: 'trip', attributes: { headsign: 'S4' }, relationships: { stops: { data: stops.map((s) => ({ id: 'c-' + s, type: 'stop' })) } } }, ...stops.map(stopRes)]
	});
	if (u.pathname === '/vehicles') {
		const n = tick++; const i = n % stops.length; const trip = 't' + Math.floor(n / stops.length);
		const s = stops[i];
		return send(res, { data: [{ id: 'v1', type: 'vehicle', attributes: { label: '1501', latitude: coords[s][0], longitude: coords[s][1], bearing: 90, current_status: 'STOPPED_AT', direction_id: 0, updated_at: new Date().toISOString(), carriages: [], occupancy_status: null }, relationships: { route: { data: { id: 'A', type: 'route' } }, stop: { data: { id: 'c-' + s, type: 'stop' } }, trip: { data: { id: trip, type: 'trip' } } } }], included: [{ id: trip, type: 'trip', attributes: { headsign: 'S4' } }] });
	}
	if (u.pathname === '/alerts') return send(res, { data: [{ id: 'al1', type: 'alert', attributes: { header: 'Test alert', short_header: 'Test', effect: 'DELAY', severity: 3, cause: 'X', lifecycle: 'NEW', informed_entity: [{ route: 'A' }], updated_at: new Date().toISOString() } }] });
	res.writeHead(404); res.end('{}');
}).listen(8800, () => console.log('fake mbta on 8800'));
