<script lang="ts">
	// Survey-map styled MapLibre map: OpenFreeMap vector tiles (no key), MBTA line shapes, live trains.
	import { onDestroy, onMount } from 'svelte';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { live } from '../live.svelte';
	import { network } from '../network.svelte';

	let { height = '46vh', focus }: { height?: string; focus?: string[] } = $props();
	let el: HTMLDivElement;
	let map: any = null;
	let ready = $state(false);
	let failed = $state('');

	function css(name: string) {
		return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#000';
	}

	function style() {
		const paper = css('--paper'),
			paper2 = css('--paper-2'),
			rule = css('--rule'),
			ink2 = css('--ink-2');
		return {
			version: 8,
			glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
			sources: { omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
			layers: [
				{ id: 'bg', type: 'background', paint: { 'background-color': paper } },
				{ id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': paper2 } },
				{ id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': rule, 'fill-opacity': 0.55 } },
				{
					id: 'roads',
					type: 'line',
					source: 'omt',
					'source-layer': 'transportation',
					filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'], true, false],
					paint: {
						'line-color': rule,
						'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.3, 15, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 2.2, 0.9]]
					}
				},
				{
					id: 'places',
					type: 'symbol',
					source: 'omt',
					'source-layer': 'place',
					filter: ['match', ['get', 'class'], ['city', 'town', 'suburb', 'neighbourhood'], true, false],
					layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-letter-spacing': 0.08 },
					paint: { 'text-color': ink2, 'text-halo-color': paper, 'text-halo-width': 1.2 }
				}
			]
		};
	}

	function lineFeatures() {
		const net = network.net!;
		return {
			type: 'FeatureCollection',
			features: net.routes.flatMap((r) =>
				(net.shapes[r.id] ?? []).map((coords) => ({
					type: 'Feature',
					properties: { color: r.color, mode: r.mode },
					geometry: { type: 'LineString', coordinates: coords }
				}))
			)
		};
	}
	function stationFeatures() {
		const net = network.net!;
		return {
			type: 'FeatureCollection',
			features: Object.values(net.stations).map((s) => ({
				type: 'Feature',
				properties: { id: s.id, name: s.name, commuter: s.routes.every((r) => r.startsWith('CR-')) },
				geometry: { type: 'Point', coordinates: [s.lon, s.lat] }
			}))
		};
	}
	function vehicleFeatures() {
		const net = network.net;
		const color = new Map(net?.routes.map((r) => [r.id, r.color]) ?? []);
		return {
			type: 'FeatureCollection',
			features: Object.values(live.vehicles).map((v) => ({
				type: 'Feature',
				properties: { id: v.id, color: color.get(v.routeId) ?? '#000', label: v.label },
				geometry: { type: 'Point', coordinates: [v.lon, v.lat] }
			}))
		};
	}

	onMount(async () => {
		try {
			const maplibregl = await import('maplibre-gl');
			map = new maplibregl.Map({
				container: el,
				style: style() as any,
				center: [-71.075, 42.355],
				zoom: 11.2,
				attributionControl: { compact: true },
				dragRotate: false,
				pitchWithRotate: false
			});
			map.touchZoomRotate.disableRotation();
			map.on('load', () => {
				const slate = css('--slate');
				const lamp = css('--lamp');
				map.addSource('lines', { type: 'geojson', data: lineFeatures() });
				map.addLayer({
					id: 'lines',
					type: 'line',
					source: 'lines',
					layout: { 'line-cap': 'round', 'line-join': 'round' },
					paint: {
						'line-color': ['get', 'color'],
						'line-width': ['match', ['get', 'mode'], 'commuter', 2, 4],
						'line-dasharray': ['match', ['get', 'mode'], 'commuter', ['literal', [2, 1.2]], ['literal', [1, 0]]]
					}
				});
				map.addSource('stations', { type: 'geojson', data: stationFeatures() });
				map.addLayer({
					id: 'stations',
					type: 'circle',
					source: 'stations',
					paint: {
						'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 5],
						'circle-color': css('--paper'),
						'circle-stroke-color': css('--ink'),
						'circle-stroke-width': 1.2
					}
				});
				map.addSource('vehicles', { type: 'geojson', data: vehicleFeatures() });
				map.addLayer({
					id: 'vehicles',
					type: 'circle',
					source: 'vehicles',
					paint: {
						'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4, 15, 8],
						'circle-color': lamp,
						'circle-stroke-color': ['get', 'color'],
						'circle-stroke-width': 3
					}
				});
				map.addLayer({
					id: 'vehicle-dot',
					type: 'circle',
					source: 'vehicles',
					paint: { 'circle-radius': 1.5, 'circle-color': slate }
				});
				map.on('click', 'stations', (e: any) => {
					const id = e.features?.[0]?.properties?.id;
					if (id) location.hash = `#/station/${id}`;
				});
				map.on('click', 'vehicles', (e: any) => {
					const id = e.features?.[0]?.properties?.id;
					if (id) location.hash = `#/train/${id}`;
				});
				for (const l of ['stations', 'vehicles']) {
					map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
					map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
				}
				if (focus?.length && network.net) {
					const pts = focus.map((id) => network.net!.stations[id]).filter(Boolean);
					if (pts.length) {
						const lons = pts.map((p) => p.lon),
							lats = pts.map((p) => p.lat);
						map.fitBounds(
							[
								[Math.min(...lons) - 0.01, Math.min(...lats) - 0.01],
								[Math.max(...lons) + 0.01, Math.max(...lats) + 0.01]
							],
							{ padding: 30, duration: 0, maxZoom: 14 }
						);
					}
				}
				ready = true;
			});
		} catch (e) {
			const msg = (e as Error)?.message ?? '';
			failed = /webgl/i.test(msg) ? 'it needs WebGL2, which this browser has turned off' : msg || 'unknown error';
		}
	});

	$effect(() => {
		// Re-run when live vehicles change.
		void live.updatedAt;
		if (ready && map?.getSource('vehicles')) map.getSource('vehicles').setData(vehicleFeatures());
	});

	onDestroy(() => map?.remove());
</script>

<div class="map" bind:this={el} style:height role="region" aria-label="Map of rail lines and live trains">
	{#if failed}<p class="muted fail">The map couldn’t start on this device ({failed}). Everything below still works.</p>{/if}
</div>

<style>
	.map {
		width: 100%;
		border-top: 2px solid var(--ink);
		border-bottom: 2px solid var(--ink);
		background: var(--paper-2);
	}
	.fail {
		padding: 16px;
	}
	:global(.maplibregl-ctrl-attrib) {
		font-family: var(--body);
		font-size: 10px;
	}
</style>
