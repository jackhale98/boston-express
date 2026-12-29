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
	import { goto } from '$app/navigation';
	import { fade } from 'svelte/transition';
	import { live } from '../live.svelte';
	import { isCityRail, network } from '../network.svelte';
	import { isCommuterId } from '../netbuild';
	import { game } from '../game/store.svelte';
	import { cityPack } from '../game/meta';
	import type { Leg } from '../game/routing';
	import { sheet, wantSheets } from '../oldmap';
	import { alongOf, cut, onLine, pointAt, rideAlong, trackOf, type Pt, type Track } from '../tracks';

	/** What is riding a leg now. The map places it on the leg's path and splits the leg there: faint behind, bold ahead. */
	export interface Ride {
		id: string;
		/** The train's id; a cart has none. */
		vehicle?: string;
		label: string;
		/** A cart's share of the way, 0 to 1: it runs on the clock. */
		done?: number;
		/** The last station its train was seen at or heading for, where it is drawn once the train stops reporting. */
		seen?: string;
	}
	/** A leg to draw over the network; a `faded` one is already ridden, or can't be. */
	export type MapLeg = Leg & { faded?: boolean; ride?: Ride };
	export interface Mark {
		station: string;
		kind: 'origin' | 'dest' | 'cargo' | 'stranded' | 'here' | 'branch' | 'agency' | 'hq';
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
		alone = false,
		stops = false,
		follow = null,
		cooperative = false
	}: {
		height?: string;
		focus?: string[];
		/** Legs to draw over the network, each along its line's real path, with what is riding them. */
		route?: MapLeg[];
		marks?: Mark[];
		selected?: string | null;
		onstation?: (id: string) => void;
		/** Start with Commuter Rail shown (it can always be toggled on the map). */
		withCommuter?: boolean;
		/** Start with ferry routes shown. */
		withBoats?: boolean;
		/** Start with the buses shown (drawn only when zoomed in). */
		withBuses?: boolean;
		/** The line this map is about (a line page): always drawn, whatever layers are on, with the rest faded behind it. */
		line?: string | null;
		/** Game view: the network fades back; only marked stations, the route and what rides it stand out. Your other
		 *  shipments aren't on it: it shows what it is given. */
		quiet?: boolean;
		/** One job or shipment is open: of the lines, only those on its route are drawn. */
		alone?: boolean;
		/** Every station drawn at any zoom, to be picked (the map room, where branches open): with `quiet`, the lines
		 *  stay faded and the trains off, but the stations stand out. */
		stops?: boolean;
		/** Keep the view centred on a moving train, or on a station. */
		follow?: { vehicle?: string; station?: string } | null;
		/** A map in the middle of a page: one finger scrolls the page, two fingers move the map. */
		cooperative?: boolean;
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
	/** What the lines are drawn for. While the map moves it can lag behind where the map has got to (camera). */
	let view = $state({ x: -50, y: -45, w: 100 });
	/** What the survey is drawn for: it only grows and shrinks with the map, so it is drawn when that comes to rest. */
	let ground = $state.raw({ x: -50, y: -45, w: 100 });
	/** The map is being moved: trains and goods hold still, since each step of theirs paints it anew. */
	let moving = $state(false);
	const vh = $derived((view.w * pxHeight) / Math.max(1, width));
	const upp = $derived(view.w / Math.max(1, width)); // map units per screen pixel
	// Drawn this much past each edge, in pixels, for a moving map to have something to show there.
	const ox = $derived(Math.round(width * 0.1));
	const oy = $derived(Math.round(pxHeight * 0.1));

	const net = $derived(network.net);
	let crOn = $state(untrack(() => withCommuter));
	let boatsOn = $state(untrack(() => withBoats));
	let busesOn = $state(untrack(() => withBuses));
	const hasBoats = $derived(!!net?.routes.some((r) => r.mode === 'ferry'));
	const hasBuses = $derived(!!net?.routes.some((r) => r.mode === 'bus'));
	// The Silver Line is drawn with the subway, as the MBTA's own map does; other buses are a layer.
	const isSilver = (r: { mode: string; short: string }) => r.mode === 'bus' && /^SL/i.test(r.short);
	/** The lines the open job rides, when the map is about it alone (whatever layers are on). */
	const itsLines = $derived(alone && route.length ? new Set(route.map((l) => l.routeId)) : null);
	const routes = $derived(
		net?.routes.filter((r) =>
			itsLines ? itsLines.has(r.id) : r.id === line || (r.mode === 'commuter' ? crOn : r.mode === 'ferry' ? boatsOn : r.mode === 'bus' ? busesOn || isSilver(r) : true)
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
			(net?.shapes[r.id] ?? []).map((pts, k) => ({
				key: `${r.id}|${k}`,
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
						hub: s.routes.filter((r) => modeOf.get(r) !== 'bus' || silverIds.has(r)).length > 1,
						commuter: s.routes.every((r) => isCommuterId(r)),
						own: !!line && s.routes.includes(line),
						city: s.routes.some((r) => isCityRail(modeOf.get(r) ?? 'bus')),
						// Only a bus stops here: shown when buses are shown and the map is zoomed in.
						busOnly: s.routes.every((r) => modeOf.get(r) === 'bus' && !silverIds.has(r))
					}))
			: []
	);
	const color = $derived(new Map(net?.routes.map((r) => [r.id, r.color]) ?? []));
	// The trains carrying your goods: marked on the open maps, where every train is shown.
	const cargo = $derived(
		new Set(
			quiet
				? []
				: (game.state?.shipments ?? []).flatMap((s) =>
						s.status === 'active' ? s.lots.filter((l) => l.state === 'riding' && l.vehicleId).map((l) => l.vehicleId!) : []
					)
		)
	);
	const trains = $derived(
		quiet || !net
			? []
			: // Each vehicle once, by its id (the map's list is keyed by it).
				[...new Map(Object.values(live.vehicles).map((v) => [v.id, v])).values()]
					.filter((v) => shownIds.has(v.routeId) || cargo.has(v.id))
					.map((v) => {
						const [lon, lat] = onLine(net, v);
						return { v, x: px(lon), y: py(lat), bus: modeOf.get(v.routeId) === 'bus', timetable: v.source === 'timetable', cargo: cargo.has(v.id) };
					})
	);

	// ---- the route, and what rides it ----
	const pathOf = (pts: Pt[]) => 'M' + pts.map(([lon, lat]) => `${px(lon).toFixed(2)} ${py(lat).toFixed(2)}`).join('L');
	const ways = $derived(net ? route.map((l) => ({ l, track: trackOf(net, l.routeId, l.stops) })).filter((w): w is { l: MapLeg; track: Track } => !!w.track) : []);
	/** One mark for each train or cart, however many shipments it carries, and how far along its leg it is. */
	const riders = $derived.by(() => {
		const out = new Map<string, { key: string; vehicle?: string; labels: string[]; routeId: string; mode: string; track: Track; along: number; lost: boolean }>();
		for (const { l, track } of ways) {
			if (!l.ride) continue;
			const key = l.ride.vehicle ?? l.ride.id;
			const had = out.get(key);
			if (had) {
				if (!had.labels.includes(l.ride.label)) had.labels.push(l.ride.label);
				continue;
			}
			const v = l.ride.vehicle ? live.vehicles[l.ride.vehicle] : undefined;
			const seen = l.ride.seen ? l.stops.indexOf(l.ride.seen) : -1;
			const along = v ? rideAlong(track, l.stops, v) : l.ride.done !== undefined ? l.ride.done * track.length : (track.stops[seen] ?? 0);
			out.set(key, { key, vehicle: l.ride.vehicle, labels: [l.ride.label], routeId: l.routeId, mode: l.mode, track, along, lost: l.ride.done === undefined && (!v || v.source === 'timetable') });
		}
		return out;
	});
	// Each moves along the track to its next reported place, and the split in the line moves with it.
	const GLIDE_MS = 8000;
	const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	let shown = $state.raw(new Map<string, number>());
	/** The leg each was last placed on: on a new one it starts afresh. */
	let placedOn = new Map<string, string>();
	$effect(() => {
		const to = new Map([...riders].map(([k, r]) => [k, r.along]));
		const legs = new Map([...riders].map(([k, r]) => [k, `${r.routeId}|${r.track.length}`]));
		const from = untrack(() => new Map([...to].map(([k, a]) => [k, placedOn.get(k) === legs.get(k) ? (shown.get(k) ?? a) : a])));
		placedOn = legs;
		if (still() || [...to].every(([k, a]) => Math.abs(a - from.get(k)!) < 0.002)) {
			shown = to;
			return;
		}
		shown = from;
		const t0 = performance.now();
		let last = t0;
		let raf = requestAnimationFrame(function step(t) {
			const f = Math.min(1, Math.max(0, (t - t0) / GLIDE_MS));
			// A slow glide: fifteen steps a second look smooth and spare the battery.
			if (!moving && (f === 1 || t - last > 60)) {
				last = t;
				shown = new Map([...to].map(([k, a]) => [k, from.get(k)! + (a - from.get(k)!) * f]));
			}
			if (f < 1 || moving) raf = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(raf);
	});
	const loads = $derived(
		[...riders.values()].map((r) => {
			const at = pointAt(r.track, shown.get(r.key) ?? r.along);
			return { ...r, at, x: px(at[0]), y: py(at[1]), text: r.labels.join(', ') };
		})
	);
	const routePath = $derived.by(() => {
		const at = new Map(loads.map((r) => [r.key, r]));
		return ways.flatMap(({ l, track }) => {
			const look = {
				walk: l.routeId === 'WALK',
				mode: l.mode,
				color: l.routeId === 'WALK' ? 'var(--ink-2)' : l.mode === 'ferry' ? 'var(--harbor)' : (color.get(l.routeId) ?? 'var(--ink)')
			};
			const r = l.ride && at.get(l.ride.vehicle ?? l.ride.id);
			if (!r) return [{ ...look, faded: !!l.faded, d: pathOf(track.pts) }];
			// Split where the mark is drawn, whichever shipment's leg placed it.
			const k = r.track === track ? (shown.get(r.key) ?? r.along) : alongOf(track, r.at).along;
			return [
				{ ...look, faded: true, d: pathOf(cut(track, 0, k)) },
				{ ...look, faded: false, d: pathOf(cut(track, k, track.length)) }
			];
		});
	});
	// A job closed: its route stays on the map while that draws back from it, and goes once it is there.
	let leaving = $state.raw<typeof routePath>([]);
	let had: typeof routePath = [];
	$effect.pre(() => {
		if (routePath.length) leaving = [];
		else if (had.length) leaving = had;
		had = routePath;
	});
	$effect(() => {
		if (!leaving.length || moving) return;
		const t = setTimeout(() => (leaving = []), 120);
		return () => clearTimeout(t);
	});
	const drawnRoute = $derived(routePath.length ? routePath : leaving);

	// Water and shoreline: Boston's built nightly from OpenStreetMap, New York's from the Census's county waters
	// (scripts/etl/nyc_water.py). The map works without it.
	let water = $state<string[]>([]);
	onMount(async () => {
		let polys = waterOf.get(here);
		if (!polys) {
			polys = (async () => {
				try {
					const res = await fetch(new URL(here === 'boston' ? 'data/water.json' : `data/cities/${here}/water.json`, document.baseURI));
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
	// The survey is two pictures under the lines, toned once (oldmap.ts) and from then on only moved and stretched, which
	// costs nothing: all of it, small, so that no gesture runs off its edge, and over that the part in view, sharp.
	let wholeCanvas = $state<HTMLCanvasElement>();
	let oldCanvas = $state<HTMLCanvasElement>();
	/** Counts up as a sheet comes in. */
	let sheetsIn = $state(0);
	/** The paper they are toned to, by day or by night. */
	let paper = $state('');
	onMount(() => {
		const dark = matchMedia('(prefers-color-scheme: dark)');
		const look = () => (paper = getComputedStyle(wrapEl).backgroundColor);
		look();
		dark.addEventListener('change', look);
		return () => dark.removeEventListener('change', look);
	});
	let resting: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(resting));
	const sheetOf = (i: OldImg) => new URL(`${oldDir}/${i.href}`, document.baseURI).href;
	/** Draw these sheets, faint on the paper, at `s` canvas pixels a map unit from this corner. */
	function survey(c: CanvasRenderingContext2D, images: OldImg[], left: number, top: number, s: number) {
		const { width: w, height: h } = c.canvas;
		c.globalAlpha = 1;
		c.fillStyle = paper;
		c.fillRect(0, 0, w, h);
		c.globalAlpha = quiet ? 0.4 : 0.62;
		for (const i of images) {
			const el = sheet(sheetOf(i), paper);
			if (!el) continue;
			// Edges on whole pixels, so that no seam shows between two sheets; and only the part in view is copied.
			const [x0, x1] = [px(i.west), px(i.east)].map((x) => Math.round((x - left) * s));
			const [y0, y1] = [py(i.north), py(i.south)].map((y) => Math.round((y - top) * s));
			const [cx0, cx1] = [Math.max(0, x0), Math.min(w, x1)];
			const [cy0, cy1] = [Math.max(0, y0), Math.min(h, y1)];
			if (cx1 <= cx0 || cy1 <= cy0) continue;
			const [kx, ky] = [el.width / (x1 - x0), el.height / (y1 - y0)];
			// Shrunk a good deal, a sheet shimmers unless it is averaged first.
			c.imageSmoothingQuality = kx > 1.5 ? 'medium' : 'low';
			c.drawImage(el, (cx0 - x0) * kx, (cy0 - y0) * ky, (cx1 - cx0) * kx, (cy1 - cy0) * ky, cx0, cy0, cx1 - cx0, cy1 - cy0);
		}
		c.globalAlpha = 1;
		if (!oldFrame) return;
		const [x, y, fw, fh, f] = [(oldFrame.x - left) * s, (oldFrame.y - top) * s, oldFrame.w * s, oldFrame.h * s, oldFrame.f * s];
		// Clear paper, fading from here to there.
		const clear = paper.replace(/^rgb\((.*)\)$/, 'rgba($1, 0)');
		for (const [x0, y0, x1, y1, a, b, d, e] of [
			[x, 0, x + f, 0, x - 2, y - 2, f + 2, fh + 4],
			[x + fw, 0, x + fw - f, 0, x + fw - f, y - 2, f + 2, fh + 4],
			[0, y, 0, y + f, x - 2, y - 2, fw + 4, f + 2],
			[0, y + fh, 0, y + fh - f, x - 2, y + fh - f, fw + 4, f + 2]
		]) {
			const g = c.createLinearGradient(x0, y0, x1, y1);
			g.addColorStop(0, paper);
			g.addColorStop(1, clear);
			c.fillStyle = g;
			c.fillRect(a, b, d, e);
		}
	}
	/** Safari holds a canvas's memory until it is collected, unless it is emptied. */
	const emptied = (c: HTMLCanvasElement) => ({ destroy: () => void (c.width = c.height = 0) });
	const WHOLE_PX = 1536;
	$effect(() => {
		void sheetsIn;
		if (!old || !oldOn || !wholeCanvas || !paper || !oldFrame) return;
		const s = WHOLE_PX / oldFrame.w;
		const h = Math.round(oldFrame.h * s);
		const all = old.images.filter((i) => i.level === 0);
		// Drawn once: the rest of the sheets coming in don't change it.
		const now = `${oldDir} ${paper} ${quiet} ${all.filter((i) => sheet(sheetOf(i), paper)).length}`;
		if (wholeCanvas.dataset.drawn === now) return;
		wholeCanvas.dataset.drawn = now;
		wholeCanvas.width = WHOLE_PX;
		wholeCanvas.height = h;
		const c = wholeCanvas.getContext('2d', { alpha: false });
		if (c) survey(c, all, oldFrame.x, oldFrame.y, s);
		untrack(place);
	});
	/** How far past the edges the sharp part goes, as a share of the map. */
	const OVER = 0.2;
	$effect(() => {
		void sheetsIn;
		if (!old || !oldOn || !oldCanvas || !paper || width <= 0 || pxHeight <= 0) return;
		const dpr = Math.min(2, devicePixelRatio || 1);
		const [w, h] = [Math.round(width * (1 + 2 * OVER) * dpr), Math.round(pxHeight * (1 + 2 * OVER) * dpr)];
		if (oldCanvas.width !== w || oldCanvas.height !== h) [oldCanvas.width, oldCanvas.height] = [w, h];
		const c = oldCanvas.getContext('2d', { alpha: false });
		if (!c) return;
		const s = (width * dpr) / ground.w; // canvas pixels per map unit
		const [left, top] = [ground.x - (OVER * width * dpr) / s, ground.y - (OVER * pxHeight * dpr) / s];
		// The first level sharp enough for this zoom. The overview, or what's to hand of other levels, shows until it comes.
		const levels = [...old.levels].sort((a, b) => a.level - b.level);
		const pick = (levels.find((l) => l.pxPerDeg >= COS * K * s) ?? levels[levels.length - 1]).level;
		const inView = old.images.filter((i) => px(i.east) > left && px(i.west) < left + w / s && py(i.south) > top && py(i.north) < top + h / s);
		const under = inView.filter((i) => i.level === 0);
		const over = pick > 0 ? inView.filter((i) => i.level === pick) : [];
		const have = (i: OldImg) => !!sheet(sheetOf(i), paper);
		// Fetched once the map comes to rest: toning a sheet takes a moment, which a moving map hasn't got.
		clearTimeout(resting);
		const missing = [...under, ...over].filter((i) => !have(i)).map(sheetOf);
		if (missing.length) resting = setTimeout(() => wantSheets(missing, () => sheetsIn++), sheetsIn ? 120 : 0);
		survey(c, over.length && over.every(have) ? over : [...under, ...over], left, top, s);
		untrack(place);
	});

	// ---- moving the view ----
	// The lines keep their width at every zoom, so each step of one is a new drawing of them; the survey under them is
	// only moved (above). A device that can't draw the lines every frame shows its last drawing of them, shifted and
	// stretched, for the frames between.
	let layer: HTMLDivElement;
	/** Where the map has got to, while that isn't yet what is drawn. */
	let cam: { x: number; y: number; w: number } | null = null;
	const REST_MS = 140;
	/** However slow the device, the lines are drawn anew before they show this much thicker or smaller than they are. */
	const STRETCH = 1.5;
	let rest: ReturnType<typeof setTimeout> | undefined;
	/** When the lines may be drawn again: a slow device spends less than half of a gesture on it. */
	let ready = 0;
	/** Counts the moves, to tell a map at rest from one whose last picture took long to paint. */
	let moves = 0;
	const camera = () => cam ?? view;
	/** Map units per screen pixel, as it is seen now. */
	const per = () => camera().w / Math.max(1, width);
	/** Put each picture where the map has got to. */
	function place() {
		const c = camera(),
			u = per();
		const from = (v: { x: number; y: number; w: number }) => {
			const [x, y, k] = [(v.x - c.x) / u, (v.y - c.y) / u, v.w / c.w];
			return x || y || k !== 1 ? `translate(${x}px, ${y}px) scale(${k})` : '';
		};
		if (layer) layer.style.transform = from(view);
		if (oldCanvas) oldCanvas.style.transform = from(ground);
		if (wholeCanvas && oldFrame) wholeCanvas.style.transform = `translate(${(oldFrame.x - c.x) / u}px, ${(oldFrame.y - c.y) / u}px) scale(${oldFrame.w / u / WHOLE_PX})`;
	}
	/** Turn the map to this. By `hand` (or in a glide), whatever moves on the map itself waits until it is done. */
	function look(to: { x: number; y: number; w: number }, hand = true) {
		cam = to;
		moves++;
		if (hand) moving = true;
		clearTimeout(rest);
		rest = setTimeout(rested, REST_MS);
		const k = view.w / to.w;
		if (performance.now() >= ready || k < 1 / STRETCH || k > STRETCH) draw();
		else place();
	}
	/** The time is up; but it runs on while a picture is painted, so only two frames with no move in them are rest. */
	function rested() {
		const n = moves;
		requestAnimationFrame(() => requestAnimationFrame(() => n === moves && stop()));
	}
	/** Draw the lines for where the map has got to, and see how long that holds the next frames up. */
	function draw() {
		if (cam) view = cam;
		cam = null;
		// A long zoom without a rest: the survey is drawn on the way too, where that is no trouble.
		if (ready === 0 && Math.abs(Math.log2(ground.w / view.w)) > 1) ground = view;
		const from = performance.now();
		ready = Infinity;
		requestAnimationFrame(() => {
			if (performance.now() - from < 30) ready = 0;
			requestAnimationFrame(() => {
				const now = performance.now(),
					took = now - from;
				if (took > 70) ready = now + Math.min(1.5 * took, 150);
				else if (ready === Infinity) ready = 0;
			});
		});
	}
	function stop() {
		clearTimeout(rest);
		moves++;
		draw();
		ground = view;
		moving = false;
	}
	// A new drawing and the end of the old one's shift come in the same frame.
	$effect(() => {
		void [view, width, pxHeight, oldFrame, wholeCanvas, oldCanvas];
		untrack(place);
	});
	$effect(() => () => clearTimeout(rest));
	const FLY_MS = 700;
	let flying = 0;
	function stopFlying() {
		cancelAnimationFrame(flying);
		flying = 0;
	}
	/** Glide to a view, zooming about the one point both share, so it reads as a single move of the camera. */
	function fly(to: { x: number; y: number; w: number }) {
		stopFlying();
		if (still()) {
			cam = to;
			return stop();
		}
		const a = { ...camera() };
		const ratio = pxHeight / Math.max(1, width);
		const zoom = Math.log(to.w / a.w);
		const c0 = { x: a.x + a.w / 2, y: a.y + (a.w * ratio) / 2 },
			c1 = { x: to.x + to.w / 2, y: to.y + (to.w * ratio) / 2 };
		// What the glide was for (a job opened, a job closed) can hold up its first frames: it waits for them, not skips.
		let [last, gone] = [0, 0];
		moving = true;
		flying = requestAnimationFrame(function step(t) {
			if (last) gone += Math.min(t - last, 34);
			last = t;
			const f = Math.min(1, gone / FLY_MS);
			if (f === 1) {
				flying = 0;
				cam = to;
				return stop();
			}
			const k = f < 0.5 ? 4 * f ** 3 : 1 - (2 - 2 * f) ** 3 / 2;
			const w = a.w * Math.exp(zoom * k);
			const m = Math.abs(zoom) > 0.05 ? (w - a.w) / (to.w - a.w) : k;
			look({ x: c0.x + (c1.x - c0.x) * m - w / 2, y: c0.y + (c1.y - c0.y) * m - (w * ratio) / 2, w });
			flying = requestAnimationFrame(step);
		});
	}
	$effect(() => stopFlying);

	/** Show these stations and the way between them: at once when the map opens, as a glide after that. */
	function fit(ids: string[], glide = true) {
		const pts = (ids.length ? ids : stations.filter((s) => s.city).map((s) => s.id))
			.map((id) => net?.stations[id])
			.filter(Boolean) as { lat: number; lon: number }[];
		if (!pts.length) return;
		// The line can bow out past its stations.
		const way = ids.length ? ways.flatMap((w) => w.track.pts) : [];
		const xs = [...pts.map((p) => px(p.lon)), ...way.map((p) => px(p[0]))],
			ys = [...pts.map((p) => py(p.lat)), ...way.map((p) => py(p[1]))];
		const minX = Math.min(...xs),
			maxX = Math.max(...xs),
			minY = Math.min(...ys),
			maxY = Math.max(...ys);
		// Leave room in screen pixels: the controls on the right, station names (which run rightwards), the credit.
		const padL = 24,
			padR = Math.min(170, width * 0.3),
			padT = 26,
			padB = 34;
		const uw = Math.max(60, width - padL - padR),
			uh = Math.max(60, pxHeight - padT - padB);
		const dx = maxX - minX,
			dy = maxY - minY;
		const scale = Math.max(dx / uw, dy / uh, 12 / Math.max(1, width)); // map units per pixel
		const to = { x: minX - padL * scale - (uw * scale - dx) / 2, y: minY - padT * scale - (uh * scale - dy) / 2, w: scale * width };
		if (glide) return fly(to);
		cam = to;
		stop();
	}
	// Follow a train (or a station) as it moves; zoom in close enough to read the stations around it. Moving the map
	// by hand lets go of it.
	let letGo = $state.raw<typeof follow>(null);
	let followed: typeof follow = null;
	$effect(() => {
		if (!follow || !net || letGo === follow) return;
		const mark = follow.vehicle ? loads.find((r) => r.vehicle === follow.vehicle) : undefined;
		const v = follow.vehicle ? live.vehicles[follow.vehicle] : undefined;
		const st = follow.station ? net.stations[follow.station] : undefined;
		const at = mark ?? (v ?? st ? { x: px((v ?? st)!.lon), y: py((v ?? st)!.lat) } : null);
		if (!at) return;
		const { x, y } = at;
		const fresh = followed !== follow;
		followed = follow;
		untrack(() => {
			if (flying && !fresh) return;
			const w = fresh ? Math.min(camera().w, 26) : camera().w;
			const to = { x: x - w / 2, y: y - (w * pxHeight) / Math.max(1, width) / 2, w };
			if (fresh) fly(to);
			else look(to, false);
		});
	});
	/** The player has the map: no glide or train moves it from under them. */
	function takeHold() {
		if (flying) {
			stopFlying();
			clearTimeout(rest);
			rest = setTimeout(rested, REST_MS);
		}
		letGo = follow;
	}
	let fitted = false;
	let fittedTo = '';
	$effect(() => {
		const key = focus.join(',');
		if (!stations.length || width <= 0) return;
		// Fit once on load, and again whenever what the map is about changes (not while following a train).
		if (!fitted || (key !== fittedTo && !follow)) {
			const glide = fitted;
			fitted = true;
			fittedTo = key;
			untrack(() => fit(focus, glide));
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
		const r = wrapEl.getBoundingClientRect();
		return { x: camera().x + (cx - r.left - wrapEl.clientLeft) * per(), y: camera().y + (cy - r.top - wrapEl.clientTop) * per() };
	}
	function zoomAt(cx: number, cy: number, factor: number) {
		takeHold();
		const p = toMap(cx, cy);
		const c = camera();
		const w = Math.min(MAX_W, Math.max(4, c.w * factor));
		const k = w / c.w;
		look({ x: p.x - (p.x - c.x) * k, y: p.y - (p.y - c.y) * k, w });
	}
	/** The + and − buttons: about the middle, and drawn at once. */
	function zoomBy(factor: number) {
		const r = wrapEl.getBoundingClientRect();
		zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor);
		stop();
	}
	// A finger or a wheel reports more often than the screen draws, two fingers twice as often again: the view moves
	// once a frame, by all of it.
	let due = 0;
	let dragged = { x: 0, y: 0 };
	let wheeled: { x: number; y: number; by: number } | null = null;
	function soon() {
		due ||= requestAnimationFrame(settle);
	}
	function settle() {
		cancelAnimationFrame(due);
		due = 0;
		if (dragged.x || dragged.y) {
			const c = camera();
			look({ ...c, x: c.x - dragged.x * per(), y: c.y - dragged.y * per() });
			dragged = { x: 0, y: 0 };
		}
		if (pointers.size === 2 && pinch) {
			const [a, b] = [...pointers.values()];
			const d = Math.hypot(a.x - b.x, a.y - b.y);
			const mx = (a.x + b.x) / 2,
				my = (a.y + b.y) / 2;
			// Two fingers move the map with their midpoint and zoom with their spread.
			const c = camera();
			cam = { ...c, x: c.x - (mx - pinch.mx) * per(), y: c.y - (my - pinch.my) * per() };
			pinch.mx = mx;
			pinch.my = my;
			const target = Math.min(MAX_W, Math.max(4, (pinch.w * pinch.d) / d));
			zoomAt(mx, my, target / c.w);
		}
		if (wheeled) {
			zoomAt(wheeled.x, wheeled.y, Math.exp(wheeled.by * 0.0015));
			wheeled = null;
		}
	}
	$effect(() => () => cancelAnimationFrame(due));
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
		settle();
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 1) start = { x: e.clientX, y: e.clientY };
		moved = 0;
		if (pointers.size === 2) {
			twoFinger = true;
			hint = false;
			const [a, b] = [...pointers.values()];
			pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), w: camera().w, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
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
			takeHold();
			dragged = { x: dragged.x + dx, y: dragged.y + dy };
			soon();
		} else if (pointers.size === 2 && pinch) {
			moved += 10;
			takeHold();
			soon();
		}
	}
	/** The station nearest a point on screen, within a fingertip (14 px). */
	function nearestStation(cx: number, cy: number): string | null {
		const p = toMap(cx, cy);
		let best: string | null = null;
		let d2 = (14 * per()) ** 2;
		for (const st of stations) {
			const d = (st.x - p.x) ** 2 + (st.y - p.y) ** 2;
			if (d < d2) [best, d2] = [st.id, d];
		}
		return best;
	}
	/** The train drawn under a point on screen: a dot no wider than its line has no shape for the browser to find. */
	function nearestTrain(cx: number, cy: number): string | null {
		let best: string | null = null;
		let d2 = 7 ** 2;
		for (const el of svg.querySelectorAll('.train[data-train]')) {
			const r = el.getBoundingClientRect();
			const d = (r.x + r.width / 2 - cx) ** 2 + (r.y + r.height / 2 - cy) ** 2;
			if (d < d2) [best, d2] = [el.getAttribute('data-train'), d];
		}
		return best;
	}
	function up(e: PointerEvent) {
		settle();
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch = null;
		if (pointers.size === 0) twoFinger = false;
		if (moved < 8 && pointers.size === 0) {
			// What is under the pointer, not the event's target: the map holds the pointer while it can be dragged
			// (setPointerCapture), and a held pointer's events all land on the map itself. A train under it first;
			// otherwise the nearest station within reach, since stations' tap areas overlap when zoomed out.
			const under = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element);
			const tid = under.closest('[data-train]')?.getAttribute('data-train') ?? nearestTrain(e.clientX, e.clientY);
			const sid = tid ? null : nearestStation(e.clientX, e.clientY);
			if (sid) onstation ? onstation(sid) : goto(`#/station/${sid}`);
			else if (tid) goto(`#/train/${tid}`);
		}
	}
	function wheel(e: WheelEvent) {
		// A cooperative map lets the page scroll; a pinch on a trackpad (ctrlKey) still zooms.
		if (cooperative && !e.ctrlKey) return;
		e.preventDefault();
		takeHold();
		wheeled = { x: e.clientX, y: e.clientY, by: (wheeled?.by ?? 0) + e.deltaY };
		soon();
	}

	/** What lies in view, or near enough for its name to reach in: the rest of the city isn't drawn, or named. */
	const inView = $derived.by(() => {
		const mx = (180 + ox) * upp,
			my = (40 + oy) * upp;
		const [x0, x1, y0, y1] = [view.x - mx, view.x + view.w + mx, view.y - my, view.y + vh + my];
		return (p: { x: number; y: number }) => p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1;
	});
	/** How a station is drawn at this zoom, or null for not at all. */
	function dotOf(s: (typeof stations)[number]) {
		const m = markOf.get(s.id);
		const branch = branchAt.has(s.id);
		const key = s.hub || terminals.has(s.id);
		const chosen = !!m || branch || selected === s.id;
		// On a line page, the other lines' stations step back and wait until the map is zoomed in.
		const dim = !!line && !s.own && !chosen;
		// Stations shown only to be picked are pinpricks until the map is zoomed in.
		const pin = stops && !near && !chosen;
		const special = chosen || routeStops.has(s.id) || s.own;
		if (!special && !(stops && (!s.busOnly || near)) && !(!quiet && (dim || s.busOnly ? near : key || near))) return null;
		return { m, branch, dim, special, r: m ? 4.5 : pin ? (key ? 2 : 1.4) : key ? 3.6 : 2.4, ring: pin ? 0.7 : key ? 1.5 : 1.1 };
	}
	/** The stations with nothing to mark, by how they look: one path of round dots for all that look alike, so that a
	 *  zoom changes a few widths rather than every station in the city. */
	const plainDots = $derived.by(() => {
		const out = new Map<string, { key: string; r: number; ring: number; dim: boolean; d: string }>();
		for (const s of stations) {
			const dot = dotOf(s);
			if (!dot || dot.special) continue;
			const key = `${dot.r}|${dot.dim}`;
			const set = out.get(key) ?? { key, r: dot.r, ring: dot.ring, dim: dot.dim, d: '' };
			out.set(key, set);
			set.d += `M${s.x.toFixed(2)} ${s.y.toFixed(2)}h0`;
		}
		return [...out.values()];
	});
	const seen = $derived(stations.filter(inView));
	/** Those drawn one by one: marked, on the way, on this page's line, or named. */
	const single = $derived(seen.map((s) => ({ s, dot: dotOf(s) })).filter((x) => x.dot?.special || (x.dot && labelled.has(x.s.id))));
	/** The marks that are the company's own offices, drawn behind the station. */
	const OFFICES: ReadonlySet<Mark['kind']> = new Set(['branch', 'agency', 'hq']);
	const near = $derived(view.w < 36); // close enough to show every station
	const close = $derived(view.w < 16); // close enough to name every station
	const far = $derived(view.w > 80);
	const markOf = $derived(new Map(marks.filter((m) => !OFFICES.has(m.kind)).map((m) => [m.station, m.kind])));
	// Your branch offices: a small square office drawn behind the station, alongside any other mark; an agency has a
	// second floor, and headquarters is a bigger one in brass.
	const hqAt = $derived(new Set(marks.filter((m) => m.kind === 'hq').map((m) => m.station)));
	const agencyAt = $derived(new Set(marks.filter((m) => m.kind === 'agency').map((m) => m.station)));
	const branchAt = $derived(new Set(marks.filter((m) => OFFICES.has(m.kind)).map((m) => m.station)));
	// Station names are placed most important first and skipped where they'd overlap one already placed.
	// Your goods' own labels come first, each where its train is heading rather than redone at every step of its glide.
	const spotted = $derived([...riders.values()].map((r) => (([lon, lat]) => ({ ...r, x: px(lon), y: py(lat) }))(pointAt(r.track, r.along))));
	const labelled = $derived.by(() => {
		const want = seen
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
		type Box = { x0: number; y0: number; x1: number; y1: number };
		const hit = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
		const around = (x: number, y: number, r: number): Box => ({ x0: x - r * upp, y0: y - r * upp, x1: x + r * upp, y1: y + r * upp });
		const beside = (x: number, y: number, name: string, size: number, left: boolean): Box => {
			const long = (11 + name.length * size * 0.56) * upp;
			return { x0: left ? x - long : x + 7 * upp, y0: y - 8 * upp, x1: left ? x - 7 * upp : x + long, y1: y + 6 * upp };
		};
		// What a name should keep off: your goods, and the marked stations.
		const spots = [...spotted.map((r) => ({ id: r.key, b: around(r.x, r.y, 8) })), ...seen.filter((s) => markOf.has(s.id)).map((s) => ({ id: s.id, b: around(s.x, s.y, 8) }))];
		const placed: Box[] = [];
		const out = new Map<string, 'left' | 'right'>();
		const named: { name: string; x: number; y: number }[] = [];
		/** On the right, or the left where that's taken; over a mark only for a name that matters. */
		const place = (id: string, name: string, x: number, y: number, size: number, must: boolean) => {
			const sides = (['right', 'left'] as const).map((side) => ({ side, b: beside(x, y, name, size, side === 'left') })).filter((c) => !placed.some((p) => hit(c.b, p)));
			const clear = (c: (typeof sides)[number]) => !spots.some((o) => o.id !== id && hit(c.b, o.b));
			// A name that matters isn't cut off by the map's edge while the other side has room.
			const whole = (c: (typeof sides)[number]) => !quiet || (c.b.x0 >= view.x && c.b.x1 <= view.x + view.w);
			const pick = sides.find((c) => clear(c) && whole(c)) ?? (must ? (sides.find(whole) ?? sides[0]) : undefined);
			if (!pick) return false;
			placed.push(pick.b);
			out.set(id, pick.side);
			return true;
		};
		for (const r of spotted) place(r.key, r.labels.join(', '), r.x, r.y, 13, true);
		for (const { s, size, rank } of want) {
			// Stations that share a name and a street corner (Times Sq-42 St, one per line) are named once.
			if (named.some((n) => n.name === s.name && Math.hypot(n.x - s.x, n.y - s.y) < 2.5)) continue;
			if (place(s.id, s.name, s.x, s.y, size, rank <= 1)) named.push({ name: s.name, x: s.x, y: s.y });
		}
		return out;
	});
</script>

<div class="wrap" bind:this={wrapEl} class:cooperative style:height bind:clientWidth={width} bind:clientHeight={pxHeight}>
	{#if hint}<p class="hint" aria-hidden="true">Use two fingers to move the map</p>{/if}
	{#if showOld}
		<canvas class="old whole" use:emptied bind:this={wholeCanvas} aria-hidden="true"></canvas>
		<canvas class="old" use:emptied bind:this={oldCanvas} style:inset="{-OVER * 100}%" style:transform-origin="{OVER * width}px {OVER * pxHeight}px" aria-hidden="true"></canvas>
	{/if}
	<div class="layer" class:moving bind:this={layer} style:inset="{-oy}px {-ox}px" style:transform-origin="{ox}px {oy}px">
	<svg
		bind:this={svg}
		viewBox="{view.x - ox * upp} {view.y - oy * upp} {view.w + 2 * ox * upp} {vh + 2 * oy * upp}"
		role="application"
		aria-label="Map of rail lines, stations and live trains. Drag to move, pinch or scroll to zoom, tap a station."
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		onwheel={wheel}
	>
		{#if !showOld}
			{#each water as d, i (i)}<path class="water" {d} />{/each}
		{/if}

		{#each lines as l (l.key)}
			<!-- Behind a planned route, or behind the line a line page is about, the rest of the network fades back. -->
			{@const back = drawnRoute.length > 0 || (!!line && !l.own)}
			<g class="way" out:fade={{ duration: still() ? 0 : 350 }}>
			{#if l.own}<path d={l.d} class="line" stroke="var(--paper)" stroke-width={l.mode === 'subway' || l.mode === 'light' ? 7 : 5.5} stroke-opacity="0.85" />{/if}
			{#if l.silver}
				<path d={l.d} class="line" stroke={l.color} stroke-width={quiet ? 1.6 : 2.2} stroke-opacity={back ? 0.22 : l.own ? 1 : quiet ? 0.38 : 0.9} />
			{:else if l.mode === 'bus'}
				<!-- Other buses only when zoomed in, unless the player asked for them, and never in the quiet game view unless on the planned route. -->
				{#if l.own}
					<path d={l.d} class="line" stroke={l.color} stroke-width="2.2" />
				{:else if (near || (busesOn && !withBuses)) && !quiet}
					<path d={l.d} class="line" stroke={l.color} stroke-width="1.2" stroke-opacity={back ? 0.22 : 0.7} />
				{/if}
			{:else if l.mode === 'ferry'}
				<path
					d={l.d}
					class="line"
					stroke={l.color}
					stroke-width={l.own ? 2.4 : quiet ? 1.4 : 1.8}
					stroke-dasharray="7 5"
					stroke-opacity={back ? 0.22 : l.own ? 1 : quiet ? 0.3 : 0.85}
				/>
			{:else}
				<path
					d={l.d}
					class="line"
					stroke={l.color}
					stroke-width={l.commuter ? (l.own ? 2.4 : 1.4) : quiet ? 2.2 : 3}
					stroke-dasharray={l.commuter ? '5 4' : undefined}
					stroke-opacity={back ? 0.22 : l.own ? 1 : quiet ? (l.commuter ? 0.3 : 0.38) : l.commuter ? 0.75 : 1}
				/>
			{/if}
			</g>
		{/each}
		{#each drawnRoute as r, i (i)}
			<path
				out:fade={{ duration: still() ? 0 : 350 }}
				d={r.d}
				class="line"
				stroke={r.color}
				stroke-width={(r.walk ? 2.4 : r.mode === 'bus' ? 3.6 : 5) * (r.faded ? 0.5 : 1) * upp}
				stroke-opacity={r.faded ? 0.45 : 1}
				stroke-dasharray={r.walk ? `${3 * upp} ${4 * upp}` : r.mode === 'ferry' ? `${8 * upp} ${4 * upp}` : undefined}
			/>
		{/each}

		{#each plainDots as g (g.key)}
			<g opacity={g.dim ? 0.4 : undefined} class="dots">
				<path d={g.d} stroke="var(--ink)" stroke-width={2 * g.r * upp + g.ring * upp} />
				<path d={g.d} stroke="var(--paper)" stroke-width={2 * g.r * upp - g.ring * upp} />
			</g>
		{/each}
		<!-- Any station can be tapped, drawn or not, whatever is drawn for it (nearestStation). -->
		{#each single as { s, dot } (s.id)}
			{#if dot}
				{@const m = dot.m}
				<g data-station={s.id} class="stn" class:sel={selected === s.id} opacity={dot.dim ? 0.4 : undefined}>
					{#if dot.branch}
						{@const half = (hqAt.has(s.id) ? 10 : 7.5) * upp}
						<rect x={s.x - half} y={s.y - half} width={2 * half} height={2 * half} class="mark branch" class:hq={hqAt.has(s.id)} stroke-width={2 * upp} />
						{#if agencyAt.has(s.id)}<rect x={s.x - half} y={s.y - half - 5 * upp} width={2 * half} height={5 * upp} class="mark branch upper" stroke-width={2 * upp} />{/if}
					{/if}
					{#if dot.special}
						<circle cx={s.x} cy={s.y} r={dot.r * upp} class="dot" stroke-width={dot.ring * upp} />
						<circle cx={s.x} cy={s.y} r={14 * upp} fill="transparent" />
					{/if}
					<!-- Each mark has its own shape, not just its own colour: a plain ring where goods are picked up,
					     a double ring where they are going, a broken ring where they wait. -->
					{#if m}<circle cx={s.x} cy={s.y} r={9 * upp} class="mark {m}" stroke-width={2.4 * upp} stroke-dasharray={m === 'cargo' || m === 'stranded' ? `${4 * upp} ${2.6 * upp}` : undefined} />{/if}
					{#if m === 'dest'}<circle cx={s.x} cy={s.y} r={13 * upp} class="mark dest" stroke-width={1.6 * upp} />{/if}
					{#if labelled.has(s.id)}
						{@const left = labelled.get(s.id) === 'left'}
						<text x={s.x + (left ? -9 : 9) * upp} y={s.y + 4 * upp} text-anchor={left ? 'end' : undefined} font-size={(m ? 12.5 : 11.5) * upp} stroke-width={3 * upp} class="name" class:strong={m}>{s.name}</text>
					{/if}
				</g>
			{/if}
		{/each}

		{#each trains.filter(inView) as t (t.v.id)}
			{#if t.cargo || !t.bus || near || t.v.routeId === line}
				{@const r = t.cargo ? 7 : t.bus ? 2.4 : far ? 2.6 : 3.6}
				{@const ring = t.cargo ? 2.4 : 1.6}
				<g data-train={t.v.id} class="train" style:transform="translate({t.x}px, {t.y}px)" opacity={line && !t.cargo && t.v.routeId !== line ? 0.3 : undefined}>
					<!-- Dots whose width is in screen pixels, so that a zoom needn't touch each train. -->
					<path d="M0 0h0" class="spot" stroke={modeOf.get(t.v.routeId) === 'ferry' ? 'var(--harbor)' : color.get(t.v.routeId)} stroke-width={2 * r + ring} />
					<path d="M0 0h0" class="spot" stroke={t.timetable ? 'var(--paper)' : 'var(--lamp)'} stroke-width={2 * r - ring} />
					{#if t.cargo}<rect x={-3.2 * upp} y={-3.2 * upp} width={6.4 * upp} height={6.4 * upp} class="crate" stroke-width={1.2 * upp} />{/if}
				</g>
			{/if}
		{/each}
		<!-- Your goods, on the line itself, where the faint part meets the bold. -->
		{#each loads as r (r.key)}
			<g data-train={r.vehicle} data-load={r.key} class:tap={r.vehicle} transform="translate({r.x} {r.y})">
				<circle
					r={8 * upp}
					class="lamp"
					class:timetable={r.lost}
					stroke={r.routeId === 'WALK' ? 'var(--ink-2)' : r.mode === 'ferry' ? 'var(--harbor)' : (color.get(r.routeId) ?? 'var(--ink)')}
					stroke-width={2.6 * upp}
				/>
				<rect x={-3.6 * upp} y={-3.6 * upp} width={7.2 * upp} height={7.2 * upp} class="crate" stroke-width={1.2 * upp} />
				{#if labelled.has(r.key)}
					{@const left = labelled.get(r.key) === 'left'}
					<text x={(left ? -13 : 13) * upp} y={4 * upp} text-anchor={left ? 'end' : undefined} font-size={12 * upp} stroke-width={3 * upp} class="name cargo-name">{r.text}</text>
				{/if}
			</g>
		{/each}
	</svg>
	</div>
	<div class="ctl">
		<button onclick={() => zoomBy(0.6)} aria-label="Zoom in">+</button>
		<button onclick={() => zoomBy(1.6)} aria-label="Zoom out">−</button>
		<button onclick={() => (takeHold(), fit(focus))} aria-label="Fit the whole area" class="word">Fit</button>
		<button onclick={() => (layersOpen = !layersOpen)} aria-expanded={layersOpen} aria-controls="map-layers" aria-label="What the map shows">
			<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3 2 7l8 4 8-4z M2 10.5l8 4 8-4 M2 14l8 4 8-4" /></svg>
		</button>
		{#if layersOpen}
			<div class="layers" id="map-layers" role="group" aria-label="What the map shows">
				{#if !itsLines}<label><input type="checkbox" bind:checked={crOn} />{cityPack(here).commuterName ?? 'Commuter Rail'}</label>{/if}
				{#if hasBoats && !itsLines}<label><input type="checkbox" bind:checked={boatsOn} />Ferries</label>{/if}
				{#if hasBuses && !itsLines}<label><input type="checkbox" bind:checked={busesOn} />Frequent buses</label>{/if}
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
		position: relative;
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
	/* Everything drawn, painted as one picture that a gesture moves about (look). */
	.layer {
		position: absolute;
		will-change: transform;
	}
	/* The survey, toned to the ledger paper (oldmap.ts) and faint, so the lines stay the loudest thing. */
	.old {
		position: absolute;
		width: 140%;
		height: 140%;
		pointer-events: none;
		will-change: transform;
	}
	.old.whole {
		left: 0;
		top: 0;
		width: auto;
		height: auto;
		transform-origin: 0 0;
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
	/* In screen pixels, whatever the zoom. */
	.way .line {
		vector-effect: non-scaling-stroke;
		transition: stroke-opacity 0.35s;
	}
	.stn {
		cursor: pointer;
	}
	.dots {
		fill: none;
		stroke-linecap: round;
		pointer-events: none;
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
	.mark.branch.upper {
		fill: var(--ink);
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
	.moving .train {
		transition: none;
	}
	.spot {
		fill: none;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}
	.tap {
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
