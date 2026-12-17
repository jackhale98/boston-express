<script lang="ts">
	// The railway as a surveyor's plan, drawn by the app: no map tiles, no WebGL, works offline.
	// Pan with a finger or mouse, pinch or scroll to zoom, tap a station to act on it.
	import { onMount, untrack } from 'svelte';
	import { live } from '../live.svelte';
	import { network } from '../network.svelte';
	import { game } from '../game/store.svelte';
	import type { Leg } from '../game/routing';

	export interface Mark {
		station: string;
		kind: 'origin' | 'dest' | 'cargo' | 'stranded' | 'here';
	}

	let {
		height = '46vh',
		focus = [],
		route = [],
		marks = [],
		selected = null,
		onstation,
		modes = ['subway', 'light', 'commuter'],
		follow = null,
		cargo: cargoLabels = []
	}: {
		height?: string;
		focus?: string[];
		route?: Leg[];
		marks?: Mark[];
		selected?: string | null;
		onstation?: (id: string) => void;
		modes?: string[];
		/** Keep the view centred on a moving train, or on a station. */
		follow?: { vehicle?: string; station?: string } | null;
		/** Labels for trains carrying the player's goods. */
		cargo?: { vehicle: string; label: string }[];
	} = $props();

	const LAT0 = 42.36,
		LON0 = -71.06,
		K = 1000,
		COS = Math.cos((LAT0 * Math.PI) / 180);
	const px = (lon: number) => (lon - LON0) * COS * K;
	const py = (lat: number) => (LAT0 - lat) * K;

	let svg: SVGSVGElement;
	let width = $state(400);
	let pxHeight = $state(400);
	let view = $state({ x: -50, y: -45, w: 100 });
	const vh = $derived((view.w * pxHeight) / Math.max(1, width));
	const upp = $derived(view.w / Math.max(1, width)); // map units per screen pixel

	const net = $derived(network.net);
	const routes = $derived(net?.routes.filter((r) => modes.includes(r.mode)) ?? []);
	const lines = $derived(
		routes.flatMap((r) =>
			(net?.shapes[r.id] ?? []).map((pts) => ({
				id: r.id,
				color: r.color,
				commuter: r.mode === 'commuter',
				d: 'M' + pts.map(([lon, lat]) => `${px(lon).toFixed(2)} ${py(lat).toFixed(2)}`).join('L')
			}))
		)
	);
	const stations = $derived(
		net
			? Object.values(net.stations)
					.filter((s) => s.routes.some((r) => routes.some((x) => x.id === r)))
					.map((s) => ({
						...s,
						x: px(s.lon),
						y: py(s.lat),
						hub: s.routes.length > 1,
						commuter: s.routes.every((r) => r.startsWith('CR-'))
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
		Object.values(live.vehicles)
			.filter((v) => routes.some((r) => r.id === v.routeId))
			.map((v) => ({ v, x: px(v.lon), y: py(v.lat), cargo: cargo.has(v.id) || cargoText.has(v.id), text: cargoText.get(v.id) }))
	);
	const routePath = $derived(
		route.map((l) => ({
			color: color.get(l.routeId) ?? '#000',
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
		try {
			const res = await fetch(new URL('data/water.json', document.baseURI));
			if (res.ok) {
				const polys: [number, number][][] = await res.json();
				water = polys.map((p) => 'M' + p.map(([lon, lat]) => `${px(lon).toFixed(1)} ${py(lat).toFixed(1)}`).join('L') + 'Z');
			}
		} catch {
			/* no water layer yet */
		}
	});

	function fit(ids: string[]) {
		const pts = (ids.length ? ids : stations.filter((s) => !s.commuter).map((s) => s.id))
			.map((id) => net?.stations[id])
			.filter(Boolean) as { lat: number; lon: number }[];
		if (!pts.length) return;
		const xs = pts.map((p) => px(p.lon)),
			ys = pts.map((p) => py(p.lat));
		const minX = Math.min(...xs),
			maxX = Math.max(...xs),
			minY = Math.min(...ys),
			maxY = Math.max(...ys);
		const aspect = pxHeight / Math.max(1, width);
		const w = Math.max(12, maxX - minX, (maxY - minY) / aspect) * 1.15;
		view = { x: (minX + maxX) / 2 - w / 2, y: (minY + maxY) / 2 - (w * aspect) / 2, w };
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
	$effect(() => {
		if (!fitted && stations.length && width > 0) {
			fitted = true;
			fit(focus);
		}
	});

	// ---- gestures ----
	const pointers = new Map<number, { x: number; y: number }>();
	let moved = 0;
	let pinch: { d: number; w: number } | null = null;
	function toMap(cx: number, cy: number) {
		const r = svg.getBoundingClientRect();
		return { x: view.x + ((cx - r.left) / r.width) * view.w, y: view.y + ((cy - r.top) / r.height) * vh };
	}
	function zoomAt(cx: number, cy: number, factor: number) {
		const p = toMap(cx, cy);
		const w = Math.min(600, Math.max(4, view.w * factor));
		const k = w / view.w;
		view = { x: p.x - (p.x - view.x) * k, y: p.y - (p.y - view.y) * k, w };
	}
	function down(e: PointerEvent) {
		svg.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		moved = 0;
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), w: view.w };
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
			view = { ...view, x: view.x - dx * upp, y: view.y - dy * upp };
		} else if (pointers.size === 2 && pinch) {
			const [a, b] = [...pointers.values()];
			const d = Math.hypot(a.x - b.x, a.y - b.y);
			moved += 10;
			const target = Math.min(600, Math.max(4, (pinch.w * pinch.d) / d));
			zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, target / view.w);
		}
	}
	function up(e: PointerEvent) {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch = null;
		if (moved < 8 && pointers.size === 0) {
			const el = (e.target as Element).closest('[data-station],[data-train]');
			const sid = el?.getAttribute('data-station');
			const tid = el?.getAttribute('data-train');
			if (sid) onstation ? onstation(sid) : (location.hash = `#/station/${sid}`);
			else if (tid) location.hash = `#/train/${tid}`;
		}
	}
	function wheel(e: WheelEvent) {
		e.preventDefault();
		zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * 0.0015));
	}

	const showNames = $derived(view.w < 70);
	const markOf = $derived(new Map(marks.map((m) => [m.station, m.kind])));
	const grid = $derived.by(() => {
		// Survey grid every 0.01 degrees of latitude (about 1.1 km), drawn only near the view.
		const step = view.w > 160 ? 50 : view.w > 60 ? 20 : 10;
		const xs: number[] = [],
			ys: number[] = [];
		for (let x = Math.floor(view.x / step) * step; x < view.x + view.w; x += step) xs.push(x);
		for (let y = Math.floor(view.y / step) * step; y < view.y + vh; y += step) ys.push(y);
		return { xs, ys };
	});
</script>

<div class="wrap" style:height bind:clientWidth={width} bind:clientHeight={pxHeight}>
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
		<g class="grid">
			{#each grid.xs as x (x)}<line x1={x} x2={x} y1={view.y} y2={view.y + vh} />{/each}
			{#each grid.ys as y (y)}<line x1={view.x} x2={view.x + view.w} y1={y} y2={y} />{/each}
		</g>
		{#each water as d, i (i)}<path class="water" {d} />{/each}

		{#each lines as l, i (i)}
			<path
				d={l.d}
				class="line"
				class:commuter={l.commuter}
				stroke={l.color}
				stroke-width={(l.commuter ? 2 : 4) * upp}
				stroke-dasharray={l.commuter ? `${6 * upp} ${4 * upp}` : undefined}
				opacity={route.length ? 0.35 : 1}
			/>
		{/each}
		{#each routePath as r, i (i)}
			<path d={r.d} class="line" stroke={r.color} stroke-width={8 * upp} />
		{/each}

		{#each stations as s (s.id)}
			{@const m = markOf.get(s.id)}
			<g data-station={s.id} class="stn" class:sel={selected === s.id}>
				<circle cx={s.x} cy={s.y} r={(s.hub ? 5 : s.commuter ? 3 : 3.6) * upp} class="dot" stroke-width={1.4 * upp} />
				<circle cx={s.x} cy={s.y} r={14 * upp} fill="transparent" />
				{#if m}
					<circle cx={s.x} cy={s.y} r={10 * upp} class="mark {m}" stroke-width={3 * upp} />
				{/if}
				{#if (showNames && (s.hub || view.w < 30 || m)) || selected === s.id}
					<text x={s.x + 8 * upp} y={s.y + 4 * upp} font-size={12 * upp} stroke-width={3 * upp} class="name">{s.name}</text>
				{/if}
			</g>
		{/each}

		{#each trains as t (t.v.id)}
			<g data-train={t.v.id} class="train" style:transform="translate({t.x}px, {t.y}px)">
				<circle r={5.5 * upp} class="lamp" stroke={color.get(t.v.routeId)} stroke-width={2.6 * upp} />
				{#if t.cargo}<rect x={4 * upp} y={-11 * upp} width={8 * upp} height={8 * upp} class="crate" stroke-width={1.2 * upp} />{/if}
				{#if t.text}<text x={14 * upp} y={-4 * upp} font-size={12 * upp} stroke-width={3 * upp} class="name cargo-name">{t.text}</text>{/if}
			</g>
		{/each}
	</svg>
	<div class="ctl">
		<button onclick={() => zoomAt(svg.getBoundingClientRect().left + width / 2, svg.getBoundingClientRect().top + pxHeight / 2, 0.6)} aria-label="Zoom in">+</button>
		<button onclick={() => zoomAt(svg.getBoundingClientRect().left + width / 2, svg.getBoundingClientRect().top + pxHeight / 2, 1.6)} aria-label="Zoom out">−</button>
		<button onclick={() => fit(focus)} aria-label="Show the whole area">Fit</button>
	</div>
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
	svg {
		width: 100%;
		height: 100%;
		display: block;
		cursor: grab;
	}
	.grid line {
		stroke: var(--rule);
		stroke-width: 0.15;
		opacity: 0.6;
	}
	.water {
		fill: color-mix(in srgb, var(--rule) 55%, var(--paper-2));
		stroke: var(--ink-2);
		stroke-width: 0.12;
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
	.crate {
		fill: var(--brass);
		stroke: var(--slate);
	}
	.ctl {
		position: absolute;
		right: 10px;
		bottom: 10px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.ctl button {
		width: 40px;
		height: 40px;
		border: 2px solid var(--ink);
		background: var(--paper);
		border-radius: 3px;
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.1rem;
		cursor: pointer;
	}
	.ctl button:last-child {
		font-size: 0.85rem;
	}
	@media (prefers-reduced-motion: reduce) {
		.train {
			transition: none;
		}
	}
</style>
