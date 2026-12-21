<script lang="ts">
	// What stands in each finished room, drawn once for a bay of any width: the room's middle 18 units always, more
	// to either side as its span allows. Coordinates are the room's own: x from the middle, the floor at y 32. What
	// is drawn reads the company as it is (Scene): porters on the bench by their level, crates on the dock for the
	// work under way, the telegraph lamp lit while it is busy, a client in the parlour's chair.
	import type { Theme } from '#lib/game/hq/frames.ts';
	import type { RoomId } from '#lib/game/hq/rooms.ts';
	import Person from './Person.svelte';
	import type { Scene } from './scene.ts';

	let { id, span, sc, theme = 'boston' }: { id: RoomId; span: number; sc: Scene; theme?: Theme } = $props();
	const ny = $derived(theme === 'nyc');
	const H = $derived(9 * span);
	const INK = '#263238';
	// The line colours on maps and charts, as the house style draws them.
	const LINES = ['#B0453A', '#3C6E96', '#2E6A4A', '#D49A2A'];
	// A signal box's levers by their colours: red the stop signals, yellow the distant, black the points, blue the lock.
	const LEVERS = [
		{ c: '#B0453A', pulled: false },
		{ c: '#B0453A', pulled: true },
		{ c: '#D49A2A', pulled: false },
		{ c: '#263238', pulled: true },
		{ c: '#3C6E96', pulled: false }
	];

	// The dock's crates, stacked from the floor: as many across as the room allows beside its door.
	const dock = $derived.by(() => {
		const door = span >= 4 ? { c: 12, w: 22 } : span >= 3 ? { c: 9, w: 20 } : { c: 6, w: 16 };
		const left = -H + 1.5;
		const right = door.c - door.w / 2 - 3.5;
		const across = Math.max(1, Math.floor((right - left) / 7.6));
		const rows = [across, Math.max(1, across - 1), Math.max(1, across - 2)];
		const at: { x: number; y: number; held: boolean }[] = [];
		let i = 0;
		rows.forEach((n, r) => {
			const x0 = left + r * 3.8;
			for (let k = 0; k < n && i < sc.crates.length; k++, i++) at.push({ x: x0 + k * 7.6, y: 32 - 7 * (r + 1), held: sc.crates[i] });
		});
		return { door, at };
	});

	// The depot's racks, filled as far as its places are in use.
	const depot = $derived.by(() => {
		const racks = Math.max(1, Math.floor((2 * H - 2) / 17));
		const x0 = -(racks * 17) / 2;
		const slots = racks * 3 * 3;
		const [used, cap] = sc.depot;
		const n = cap > 0 ? Math.min(slots, Math.round((used / cap) * slots) + Math.min(slots, 3)) : 0;
		const parcels: { x: number; y: number; w: number; h: number; c: string }[] = [];
		for (let i = 0; i < n; i++) {
			const rack = i % racks;
			const shelf = Math.floor(i / racks) % 3;
			const slot = Math.floor(i / (racks * 3));
			const k = (i * 7) % 5;
			const w = 3.4 + (k % 3) * 0.6;
			const h = 3 + (k % 2) * 1.2;
			parcels.push({ x: x0 + rack * 17 + 2 + slot * 4.6, y: [13, 21, 29][shelf] - h, w, h, c: k === 3 ? '#F7F3E6' : k === 1 ? '#A8854F' : '#C9A46E' });
		}
		return { racks, x0, parcels };
	});
</script>

{#snippet wheel(cx: number, cy: number, r: number)}
	<!-- A spoked wheel: iron tyre, wooden felloe, six spokes, the hub. -->
	<circle {cx} {cy} r={r - 0.35} fill="none" stroke="#8A5A3C" stroke-width=".7" />
	{#each [0, 60, 120] as a (a)}
		{@const dx = Math.cos((a * Math.PI) / 180) * (r - 0.6)}
		{@const dy = Math.sin((a * Math.PI) / 180) * (r - 0.6)}
		<path d="M{cx - dx} {cy - dy}L{cx + dx} {cy + dy}" stroke="#8A5A3C" stroke-width=".4" />
	{/each}
	<circle {cx} {cy} {r} fill="none" stroke={INK} stroke-width=".45" />
	<circle {cx} {cy} r=".95" fill="#3B4246" stroke={INK} stroke-width=".25" />
{/snippet}

{#snippet wagon(x: number)}
	<!-- An express wagon side-on, facing right: box body on its bed, the driver's seat up front, the shaft. -->
	<path d="M{x + 14} 24.6l2.6 3.2" stroke="#5E3C28" stroke-width=".7" stroke-linecap="round" />
	<g stroke={INK} stroke-width=".35">
		<rect x={x + 0.6} y="15" width="12.4" height="8.6" fill="#2E4A3A" />
		<rect x={x + 2} y="16.4" width="9.6" height="5.8" fill="none" stroke="#D9B66A" stroke-width=".3" />
		<path d="M{x + 3.2} 18.6h7.2M{x + 3.2} 20h5" stroke="#D9B66A" stroke-width=".45" />
		<rect x={x + 0.2} y="14.2" width="13.2" height="0.9" fill="#D9B66A" />
		<rect x={x} y="23.6" width="14.6" height="1.1" fill="#5E3C28" />
		<!-- The driver's box: seat raised over the front, a back rail behind it, the footboard below. -->
		<rect x={x + 9.6} y="12.4" width="4.4" height="1.8" fill="#5E3C28" />
		<path d="M{x + 9.6} 12.4v-2.6h1" fill="none" stroke="#5E3C28" stroke-width=".6" />
		<path d="M{x + 13} 18.4l2.8-0.8v-1.6" fill="none" stroke="#5E3C28" stroke-width=".55" />
	</g>
	{@render wheel(x + 3.5, 28.1, 3.9)}
	{@render wheel(x + 11.9, 29, 3)}
{/snippet}

{#snippet sash(x: number, y: number)}
	{#if ny}
		<!-- New York's back windows: arched heads, a fanlight over two panes. -->
		<g stroke={INK} stroke-width=".35">
			<path d="M{x} {y + 11}V{y + 5.5}a5.5 5.5 0 0 1 11 0V{y + 11}Z" fill="#F3F4EC" />
			<path class="g" d="M{x + 1} {y + 5.5}a4.5 4.5 0 0 1 9 0Z" stroke="none" />
			<rect class="g" x={x + 1} y={y + 6.3} width="4" height="3.9" stroke="none" />
			<rect class="g" x={x + 6} y={y + 6.3} width="4" height="3.9" stroke="none" />
			<path d="M{x + 5.5} {y + 1}V{y + 5.5}" stroke="#F3F4EC" stroke-width=".6" />
			<path d="M{x + 1.6} {y + 8.6} {x + 3.6} {y + 6.8}M{x + 6.6} {y + 8.6} {x + 8.6} {y + 6.8}" stroke="#E6EEEC" stroke-width=".5" />
			<path d="M{x - 0.6} {y + 5.5}a6.1 6.1 0 0 1 12.2 0" fill="none" stroke="#8E8774" stroke-width=".7" />
			<rect x={x - 1} y={y + 11} width="13" height="1" fill="#C9BFAD" />
		</g>
	{:else}
	<g stroke={INK} stroke-width=".35">
		<rect {x} {y} width="11" height="11" fill="#F3F4EC" />
		<rect class="g" x={x + 1} y={y + 1} width="4" height="4" stroke="none" />
		<rect class="g" x={x + 6} y={y + 1} width="4" height="4" stroke="none" />
		<rect class="g" x={x + 1} y={y + 6} width="4" height="4" stroke="none" />
		<rect class="g" x={x + 6} y={y + 6} width="4" height="4" stroke="none" />
		<path d="M{x + 1.6} {y + 3.6} {x + 3.6} {y + 1.6}M{x + 6.6} {y + 3.6} {x + 8.6} {y + 1.6}" stroke="#E6EEEC" stroke-width=".5" />
		<rect x={x - 1} y={y + 11} width="13" height="1" fill="#F3F4EC" />
	</g>
	{/if}
{/snippet}

{#snippet crate(x: number, y: number, w: number, h: number, held = false)}
	<g stroke={INK} stroke-width=".3">
		<rect {x} {y} width={w} height={h} fill="#D2AE74" />
		<path d="M{x + 0.8} {y + h - 0.8} {x + w - 0.8} {y + 0.8}" stroke="#9C7A46" stroke-width=".6" />
		<rect x={x + 0.6} y={y + 0.6} width={w - 1.2} height={h - 1.2} fill="none" stroke="#9C7A46" stroke-width=".4" />
		{#if held}<rect {x} y={y + h / 2 - 0.9} width={w} height="1.8" fill="#8E2F2A" stroke="none" />{/if}
	</g>
{/snippet}

{#snippet pendant(x: number)}
	<!-- A ceiling lamp; at dusk its glow. -->
	<g>
		<circle class="glow" cx={x} cy="7.5" r="7" fill="#E8C97A" opacity=".28" />
		<path d="M{x} 0V5" stroke={INK} stroke-width=".3" />
		<path d="M{x - 2.4} 7.6 {x - 1.4} 5h2.8l1 2.6Z" fill="#2E4A3A" stroke={INK} stroke-width=".3" />
		<rect class="lg" x={x - 1} y="7.6" width="2" height=".8" />
	</g>
{/snippet}

{#snippet frame(x: number, y: number, w: number, h: number)}
	<g stroke={INK} stroke-width=".3">
		<rect {x} {y} width={w} height={h} fill="#D9B66A" />
		<rect x={x + 0.8} y={y + 0.8} width={w - 1.6} height={h - 1.6} fill="#F7F3E6" />
	</g>
{/snippet}

{#if id === 'counter'}
	{#if span >= 2}{@render sash(-H + 4, 5)}{/if}
	<!-- The office clock. -->
	<g stroke={INK} stroke-width=".3">
		<circle cx={H - 5.5} cy="7" r="2.6" fill="#8A5A3C" />
		<circle cx={H - 5.5} cy="7" r="1.9" fill="#F7F3E6" />
		<path d="M{H - 5.5} 7V5.6M{H - 5.5} 7l1 .5" stroke-width=".3" />
	</g>
	{@render pendant(span >= 2 ? 3 : 0)}
	<Person x={span >= 2 ? 6 : 3} pose={sc.queue ? 'point' : 'stand'} />
	<g stroke={INK} stroke-width=".35">
		<rect x={-H + 0.5} y="23" width={2 * H - 1} height="1.6" fill="#A8774F" />
		<rect x={-H + 1.5} y="24.6" width={2 * H - 3} height="7.4" fill="#8A5A3C" />
		{#each Array.from({ length: Math.max(1, Math.floor((2 * H - 3) / 9)) }, (_, i) => i) as i (i)}
			<rect x={-H + 2.5 + i * 9} y="25.8" width="7.6" height="4.8" fill="#5E3C28" stroke="none" />
		{/each}
		<!-- The ledger, the inkwell and the bell. -->
		<path d="M{-H + 3} 23 {-H + 3.6} 21.2 {-H + 6.6} 21.7 {-H + 9.6} 21.2 {-H + 10.2} 23Z" fill="#F7F3E6" />
		<rect x={-H + 11.4} y="21.6" width="1.5" height="1.4" fill={INK} />
		<path d="M{H - 7} 23v-.9l.4-1 1.2-.6 1.2.6.4 1V23Z" fill="#D9B66A" />
	</g>
	{#each Array.from({ length: sc.queue }, (_, i) => i) as i (i)}
		<Person x={-H + 6 + i * 6.5} flip pose={i === 0 ? 'carry' : 'stand'} />
	{/each}
{:else if id === 'dock'}
	{@const d = dock.door}
	<g stroke={INK} stroke-width=".35">
		<rect x={d.c - d.w / 2 - 2} y="3" width={d.w + 4} height="29" fill="#5E3C28" />
		<rect class="op" x={d.c - d.w / 2} y="5" width={d.w} height="27" stroke="none" />
		<rect class="opd" x={d.c - d.w / 2} y="25" width={d.w} height="7" stroke="none" />
		<path d="M{d.c - d.w / 2 - 5} 5 {d.c - d.w / 2} 6.5V32H{d.c - d.w / 2 - 5}Z" fill="#8A5A3C" />
		<path d="M{d.c + d.w / 2} 6.5 {d.c + d.w / 2 + 5} 5V32H{d.c + d.w / 2}Z" fill="#78533B" />
	</g>
	{#if span >= 3}
		<!-- The hoist beam over the door, its hook. -->
		<g stroke={INK} stroke-width=".3">
			<rect x={d.c - 9} y="1" width="18" height="1.4" fill="#3B4246" />
			<path d="M{d.c - 5} 2.4V10" stroke="#3B4246" />
			<path d="M{d.c - 5.8} 10h1.6v1.2l-.8 1-1-.6" fill="none" stroke="#3B4246" stroke-width=".5" />
		</g>
	{/if}
	{#each dock.at as c, i (i)}{@render crate(c.x, c.y, 7.2, 7, c.held)}{/each}
	{#if sc.loading}<Person x={d.c} pose="carry" />{/if}
	{#if span >= 3}
		<!-- A hand truck, waiting. -->
		<g stroke={INK} stroke-width=".3">
			{@render crate(H - 10, 22.6, 6.4, 8.4)}
			<path d="M{H - 8} 31.6 {H - 3} 12.5M{H - 4.6} 13.5h3" stroke="#3B4246" stroke-width=".8" fill="none" />
			<rect x={H - 11} y="31" width="6" height=".9" fill="#3B4246" />
			<circle cx={H - 6.5} cy="30.2" r="1.8" fill="#3B4246" />
		</g>
	{/if}
{:else if id === 'hoist'}
	<!-- The shaft: guide rails, a wheel at the head, the cage with what it lifts. -->
	<g stroke={INK} stroke-width=".3">
		<rect x="-6.6" y="0" width="1.2" height="32" fill="#3B4246" />
		<rect x="5.4" y="0" width="1.2" height="32" fill="#3B4246" />
		<circle cx="0" cy="2.6" r="2.4" fill="#3B4246" />
		<circle cx="0" cy="2.6" r=".8" fill="#D9B66A" />
		<path d="M-1.2 3.6V15M1.2 3.6V15" stroke="#8C7A5A" stroke-width=".4" />
		<rect x="-5.4" y="15" width="10.8" height="1" fill="#3B4246" />
		<path d="M-5 16 -5 24M5 16 5 24" stroke="#3B4246" stroke-width=".4" />
		<rect x="-5.4" y="24" width="10.8" height="1.4" fill="#8A5A3C" />
		{#if sc.loading}
			{@render crate(-3.6, 17.4, 7.2, 6.6)}
		{:else}
			<path d="M-3.5 24v-3.4l1.2-2.2h3.6l1.2 2.2V24Z" fill="#CDBF9C" />
		{/if}
		<!-- The gate at the foot. -->
		<path d="M-5.4 26.5 5.4 32M-5.4 32 5.4 26.5M-5.4 29.25H5.4" stroke="#3B4246" stroke-width=".3" fill="none" />
		{#each Array.from({ length: Math.min(4, sc.levels.hoist) }, (_, i) => i) as i (i)}
			<rect x={7.4} y={30 - i * 2} width="1.4" height="1.4" fill="#D9B66A" />
		{/each}
	</g>
	{#if span >= 2}<Person x={-12} pose="point" />{/if}
{:else if id === 'cold'}
	<!-- The cold room: a heavy insulated door, ice on the floor, the perishables in. -->
	<g stroke={INK} stroke-width=".35">
		<rect x="-8" y="6" width="11" height="26" fill="#C9D1CF" />
		<rect x="-7" y="7" width="9" height="25" fill="#E6EEEC" />
		<rect x="-8.6" y="11" width="2" height="1.4" fill="#3B4246" />
		<rect x="-8.6" y="25" width="2" height="1.4" fill="#3B4246" />
		<rect x="0" y="17.5" width="3.6" height="1.2" fill="#3B4246" />
		{#each Array.from({ length: Math.min(4, Math.max(1, sc.levels.cold)) }, (_, i) => i) as i (i)}
			<rect x={4.5 + (i % 2) * 4} y={28 - Math.floor(i / 2) * 3.6} width="3.8" height="3.6" fill="#DDEBEE" />
		{/each}
	</g>
	{#if span >= 2}
		<!-- Fish in a box of ice; flowers in a bucket. -->
		<g stroke={INK} stroke-width=".3">
			<rect x={-H + 2} y="26" width="9" height="6" fill="#D2AE74" />
			<path d="M{-H + 3} 26c1.2-1.4 3-1.4 4 0l1.2-.8v1.6L{-H + 7} 26" fill="#8C9AA2" />
			<path d="M{H - 7} 32l-.6-5h5.2l-.6 5Z" fill="#3B4246" />
			<path d="M{H - 6} 27l-1-4M{H - 4.5} 27v-4.6M{H - 3} 27l1-3.8" stroke="#2E4A3A" stroke-width=".5" />
			<circle cx={H - 7} cy="22.6" r="1" fill="#B0453A" />
			<circle cx={H - 4.5} cy="22" r="1" fill="#D49A2A" />
			<circle cx={H - 2} cy="22.8" r="1" fill="#B0453A" />
		</g>
	{/if}
{:else if id === 'depot'}
	<!-- Racks of parcels, as full as the depot's places in use. -->
	{#each Array.from({ length: depot.racks }, (_, r) => r) as r (r)}
		{@const x = depot.x0 + r * 17}
		<g stroke={INK} stroke-width=".3" fill="#8A5A3C">
			<rect x={x + 0.5} y="4" width="1.2" height="28" />
			<rect x={x + 15.3} y="4" width="1.2" height="28" />
			{#each [13, 21, 29] as y (y)}<rect x={x + 0.5} {y} width="16" height="1.1" />{/each}
		</g>
	{/each}
	<g stroke={INK} stroke-width=".25">
		{#each depot.parcels as p, i (i)}
			<rect x={p.x} y={p.y} width={p.w} height={p.h} fill={p.c} />
			<path d="M{p.x + p.w / 2} {p.y}v{p.h}" stroke="#6E5236" stroke-width=".25" />
		{/each}
	</g>
	<path d="M-400 2.5H400" stroke="#5E3C28" stroke-width="1.4" />
{:else if id === 'wagons'}
	<!-- The yard: a wagon per level, as many as stand in it. -->
	{@const porter = sc.levels.wagons > 0 && sc.wire}
	{@const n = Math.max(1, Math.min(sc.levels.wagons, Math.floor((2 * H - (porter ? 9 : 0)) / 17)))}
	{#each Array.from({ length: n }, (_, i) => i) as i (i)}
		{@render wagon(-(n * 17) / 2 - (porter ? 4.5 : 0) + i * 17 + 0.5)}
	{/each}
	{#if porter}<Person x={H - 4} pose="carry" />{/if}
{:else if id === 'porters'}
	{@const bench = Math.min(2 * H - 4, 30)}
	{@const seats = Math.max(1, Math.floor(bench / 6.6))}
	{@const sitting = Math.min(seats, sc.levels.porters)}
	{#if span >= 2}{@render sash(H - 13, 4)}{/if}
	<!-- Caps on the rail for the porters out; the rest on the bench. -->
	<g stroke={INK} stroke-width=".3">
		<rect x={-bench / 2 - 1} y="7" width={bench / (span >= 2 ? 1.6 : 1) + 2} height="1" fill="#5E3C28" />
		{#each Array.from({ length: Math.max(0, Math.min(sc.levels.porters - sitting, 4)) }, (_, i) => i) as i (i)}
			<path d="M{-bench / 2 + 2 + i * 5} 8.4h4l-.4 2h-3.2Z" fill="#3C5670" />
		{/each}
		<rect x={-bench / 2} y="25" width={bench} height="1.4" fill="#8A5A3C" />
		<rect x={-bench / 2 + 1} y="26.4" width="1.2" height="5.6" fill="#5E3C28" />
		<rect x={bench / 2 - 2.2} y="26.4" width="1.2" height="5.6" fill="#5E3C28" />
	</g>
	{#each Array.from({ length: sitting }, (_, i) => i) as i (i)}
		<Person x={-bench / 2 + 3.2 + i * 6.6} foot={30} pose="sit" cap flip={i % 2 === 1} />
	{/each}
	{#if sc.loading && span >= 2}
		<!-- A trolley out, a porter at it. -->
		<g stroke={INK} stroke-width=".3">
			<rect x={H - 15} y="27.6" width="10" height="1.2" fill="#8A5A3C" />
			<circle cx={H - 13} cy="30.4" r="1.6" fill="#3B4246" />
			<circle cx={H - 7} cy="30.4" r="1.6" fill="#3B4246" />
		</g>
	{/if}
{:else if id === 'counting'}
	<!-- The counting house: the charters framed on the wall, a high desk, the safe. -->
	{@const held = Math.min(sc.tier + 1, span >= 2 ? 9 : 4)}
	{@const per = span >= 2 ? 5 : 4}
	<g>
		{#each Array.from({ length: held }, (_, i) => i) as i (i)}
			{@const row = Math.floor(i / per)}
			{@const col = i % per}
			{@render frame(-((per * 5.4) / 2) + col * 5.4 + 0.3, 3 + row * 6.2, 4.6, 5.2)}
		{/each}
	</g>
	<g stroke={INK} stroke-width=".35">
		<path d="M-8 20.5h12l1.6-1.8V22H-8Z" fill="#A8774F" />
		<rect x="-7" y="22" width="1.2" height="10" fill="#5E3C28" />
		<rect x="2.4" y="22" width="1.2" height="10" fill="#5E3C28" />
		<path d="M-4.6 20.4l.4-1.2h4l.4 1.2Z" fill="#F7F3E6" />
		<rect x="5.6" y="26" width="3.2" height=".9" fill="#5E3C28" />
		<rect x="6.6" y="26.9" width="1.2" height="5.1" fill="#5E3C28" />
	</g>
	<Person x={7.2} foot={31} pose="sit" flip />
	{#if span >= 2}
		<g stroke={INK} stroke-width=".35">
			<rect x={H - 9} y="21" width="8" height="11" fill="#3B4246" />
			<rect x={H - 8} y="22" width="6" height="9" fill="#2A3034" />
			<circle cx={H - 5} cy="26.5" r="1.4" fill="#D9B66A" />
		</g>
	{/if}
{:else if id === 'telegraph'}
	<!-- Wires in at the wall, the sounders on the desk, the green lamp lit while work is under way. -->
	{#if span >= 2}{@render sash(H - 13, 4)}{/if}
	<g stroke={INK} stroke-width=".3">
		<path d="M-7 21-8.6 18V3H400M-6 21-7.4 18.4V4.2H400" stroke="#3B4246" fill="none" />
		<rect x="-8.5" y="21" width="17" height="1.4" fill="#8A5A3C" />
		<rect x="-7.8" y="22.4" width="1.2" height="9.6" fill="#5E3C28" />
		<rect x="6.6" y="22.4" width="1.2" height="9.6" fill="#5E3C28" />
		<rect class="g" x="-5.2" y="27" width="3" height="5" />
		<rect class="g" x="-1.6" y="27" width="3" height="5" />
		{#each Array.from({ length: Math.max(1, Math.min(3, sc.levels.telegraph)) }, (_, i) => i) as i (i)}
			<g transform="translate({-7 + i * 4.4} 0)">
				<rect x="0" y="19" width="3.6" height="2" fill="#8A5A3C" />
				<rect x=".5" y="17" width="1.1" height="2" fill="#D9B66A" />
				<rect x="2" y="17" width="1.1" height="2" fill="#D9B66A" />
				<rect x=".2" y="16.4" width="3.2" height=".7" fill="#3B4246" />
			</g>
		{/each}
		<path d="M5.4 21v-3.6" stroke="#D9B66A" stroke-width=".7" />
		{#if sc.wire}<circle cx="5.4" cy="18" r="5" fill="#E8C97A" opacity=".45" stroke="none" />{/if}
		<path d="M3 18l.7-2h3.4l.7 2Z" fill="#2E4A3A" />
		<rect x="4" y="18" width="2.8" height=".6" fill={sc.wire ? '#F2D88E' : '#5E6B5F'} stroke="none" />
	</g>
	<Person x={span >= 2 ? -12 : 2} foot={31} pose="sit" flip={span < 2} />
{:else if id === 'line'}
	<!-- The leased line as a signal box: the line's own track diagram lit on the wall, one straight run in its colour
	     with its stations, a block lit where the company's cargo is; below it the frame of levers. -->
	<g stroke={INK} stroke-width=".3">
		<rect x="-8.6" y="8.6" width="17.2" height="7.6" fill="#33403F" />
		<path d="M-7.4 12.4H7.4" stroke={sc.line ?? '#B0453A'} stroke-width="1.3" stroke-linecap="round" />
		{#each [-6, -2, 2, 6] as x (x)}<path d="M{x} 10.8v3.2" stroke="#F7F3E6" stroke-width=".35" /><circle cx={x} cy="12.4" r=".75" fill="#F7F3E6" stroke="none" />{/each}
		{#if sc.wire}<rect x="-1.4" y="14.4" width="2.8" height="1" fill="#F2C14E" stroke="none" />{/if}
		<rect x="-9.4" y="7.8" width="18.8" height="1" fill="#5E3C28" />
		<rect x="-9.4" y="16" width="18.8" height="1" fill="#5E3C28" />
	</g>
	<!-- The levers, two pulled. -->
	{#each LEVERS as { c, pulled }, i (i)}
		{@const x = -6 + i * 3}
		<path d="M{x} 27.6L{x + (pulled ? 2.2 : -0.5)} 20.8" stroke="#3B4246" stroke-width=".8" stroke-linecap="round" />
		<rect x={x + (pulled ? 2.2 : -0.5) - 0.6} y="20" width="1.2" height="2.2" fill={c} stroke={INK} stroke-width=".25" />
	{/each}
	<g stroke={INK} stroke-width=".35">
		<rect x="-8" y="27.4" width="16" height="1.6" fill="#8A5A3C" />
		<rect x="-7.6" y="29" width="15.2" height="3" fill="#5E3C28" />
	</g>
	{#if span >= 2}<Person x={-H + 5} />{/if}
{:else if id === 'maproom'}
	<!-- The map room: the city on the wall with a pin at each branch, the big table. -->
	{@const w = Math.min(2 * H - 6, 40)}
	<g stroke={INK} stroke-width=".3">
		<rect x={-w / 2} y="2.5" width={w} height="17" fill="#F7F3E6" />
		{#if ny}
			<!-- New York: the island between its two rivers, the harbor at its foot. -->
			<path d="M{-w / 2} 19.5V15C{-w / 4} 13 {-w / 6} 17 {-w / 12} 19.5Z" fill="#9FB7BA" stroke="none" />
			<path d="M{-w / 6} 2.5C{-w / 8} 8 {-w / 14} 13 {-w / 20} 19.5M{w / 14} 2.5C{w / 12} 9 {w / 9} 14 {w / 7} 19.5" stroke="#9FB7BA" stroke-width="1.8" fill="none" />
		{:else}
			<path d="M{-w / 2 + 2} 16C{-w / 4} 12 {-w / 8} 15 0 10S{w / 4} 6 {w / 2 - 2} 5" stroke="#9FB7BA" stroke-width="2.2" fill="none" />
		{/if}
		{#each [-1, 0, 1, 2] as k (k)}
			<path d="M{-w / 2 + 1} {6 + k * 3.4 + 2}L{w / 2 - 1} {5 + k * 3}" stroke={LINES[k + 1]} stroke-width=".5" fill="none" />
		{/each}
		{#each Array.from({ length: Math.min(sc.branches, 8) }, (_, i) => i) as i (i)}
			<circle cx={-w / 2 + 4 + ((i * 7.3) % (w - 8))} cy={6 + ((i * 4.7) % 11)} r=".9" fill="#B0453A" />
		{/each}
		<rect x={-w / 2 - 1} y="1.6" width={w + 2} height="1" fill="#5E3C28" />
		<rect x={-w / 2 - 1} y="19.5" width={w + 2} height="1" fill="#5E3C28" />
	</g>
	<g stroke={INK} stroke-width=".35">
		<rect x="-8" y="24" width="16" height="1.6" fill="#8A5A3C" />
		<path d="M-6.5 24l.8-1.2h11.4l.8 1.2Z" fill="#E6DCC3" />
		<rect x="-7" y="25.6" width="1.3" height="6.4" fill="#5E3C28" />
		<rect x="5.7" y="25.6" width="1.3" height="6.4" fill="#5E3C28" />
	</g>
	{#if span >= 2}<Person x={-12} pose="point" />{/if}
{:else if id === 'trophy'}
	<!-- The trophy case: a medal for each line, a cup for each record. -->
	{@const w = span >= 3 ? 30 : 15}
	<g stroke={INK} stroke-width=".35">
		<rect x={-w / 2} y="5" width={w} height="27" fill="#5E3C28" />
		<rect class="g" x={-w / 2 + 1} y="6" width={w - 2} height="20" opacity=".55" />
		<rect x={-w / 2 + 1} y="15.5" width={w - 2} height=".9" fill="#8A5A3C" />
		<rect x={-w / 2 + 1} y="26.5" width={w - 2} height="4.5" fill="#472D20" />
		<rect x={-w / 2 - 0.8} y="4" width={w + 1.6} height="1.2" fill="#3A2A22" />
	</g>
	<g stroke={INK} stroke-width=".25">
		{#each Array.from({ length: Math.min(sc.medals, Math.floor((w - 2) / 3.4)) }, (_, i) => i) as i (i)}
			{@const x = -w / 2 + 2.8 + i * 3.4}
			<path d="M{x - 0.7} 7l.7 3 .7-3Z" fill={LINES[i % 4]} />
			<circle cx={x} cy="11.6" r="1.4" fill="#D9B66A" />
		{/each}
		{#each Array.from({ length: Math.min(sc.records, Math.floor((w - 2) / 4)) }, (_, i) => i) as i (i)}
			{@const x = -w / 2 + 3 + i * 4}
			<path d="M{x - 1.4} 18.4h2.8l-.4 2.2-.8.6v1.4h1v.8h-2.4v-.8h1v-1.4l-.8-.6Z" fill="#D9B66A" />
		{/each}
	</g>
{:else if id === 'dispatcher'}
	<!-- The dispatcher's chart of the lines, a tag pinned for each rule in force, the desk and the telephone. -->
	{@const w = span >= 2 ? 26 : 15}
	<g stroke={INK} stroke-width=".3">
		<rect x={-w / 2} y="3" width={w} height="11.5" fill="#F7F3E6" />
		<path d="M{-w / 2 + 1.5} 12 {-w / 6} 8.5 {w / 6} 8.5 {w / 2 - 1.5} 4.6" stroke="#B0453A" stroke-width=".7" fill="none" />
		<path d="M{-w / 2 + 2} 4.6 {-w / 6} 6.4 {w / 8} 12 {w / 2 - 1.5} 13" stroke="#3C6E96" stroke-width=".7" fill="none" />
		{#each sc.rules as on, i (i)}
			{#if on}<rect x={-w / 2 + 1.4 + i * 3.4} y="14" width="2.6" height="3.2" fill="#E8DDB5" />{/if}
		{/each}
		<rect x={-w / 2 - 0.6} y="2.2" width={w + 1.2} height="1" fill="#5E3C28" />
	</g>
	<g stroke={INK} stroke-width=".35">
		<rect x="-8.5" y="23" width="13" height="1.4" fill="#8A5A3C" />
		<rect x="-8" y="24.4" width="5" height="7.6" fill="#8A5A3C" />
		<rect x="3" y="24.4" width="1.2" height="7.6" fill="#5E3C28" />
		<ellipse cx="0" cy="22.6" rx="1.8" ry=".5" fill="#3B4246" />
		<rect x="-.4" y="18.6" width=".8" height="4" fill="#3B4246" />
		<path d="M-1.2 17.4h2.4l-.6 1.4h-1.2Z" fill="#3B4246" />
	</g>
	<Person x={span >= 2 ? 10 : 6.5} pose="point" flip />
{:else if id === 'mail'}
	<!-- Pigeonholes, and a sack for each mail route signed. -->
	{@const cols = span >= 2 ? 6 : 3}
	<g stroke={INK} stroke-width=".3">
		<rect x={-cols * 2.2 - 0.6} y="3" width={cols * 4.4 + 1.2} height="13" fill="#8A5A3C" />
		{#each Array.from({ length: cols * 3 }, (_, i) => i) as i (i)}
			{@const x = -cols * 2.2 + (i % cols) * 4.4}
			{@const y = 3.8 + Math.floor(i / cols) * 4}
			<rect {x} {y} width="3.8" height="3.4" fill="#5E3C28" stroke="none" />
			{#if (i * 7) % 5 < 3}<rect x={x + 0.4} y={y + 1.4} width="3" height="2" fill={(i * 7) % 5 === 2 ? '#C9A46E' : '#F7F3E6'} stroke="none" />{/if}
		{/each}
		<rect x={-cols * 2.2 - 1.2} y="16" width={cols * 4.4 + 2.4} height="1.4" fill="#8A5A3C" />
	</g>
	<g stroke={INK} stroke-width=".35">
		{#each Array.from({ length: Math.min(sc.mail, span >= 2 ? 3 : 2) }, (_, i) => i) as i (i)}
			{@const x = -7 + i * 7}
			<path d="M{x} 32l-.4-5 1.6-3.4 1.8-.8h1.6l1.8.8 1.6 3.4-.4 5Z" fill="#CDBF9C" />
			<rect x={x + 0.2} y="28" width="5.8" height="1" fill="#8E4A3A" stroke="none" />
		{/each}
	</g>
	{#if sc.mail === 0}<path d="M-1 31.4h3.4" stroke="#F7F3E6" stroke-width=".8" />{/if}
{:else if id === 'parlour'}
	<!-- The parlour: a picture, the palm, the tea table, and a client in the chair when one has work waiting. -->
	{#if span >= 2}{@render frame(-H + 3, 5, 9, 7)}{/if}
	<g stroke={INK} stroke-width=".35">
		<rect x="-8" y="31" width="16" height="1" fill="#8E4A3A" />
		<path d="M-7 27.5V20.6l1-1h5l1 1v6.9Z" fill="#2E4A3A" />
		<rect x="-8.6" y="23.6" width="2.6" height="5" fill="#2E4A3A" />
		<rect x="-1.4" y="23.6" width="2.6" height="5" fill="#2E4A3A" />
		<rect x="-8.2" y="28.4" width="9" height="1.4" fill="#243C2F" />
		<rect x="2.8" y="25" width="6" height="1" fill="#8A5A3C" />
		<rect x="5.4" y="26" width=".9" height="5.4" fill="#5E3C28" />
		<ellipse cx="4.6" cy="24" rx="1.1" ry="1" fill="#D9B66A" />
		<rect x="6.6" y="23.6" width="1.2" height="1.2" fill="#F7F3E6" />
	</g>
	{#if sc.waiting}<Person x={-3.6} foot={30} pose="sit" />{/if}
	{#if span >= 2}
		<g stroke={INK} stroke-width=".3">
			<path d="M{H - 7} 32v-6h4v6Z" fill="#8E4A3A" />
			<path d="M{H - 5} 26l-5-4 2 .4ZM{H - 5} 26l4.6-4.6-1.6.6ZM{H - 5} 26l-.6-7 1.4.8Z" fill="#4E7A52" />
		</g>
	{/if}
{/if}
