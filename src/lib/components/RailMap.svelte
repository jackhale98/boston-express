<script module lang="ts">
	// The two-finger note shows a few times a visit, across every map, then trusts the player has it.
	let hintsLeft = 3;
	// What every map of a city draws the same (its projection is fixed per city): each line's path, the water and
	// the old survey's index, worked out or fetched once, not each time a map opens (a job's sheet has one).
	const shapePaths = new Map<string, WeakMap<object, string>>();
	const waterOf = new Map<string, Promise<string[]>>();
	const oldIndexOf = new Map<string, Promise<unknown>>();
</script>

<script lang="ts">
	// The railway as a surveyor's plan, drawn by the app: no map tiles, no WebGL, works offline.
	// Pan with a finger or mouse, pinch or scroll to zoom, tap a station to act on it.
	import { onMount, untrack } from 'svelte';
	import { live } from '../live.svelte';
	import { isCityRail, network } from '../network.svelte';
	import { isCommuterId } from '../netbuild';
	import { game } from '../game/store.svelte';
	import { cityPack } from '../game/meta';
	import type { Leg } from '../game/routing';

	export interface Mark {
		station: string;
		kind: 'origin' | 'dest' | 'cargo' | 'stranded' | 'here' | 'branch' | 'hq';
	}

	let {
		height = '46vh',
		focus = [],
		route = [],
		marks = [],
		selected = null,
		onstation,
		withCommuter = false,
		withBoats = true,
		withBuses = false,
		line = null,
		quiet = false,
		stops = false,
		follow = null,
		cargo: cargoLabels = [],
		cooperative = false
	}: {
		height?: string;
		focus?: string[];
		/** Legs to draw over the network; `faded` legs are the part already ridden. */
		route?: (Leg & { faded?: boolean })[];
		marks?: Mark[];
		selected?: string | null;
		onstation?: (id: string) => void;
		/** Start with Commuter Rail shown (it can always be toggled on the map). */
		withCommuter?: boolean;
		/** Start with ferry routes shown. */
		withBoats?: boolean;
		/** Start with the Silver Line and frequent buses shown (drawn only when zoomed in). */
		withBuses?: boolean;
		/** The line this map is about (a line page): always drawn, whatever layers are on, with the rest faded behind it. */
		line?: string | null;
		/** Game view: the network fades back; only marked stations, the planned route and your cargo stand out. */
		quiet?: boolean;
		/** Every station drawn at any zoom, to be picked (the map room, where branches open): with `quiet`, the lines
		 *  stay faded and the trains off, but the stations stand out. */
		stops?: boolean;
		/** Keep the view centred on a moving train, or on a station. */
		follow?: { vehicle?: string; station?: string } | null;
		/** A map in the middle of a page: one finger scrolls the page, two fingers move the map. */
		cooperative?: boolean;
		/** Labels for trains carrying the player's goods. */
		cargo?: { vehicle: string; label: string }[];
	} = $props();

	// Centred on the city whose network is loaded. The map is rebuilt when the city changes (the page is
	// unmounted while the next network loads), so the projection can be fixed for this map's life.
	const here = untrack(() => network.net?.city ?? 'boston');
	const LAT0 = cityPack(here).center.lat,
		LON0 = cityPack(here).center.lon,
		K = 1000,
		COS = Math.cos((LAT0 * Math.PI) / 180);
	// As far out as the map zooms: wide enough for the farthest Commuter Rail (Montauk is 190 km from Penn Station).
	const MAX_W = 2000;
	const px = (lon: number) => (lon - LON0) * COS * K;
	const py = (lat: number) => (LAT0 - lat) * K;
	const paths = shapePaths.get(here) ?? shapePaths.set(here, new WeakMap()).get(here)!;
	/** A line's shape as an SVG path, drawn once per city. */
	function shapePath(pts: [number, number][]): string {
		let d = paths.get(pts);
		if (d === undefined) paths.set(pts, (d = 'M' + pts.map(([lon, lat]) => `${px(lon).toFixed(2)} ${py(lat).toFixed(2)}`).join('L')));
		return d;
	}

	let svg: SVGSVGElement;
	let width = $state(400);
	let pxHeight = $state(400);
	let view = $state({ x: -50, y: -45, w: 100 });
	const vh = $derived((view.w * pxHeight) / Math.max(1, width));
	const upp = $derived(view.w / Math.max(1, width)); // map units per screen pixel

	const net = $derived(network.net);
	let crOn = $state(untrack(() => withCommuter));
	let boatsOn = $state(untrack(() => withBoats));
	let busesOn = $state(untrack(() => withBuses));
	const hasBoats = $derived(!!net?.routes.some((r) => r.mode === 'ferry'));
	const hasBuses = $derived(!!net?.routes.some((r) => r.mode === 'bus'));
	// The Silver Line is drawn with the subway, as the MBTA's own map does; other buses are a layer.
	const isSilver = (r: { mode: string; short: string }) => r.mode === 'bus' && /^SL/i.test(r.short);
	const routes = $derived(
		net?.routes.filter(
			(r) => r.id === line || (r.mode === 'commuter' ? crOn : r.mode === 'ferry' ? boatsOn : r.mode === 'bus' ? busesOn || isSilver(r) : true)
		) ?? []
	);
	const modeOf = $derived(new Map(net?.routes.map((r) => [r.id, r.mode]) ?? []));
	const shownIds = $derived(new Set(routes.map((r) => r.id)));
	const silverIds = $derived(new Set(net?.routes.filter(isSilver).map((r) => r.id) ?? []));
	const terminals = $derived(new Set((net?.patterns ?? []).flatMap((p) => [p.stops[0], p.stops[p.stops.length - 1]])));
	const routeStops = $derived(new Set(route.flatMap((l) => [l.from, l.to])));
	// The page's own line goes on top of the rest.
	const ordered = $derived(line ? [...routes.filter((r) => r.id !== line), ...routes.filter((r) => r.id === line)] : routes);
	const lines = $derived(
		ordered.flatMap((r) =>
			(net?.shapes[r.id] ?? []).map((pts) => ({
				id: r.id,
				own: r.id === line,
				color: r.mode === 'ferry' ? 'var(--harbor)' : r.color,
				commuter: r.mode === 'commuter',
				silver: isSilver(r),
				mode: r.mode,
				d: shapePath(pts)
			}))
		)
	);
	const stations = $derived(
		net
			? Object.values(net.stations)
					.filter(
						(s) =>
							s.routes.some((r) => shownIds.has(r)) ||
							routeStops.has(s.id) ||
							marks.some((m) => m.station === s.id) ||
							selected === s.id
					)
					.map((s) => ({
						...s,
						x: px(s.lon),
						y: py(s.lat),
						hub: s.routes.length > 1,
						commuter: s.routes.every((r) => isCommuterId(r)),
						own: !!line && s.routes.includes(line),
						city: s.routes.some((r) => isCityRail(modeOf.get(r) ?? 'bus')),
						// Only a bus stops here: shown when buses are shown and the map is zoomed in.
						busOnly: s.routes.every((r) => modeOf.get(r) === 'bus' && !silverIds.has(r))
					}))
			: []
	);
	const color = $derived(new Map(net?.routes.map((r) => [r.id, r.color]) ?? []));
	const cargo = $derived(
		new Set(
			(game.state?.shipments ?? []).flatMap((s) =>
				s.status === 'active' ? s.lots.filter((l) => l.state === 'riding' && l.vehicleId).map((l) => l.vehicleId!) : []
			)
		)
	);
	const cargoText = $derived(new Map(cargoLabels.map((c) => [c.vehicle, c.label])));
	const trains = $derived(
		// Each vehicle once, by its id (the map's list is keyed by it).
		[...new Map(Object.values(live.vehicles).map((v) => [v.id, v])).values()]
			.filter((v) => routes.some((r) => r.id === v.routeId) || cargo.has(v.id) || cargoText.has(v.id))
			.map((v) => ({
				v,
				x: px(v.lon),
				y: py(v.lat),
				bus: modeOf.get(v.routeId) === 'bus',
				timetable: v.source === 'timetable',
				cargo: cargo.has(v.id) || cargoText.has(v.id),
				text: cargoText.get(v.id)
			}))
	);
	const routePath = $derived(
		route.map((l) => ({
			faded: !!l.faded,
			walk: l.routeId === 'WALK',
			mode: l.mode,
			color: l.routeId === 'WALK' ? 'var(--ink-2)' : l.mode === 'ferry' ? 'var(--harbor)' : (color.get(l.routeId) ?? 'var(--ink)'),
			d:
				'M' +
				l.stops
					.map((id) => net?.stations[id])
					.filter(Boolean)
					.map((s) => `${px(s!.lon).toFixed(2)} ${py(s!.lat).toFixed(2)}`)
					.join('L')
		}))
	);

	// Water and shoreline, built nightly from OpenStreetMap; the map works without it.
	let water = $state<string[]>([]);
	onMount(async () => {
		// The harbour and rivers, and the old survey below, are drawn for Boston so far.
		if (here !== 'boston') return;
		let polys = waterOf.get(here);
		if (!polys) {
			polys = (async () => {
				try {
					const res = await fetch(new URL('data/water.json', document.baseURI));
					if (!res.ok) return [];
					const polys: [number, number][][] = await res.json();
					return polys.map((p) => 'M' + p.map(([lon, lat]) => `${px(lon).toFixed(1)} ${py(lat).toFixed(1)}`).join('L') + 'Z');
				} catch {
					return []; // no water layer yet
				}
			})();
			waterOf.set(here, polys);
			// Not there yet (offline, say): asked again by the next map.
			polys.then((w) => w.length || waterOf.delete(here));
		}
		water = await polys;
	});

	// The USGS survey sheets of the 1890s and 1900s under the lines, built by the old-map job; optional too.
	const oldDir = cityPack(here).oldMap;
	type OldImg = { href: string; level: number; west: number; south: number; east: number; north: number };
	let old = $state<{
		attribution: string;
		year?: string;
		extent?: { west: number; south: number; east: number; north: number };
		levels: { level: number; pxPerDeg: number }[];
		images: OldImg[];
	} | null>(null);
	let oldOn = $state(true);
	onMount(async () => {
		try {
			oldOn = localStorage.getItem('bx.oldmap') !== 'off';
		} catch {
			/* storage blocked */
		}
		if (!oldDir) return;
		let index = oldIndexOf.get(oldDir);
		if (!index) {
			index = (async () => {
				try {
					const res = await fetch(new URL(`${oldDir}/index.json`, document.baseURI));
					return res.ok ? await res.json() : null;
				} catch {
					return null; // no old map yet
				}
			})();
			oldIndexOf.set(oldDir, index);
			index.then((x) => x || oldIndexOf.delete(oldDir));
		}
		old = (await index) as typeof old;
	});
	function toggleOld() {
		oldOn = !oldOn;
		try {
			localStorage.setItem('bx.oldmap', oldOn ? 'on' : 'off');
		} catch {
			/* storage blocked */
		}
	}
	const showOld = $derived(!!old && oldOn);
	// The survey's edges fade into the paper instead of stopping in a hard line.
	const oldFrame = $derived.by(() => {
		const e = old?.extent;
		if (!e) return null;
		const x = px(e.west),
			y = py(e.north),
			w = px(e.east) - x,
			h = py(e.south) - y;
		return { x, y, w, h, f: Math.min(w, h) * 0.06 };
	});
	// Always the overview sheet; on top, only the tiles in view at the first level sharp enough for this zoom.
	const oldTiles = $derived.by(() => {
		if (!old || !oldOn) return [];
		const want = ((COS * K) / upp) * (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
		const levels = [...old.levels].sort((a, b) => a.level - b.level);
		const pick = levels.find((l) => l.pxPerDeg >= want) ?? levels[levels.length - 1];
		const west = LON0 + view.x / (COS * K),
			east = LON0 + (view.x + view.w) / (COS * K),
			north = LAT0 - view.y / K,
			south = LAT0 - (view.y + vh) / K;
		return old.images
			.filter(
				(i) =>
					i.level === 0 ||
					(pick.level > 0 && i.level === pick.level && i.east > west && i.west < east && i.north > south && i.south < north)
			)
			.map((i) => ({
				href: new URL(`${oldDir}/${i.href}`, document.baseURI).href,
				x: px(i.west),
				y: py(i.north),
				w: px(i.east) - px(i.west),
				h: py(i.south) - py(i.north)
			}));
	});

	function fit(ids: string[]) {
		const pts = (ids.length ? ids : stations.filter((s) => s.city).map((s) => s.id))
			.map((id) => net?.stations[id])
			.filter(Boolean) as { lat: number; lon: number }[];
		if (!pts.length) return;
		const xs = pts.map((p) => px(p.lon)),
			ys = pts.map((p) => py(p.lat));
		const minX = Math.min(...xs),
			maxX = Math.max(...xs),
			minY = Math.min(...ys),
			maxY = Math.max(...ys);
		// Leave room in screen pixels: the controls on the right, station names (which run rightwards), the credit.
		const padL = 24,
			padR = Math.min(130, width * 0.3),
			padT = 26,
			padB = 34;
		const uw = Math.max(60, width - padL - padR),
			uh = Math.max(60, pxHeight - padT - padB);
		const dx = maxX - minX,
			dy = maxY - minY;
		const scale = Math.max(dx / uw, dy / uh, 12 / Math.max(1, width)); // map units per pixel
		view = { x: minX - padL * scale - (uw * scale - dx) / 2, y: minY - padT * scale - (uh * scale - dy) / 2, w: scale * width };
	}
	// Follow a train (or a station) as it moves; zoom in close enough to read the stations around it.
	$effect(() => {
		if (!follow || !net) return;
		let x: number | null = null,
			y: number | null = null;
		const v = follow.vehicle ? live.vehicles[follow.vehicle] : undefined;
		if (v) {
			x = px(v.lon);
			y = py(v.lat);
		} else if (follow.station && net.stations[follow.station]) {
			x = px(net.stations[follow.station].lon);
			y = py(net.stations[follow.station].lat);
		}
		if (x === null || y === null) return;
		const cx = x,
			cy = y;
		untrack(() => {
			const w = Math.min(view.w, 26);
			const h = (w * pxHeight) / Math.max(1, width);
			view = { x: cx - w / 2, y: cy - h / 2, w };
		});
	});
	let fitted = false;
	let fittedTo = '';
	$effect(() => {
		const key = focus.join(',');
		if (!stations.length || width <= 0) return;
		// Fit once on load, and again whenever what the map is about changes (not while following a train).
		if (!fitted || (key !== fittedTo && !follow)) {
			fitted = true;
			fittedTo = key;
			untrack(() => fit(focus));
		}
	});
	let layersOpen = $state(false);

	// ---- gestures ----
	const pointers = new Map<number, { x: number; y: number }>();
	let moved = 0;
	let pinch: { d: number; w: number; mx: number; my: number } | null = null;
	/** Two fingers were down during this gesture: the last finger lifting late is the end of it, not a one-finger drag. */
	let twoFinger = false;
	function toMap(cx: number, cy: number) {
		const r = svg.getBoundingClientRect();
		return { x: view.x + ((cx - r.left) / r.width) * view.w, y: view.y + ((cy - r.top) / r.height) * vh };
	}
	function zoomAt(cx: number, cy: number, factor: number) {
		const p = toMap(cx, cy);
		const w = Math.min(MAX_W, Math.max(4, view.w * factor));
		const k = w / view.w;
		view = { x: p.x - (p.x - view.x) * k, y: p.y - (p.y - view.y) * k, w };
	}
	let wrapEl: HTMLDivElement;
	$effect(() => {
		if (!cooperative || !wrapEl) return;
		const stop = (e: TouchEvent) => {
			if (e.touches.length >= 2) e.preventDefault();
		};
		wrapEl.addEventListener('touchmove', stop, { passive: false });
		return () => wrapEl.removeEventListener('touchmove', stop);
	});
	let hint = $state(false);
	// Where one finger started: scrolling the page past the map is no reason for a note, a sideways drag is.
	let start = { x: 0, y: 0 };
	let hintTimer: ReturnType<typeof setTimeout> | undefined;
	function showHint() {
		if (hintsLeft <= 0 || hint) return;
		hintsLeft--;
		hint = true;
		clearTimeout(hintTimer);
		hintTimer = setTimeout(() => (hint = false), 1800);
	}
	function down(e: PointerEvent) {
		// One finger on a cooperative map belongs to the page's scroll; keep it only for taps.
		if (!(cooperative && e.pointerType === 'touch')) svg.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 1) start = { x: e.clientX, y: e.clientY };
		moved = 0;
		if (pointers.size === 2) {
			twoFinger = true;
			hint = false;
			const [a, b] = [...pointers.values()];
			pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), w: view.w, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
		}
	}
	function move(e: PointerEvent) {
		const prev = pointers.get(e.pointerId);
		if (!prev) return;
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 1) {
			const dx = e.clientX - prev.x,
				dy = e.clientY - prev.y;
			moved += Math.abs(dx) + Math.abs(dy);
			if (cooperative && e.pointerType === 'touch') {
				const sx = Math.abs(e.clientX - start.x),
					sy = Math.abs(e.clientY - start.y);
				if (!twoFinger && sx > 40 && sx > sy * 1.5) showHint();
				return;
			}
			view = { ...view, x: view.x - dx * upp, y: view.y - dy * upp };
		} else if (pointers.size === 2 && pinch) {
			const [a, b] = [...pointers.values()];
			const d = Math.hypot(a.x - b.x, a.y - b.y);
			const mx = (a.x + b.x) / 2,
				my = (a.y + b.y) / 2;
			moved += 10;
			// Two fingers move the map with their midpoint and zoom with their spread.
			view = { ...view, x: view.x - (mx - pinch.mx) * upp, y: view.y - (my - pinch.my) * upp };
			pinch.mx = mx;
			pinch.my = my;
			const target = Math.min(MAX_W, Math.max(4, (pinch.w * pinch.d) / d));
			zoomAt(mx, my, target / view.w);
		}
	}
	/** The station nearest a point on screen, within a fingertip (14 px). */
	function nearestStation(cx: number, cy: number): string | null {
		const p = toMap(cx, cy);
		let best: string | null = null;
		let d2 = (14 * upp) ** 2;
		for (const st of stations) {
			const d = (st.x - p.x) ** 2 + (st.y - p.y) ** 2;
			if (d < d2) [best, d2] = [st.id, d];
		}
		return best;
	}
	function up(e: PointerEvent) {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch = null;
		if (pointers.size === 0) twoFinger = false;
		if (moved < 8 && pointers.size === 0) {
			// What is under the pointer, not the event's target: the map holds the pointer while it can be dragged
			// (setPointerCapture), and a held pointer's events all land on the map itself. A train under it first;
			// otherwise the nearest station within reach, since stations' tap areas overlap when zoomed out.
			const under = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element);
			const tid = under.closest('[data-train]')?.getAttribute('data-train');
			const sid = tid ? null : nearestStation(e.clientX, e.clientY);
			if (sid) onstation ? onstation(sid) : (location.hash = `#/station/${sid}`);
			else if (tid) location.hash = `#/train/${tid}`;
		}
	}
	function wheel(e: WheelEvent) {
		// A cooperative map lets the page scroll; a pinch on a trackpad (ctrlKey) still zooms.
		if (cooperative && !e.ctrlKey) return;
		e.preventDefault();
		zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * 0.0015));
	}

	const near = $derived(view.w < 36); // close enough to show every station
	const close = $derived(view.w < 16); // close enough to name every station
	const markOf = $derived(new Map(marks.filter((m) => m.kind !== 'branch' && m.kind !== 'hq').map((m) => [m.station, m.kind])));
	// Your branch offices: a small square office drawn behind the station, alongside any other mark; headquarters
	// a bigger one in brass.
	const hqAt = $derived(new Set(marks.filter((m) => m.kind === 'hq').map((m) => m.station)));
	const branchAt = $derived(new Set(marks.filter((m) => m.kind === 'branch' || m.kind === 'hq').map((m) => m.station)));
	// Station names are placed most important first and skipped where they'd overlap one already placed.
	const labelled = $derived.by(() => {
		const want = stations
			.map((s) => {
				const m = markOf.get(s.id) ?? (branchAt.has(s.id) ? 'branch' : undefined);
				const key = s.hub || terminals.has(s.id);
				const rank =
					selected === s.id
						? 0
						: m
							? 1
							: routeStops.has(s.id)
								? 2
								: s.own && key
									? 3
									: line && !s.own
										? !quiet && close ? 6 : -1
										: (!quiet || stops) && near && key
											? 4
											: s.own || ((!quiet || stops) && close)
												? 5
												: -1;
				return { s, rank, size: m ? 12.5 : 11.5 };
			})
			.filter((c) => c.rank >= 0)
			.sort((a, b) => a.rank - b.rank);
		const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
		const out = new Set<string>();
		const named: { name: string; x: number; y: number }[] = [];
		for (const { s, size } of want) {
			// Stations that share a name and a street corner (Times Sq-42 St, one per line) are named once.
			if (named.some((n) => n.name === s.name && Math.hypot(n.x - s.x, n.y - s.y) < 2.5)) continue;
			const b = { x0: s.x + 7 * upp, y0: s.y - 8 * upp, x1: s.x + (11 + s.name.length * size * 0.56) * upp, y1: s.y + 6 * upp };
			if (placed.some((p) => b.x0 < p.x1 && b.x1 > p.x0 && b.y0 < p.y1 && b.y1 > p.y0)) continue;
			placed.push(b);
			named.push({ name: s.name, x: s.x, y: s.y });
			out.add(s.id);
		}
		return out;
	});
</script>

<div class="wrap" bind:this={wrapEl} class:cooperative style:height bind:clientWidth={width} bind:clientHeight={pxHeight}>
	{#if hint}<p class="hint" aria-hidden="true">Use two fingers to move the map</p>{/if}
	<svg
		bind:this={svg}
		viewBox="{view.x} {view.y} {view.w} {vh}"
		role="application"
		aria-label="Map of rail lines, stations and live trains. Drag to move, pinch or scroll to zoom, tap a station."
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		onwheel={wheel}
	>
		{#if showOld}
			<g class="old" class:faint={quiet}>
				{#each oldTiles as t (t.href)}
					<image href={t.href} x={t.x} y={t.y} width={t.w} height={t.h} preserveAspectRatio="none" />
				{/each}
			</g>
			{#if oldFrame}
				{@const o = oldFrame}
				<defs>
					<linearGradient id="fade-l" x1="0" x2="1"><stop offset="0" stop-color="var(--paper-2)" /><stop offset="1" stop-color="var(--paper-2)" stop-opacity="0" /></linearGradient>
					<linearGradient id="fade-r" x1="1" x2="0"><stop offset="0" stop-color="var(--paper-2)" /><stop offset="1" stop-color="var(--paper-2)" stop-opacity="0" /></linearGradient>
					<linearGradient id="fade-t" y1="0" y2="1" x1="0" x2="0"><stop offset="0" stop-color="var(--paper-2)" /><stop offset="1" stop-color="var(--paper-2)" stop-opacity="0" /></linearGradient>
					<linearGradient id="fade-b" y1="1" y2="0" x1="0" x2="0"><stop offset="0" stop-color="var(--paper-2)" /><stop offset="1" stop-color="var(--paper-2)" stop-opacity="0" /></linearGradient>
				</defs>
				<g class="fade" pointer-events="none">
					<rect x={o.x - 0.5} y={o.y} width={o.f} height={o.h} fill="url(#fade-l)" />
					<rect x={o.x + o.w - o.f + 0.5} y={o.y} width={o.f} height={o.h} fill="url(#fade-r)" />
					<rect x={o.x} y={o.y - 0.5} width={o.w} height={o.f} fill="url(#fade-t)" />
					<rect x={o.x} y={o.y + o.h - o.f + 0.5} width={o.w} height={o.f} fill="url(#fade-b)" />
				</g>
			{/if}
		{:else}
			{#each water as d, i (i)}<path class="water" {d} />{/each}
		{/if}

		{#each lines as l, i (i)}
			<!-- Behind a planned route, or behind the line a line page is about, the rest of the network fades back. -->
			{@const back = route.length > 0 || (!!line && !l.own)}
			{#if l.own}<path d={l.d} class="line" stroke="var(--paper)" stroke-width={(l.mode === 'subway' || l.mode === 'light' ? 7 : 5.5) * upp} opacity="0.85" />{/if}
			{#if l.silver}
				<path d={l.d} class="line" stroke={l.color} stroke-width={(quiet ? 1.6 : 2.2) * upp} opacity={back ? 0.22 : l.own ? 1 : quiet ? 0.38 : 0.9} />
			{:else if l.mode === 'bus'}
				<!-- Other buses only when zoomed in, and never in the quiet game view unless on the planned route. -->
				{#if l.own}
					<path d={l.d} class="line" stroke={l.color} stroke-width={2.2 * upp} />
				{:else if near && !quiet}
					<path d={l.d} class="line" stroke={l.color} stroke-width={1.2 * upp} opacity={back ? 0.22 : 0.7} />
				{/if}
			{:else if l.mode === 'ferry'}
				<path
					d={l.d}
					class="line"
					stroke={l.color}
					stroke-width={(l.own ? 2.4 : quiet ? 1.4 : 1.8) * upp}
					stroke-dasharray={`${7 * upp} ${5 * upp}`}
					opacity={back ? 0.22 : l.own ? 1 : quiet ? 0.3 : 0.85}
				/>
			{:else}
				<path
					d={l.d}
					class="line"
					stroke={l.color}
					stroke-width={(l.commuter ? (l.own ? 2.4 : 1.4) : quiet ? 2.2 : 3) * upp}
					stroke-dasharray={l.commuter ? `${5 * upp} ${4 * upp}` : undefined}
					opacity={back ? 0.22 : l.own ? 1 : quiet ? (l.commuter ? 0.3 : 0.38) : l.commuter ? 0.75 : 1}
				/>
			{/if}
		{/each}
		{#each routePath as r, i (i)}
			<path
				d={r.d}
				class="line"
				stroke={r.color}
				stroke-width={(r.walk ? 2.4 : r.mode === 'bus' ? 3.6 : 5) * (r.faded ? 0.5 : 1) * upp}
				opacity={r.faded ? 0.45 : 1}
				stroke-dasharray={r.walk ? `${3 * upp} ${4 * upp}` : r.mode === 'ferry' ? `${8 * upp} ${4 * upp}` : undefined}
			/>
		{/each}

		{#each stations as s (s.id)}
			{@const m = markOf.get(s.id)}
			{@const branch = branchAt.has(s.id)}
			{@const key = s.hub || terminals.has(s.id)}
			<!-- On a line page, the other lines' stations step back and wait until the map is zoomed in. -->
			{@const dim = !!line && !s.own && !m && !branch && selected !== s.id}
			<!-- Stations shown only to be picked are pinpricks until the map is zoomed in. -->
			{@const pin = stops && !near && !m && !branch && selected !== s.id}
			{@const shown = m || branch || selected === s.id || routeStops.has(s.id) || s.own || (stops && (!s.busOnly || near)) || (!quiet && (dim || s.busOnly ? near : key || near))}
			{#if shown}
				<g data-station={s.id} class="stn" class:sel={selected === s.id} opacity={dim ? 0.4 : undefined}>
					{#if branch}
						{@const half = (hqAt.has(s.id) ? 10 : 7.5) * upp}
						<rect x={s.x - half} y={s.y - half} width={2 * half} height={2 * half} class="mark branch" class:hq={hqAt.has(s.id)} stroke-width={2 * upp} />
					{/if}
					<circle cx={s.x} cy={s.y} r={(m ? 4.5 : pin ? (key ? 2 : 1.4) : key ? 3.6 : 2.4) * upp} class="dot" stroke-width={(pin ? 0.7 : key ? 1.5 : 1.1) * upp} />
					<circle cx={s.x} cy={s.y} r={14 * upp} fill="transparent" />
					<!-- Each mark has its own shape, not just its own colour: a plain ring where goods are picked up,
					     a double ring where they are going, a broken ring where they wait. -->
					{#if m}<circle cx={s.x} cy={s.y} r={9 * upp} class="mark {m}" stroke-width={2.4 * upp} stroke-dasharray={m === 'cargo' || m === 'stranded' ? `${4 * upp} ${2.6 * upp}` : undefined} />{/if}
					{#if m === 'dest'}<circle cx={s.x} cy={s.y} r={13 * upp} class="mark dest" stroke-width={1.6 * upp} />{/if}
					{#if labelled.has(s.id)}
						<text x={s.x + 9 * upp} y={s.y + 4 * upp} font-size={(m ? 12.5 : 11.5) * upp} stroke-width={3 * upp} class="name" class:strong={m}>{s.name}</text>
					{/if}
				</g>
			{:else}
				<!-- Still tappable when hidden, so a station can be picked without zooming in. -->
				<circle data-station={s.id} cx={s.x} cy={s.y} r={8 * upp} fill="transparent" class="stn" />
			{/if}
		{/each}

		{#each trains as t (t.v.id)}
			{#if t.cargo || (!quiet && (!t.bus || near || t.v.routeId === line))}
				<g data-train={t.v.id} class="train" style:transform="translate({t.x}px, {t.y}px)" opacity={line && !t.cargo && t.v.routeId !== line ? 0.3 : undefined}>
					<circle
						r={(t.cargo ? 5 : t.bus ? 2.4 : view.w > 80 ? 2.6 : 3.6) * upp}
						class="lamp"
						class:timetable={t.timetable}
						stroke={modeOf.get(t.v.routeId) === 'ferry' ? 'var(--harbor)' : color.get(t.v.routeId)}
						stroke-width={(t.cargo ? 2.4 : 1.6) * upp}
					/>
					{#if t.cargo}<rect x={4 * upp} y={-11 * upp} width={8 * upp} height={8 * upp} class="crate" stroke-width={1.2 * upp} />{/if}
					{#if t.text}<text x={14 * upp} y={-4 * upp} font-size={12 * upp} stroke-width={3 * upp} class="name cargo-name">{t.text}</text>{/if}
				</g>
			{/if}
		{/each}
	</svg>
	<div class="ctl">
		<button onclick={() => zoomAt(svg.getBoundingClientRect().left + width / 2, svg.getBoundingClientRect().top + pxHeight / 2, 0.6)} aria-label="Zoom in">+</button>
		<button onclick={() => zoomAt(svg.getBoundingClientRect().left + width / 2, svg.getBoundingClientRect().top + pxHeight / 2, 1.6)} aria-label="Zoom out">−</button>
		<button onclick={() => fit(focus)} aria-label="Fit the whole area" class="word">Fit</button>
		<button onclick={() => (layersOpen = !layersOpen)} aria-expanded={layersOpen} aria-controls="map-layers" aria-label="What the map shows">
			<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3 2 7l8 4 8-4z M2 10.5l8 4 8-4 M2 14l8 4 8-4" /></svg>
		</button>
		{#if layersOpen}
			<div class="layers" id="map-layers" role="group" aria-label="What the map shows">
				<label><input type="checkbox" bind:checked={crOn} />Commuter Rail</label>
				{#if hasBoats}<label><input type="checkbox" bind:checked={boatsOn} />Ferries</label>{/if}
				{#if hasBuses}<label><input type="checkbox" bind:checked={busesOn} />Frequent buses</label>{/if}
				{#if old}<label><input type="checkbox" checked={oldOn} onchange={toggleOld} />The {(old.year ?? '1903').split('-').at(-1)} survey</label>{/if}
			</div>
		{/if}
	</div>
	{#if showOld}<p class="credit">Survey of {(old?.year ?? '1893-1903').replace('-', '–')}, U.S. Geological Survey</p>{/if}
</div>

<style>
	.wrap {
		position: relative;
		width: 100%;
		background: var(--paper-2);
		border-top: 2px solid var(--ink);
		border-bottom: 2px solid var(--ink);
		overflow: hidden;
		touch-action: none;
		user-select: none;
	}
	.wrap.cooperative,
	.wrap.cooperative svg {
		touch-action: pan-y;
	}
	.hint {
		position: absolute;
		left: 50%;
		bottom: 10px;
		z-index: 2;
		translate: -50% 0;
		margin: 0;
		padding: 4px 12px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--ink) 78%, transparent);
		color: var(--paper);
		font-size: 0.85rem;
		white-space: nowrap;
		pointer-events: none;
		animation: hint-in 160ms ease-out;
	}
	@keyframes hint-in {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.hint {
			animation: none;
		}
	}
	svg {
		width: 100%;
		height: 100%;
		display: block;
		cursor: grab;
	}
	.water {
		fill: color-mix(in srgb, var(--rule) 55%, var(--paper-2));
		stroke: var(--ink-2);
		stroke-width: 0.12;
	}
	/* The survey sheets, toned to the ledger paper so the lines stay the loudest thing. */
	.old {
		filter: grayscale(1) sepia(0.45) contrast(0.85) brightness(1.04);
		mix-blend-mode: multiply;
		opacity: 0.62;
		pointer-events: none;
	}
	.old.faint {
		opacity: 0.4;
	}
	.credit {
		position: absolute;
		left: 8px;
		bottom: 4px;
		margin: 0;
		font-size: 0.7rem;
		font-style: italic;
		color: var(--ink-2);
		pointer-events: none;
	}
	.line {
		fill: none;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.stn {
		cursor: pointer;
	}
	.dot {
		fill: var(--paper);
		stroke: var(--ink);
	}
	.sel .dot {
		fill: var(--brass);
	}
	.name {
		fill: var(--ink);
		stroke: var(--paper-2);
		paint-order: stroke;
		font-family: var(--body);
		pointer-events: none;
	}
	.mark {
		fill: none;
	}
	.cargo-name {
		font-weight: 600;
	}
	.mark.origin {
		stroke: var(--signal);
	}
	.mark.dest {
		stroke: var(--brass);
	}
	.mark.cargo {
		stroke: var(--ink);
	}
	.mark.stranded {
		stroke: var(--oxblood);
	}
	.mark.branch {
		fill: var(--paper);
		stroke: var(--ink);
	}
	.mark.branch.hq {
		fill: var(--brass);
	}
	.mark.here {
		stroke: var(--oxblood);
		stroke-dasharray: 2 2;
	}
	.train {
		transition: transform 8s linear;
		cursor: pointer;
	}
	.lamp {
		fill: var(--lamp);
	}
	/* A boat placed from the timetable: an open lamp, since nobody reported it. */
	.lamp.timetable {
		fill: var(--paper);
	}
	.crate {
		fill: var(--brass);
		stroke: var(--slate);
	}
	.ctl {
		position: absolute;
		right: 10px;
		bottom: 10px;
		display: grid;
		gap: 6px;
		justify-items: end;
	}
	.ctl > button {
		width: 40px;
		height: 40px;
		display: grid;
		place-items: center;
		padding: 0;
		border: 2px solid var(--ink);
		background: var(--paper);
		color: var(--ink);
		border-radius: 3px;
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.1rem;
		cursor: pointer;
	}
	.ctl > button.word {
		font-size: 0.9rem;
	}
	.ctl > button[aria-expanded='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.ctl svg {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linejoin: round;
	}
	.layers {
		position: absolute;
		right: 48px;
		bottom: 0;
		display: grid;
		gap: 2px;
		padding: 8px 12px;
		background: var(--paper);
		border: 2px solid var(--ink);
		border-radius: 3px;
		white-space: nowrap;
		font-size: 0.95rem;
	}
	.layers label {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
		cursor: pointer;
	}
	.layers input {
		width: 18px;
		height: 18px;
		accent-color: var(--ink);
	}
	.name.strong {
		font-weight: 600;
	}
	@media (prefers-reduced-motion: reduce) {
		.train {
			transition: none;
		}
	}
</style>
