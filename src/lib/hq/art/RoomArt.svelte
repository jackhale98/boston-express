<script lang="ts">
	// What stands in each finished room, drawn once for a bay of any width: the room's middle 18 units always, more
	// to either side as its span allows. Coordinates are the room's own: x from the middle, the floor at y 32. What
	// is drawn reads the company as it is (Scene): crates on the dock for the work under way, the telegraph lamp lit
	// while it is busy, a client in the parlour's chair. Each level of a room's improvement adds something of its own
	// (RoomArt.test.ts checks every one), and its showpiece takes the place of something, never the room's news.
	// On a phone the name plate covers the top left and a flag the bottom left, so what changes favours the right.
	import type { Theme } from '#lib/game/hq/frames.ts';
	import type { RoomId } from '#lib/game/hq/rooms.ts';
	import { bucket, can, clock, crate, firemark, flowers, frame, handcart, horse, hung, ice, jacks, lamp, locker, pendant, sash, sounder, trolley, trunk, van, wagon } from './Bits.svelte';
	import Person from './Person.svelte';
	import { billiards, birdcage, clocks, conveyor, crane, globe, icePlant, marble, paradePair, piano, railroad, statue, tubes, vault, wireless } from './Showpieces.svelte';
	import type { Scene } from './scene.ts';

	let { id, span, sc, theme = 'boston' }: { id: RoomId; span: number; sc: Scene; theme?: Theme } = $props();
	const ny = $derived(theme === 'nyc');
	const H = $derived(9 * span);
	const wide = $derived(span >= 2);
	const piece = $derived(sc.pieces.includes(id));
	const lv = $derived(sc.levels);
	const upTo = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => i);
	const INK = '#263238';
	// The line colours on maps and charts, as the house style draws them.
	const LINES = ['#B0453A', '#3C6E96', '#2E6A4A', '#D49A2A'];
	// A signal box's levers by their colours: red the stop signals, yellow the distant, black the points, blue the lock.
	const LEVERS = ['#B0453A', '#D49A2A', '#3C6E96', '#B0453A', '#F7F3E6', '#D49A2A'];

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

	// The depot: a narrow rack for each of its places, stocked where a shipment has the place. The conveyor runs
	// under racks two shelves high.
	const depot = $derived.by(() => {
		const n = lv.depot + 2;
		const w = Math.min(7, (2 * H - 2) / 7);
		const x0 = -(n * w) / 2;
		const [used, cap] = sc.depot;
		const full = cap > 0 ? Math.min(n, Math.ceil((used / cap) * n)) : 0;
		const shelves = piece ? [10, 17] : [15, 22.2, 29.4];
		const parcels: { x: number; y: number; w: number; h: number; c: string }[] = [];
		for (let i = 0; i < full; i++)
			shelves.forEach((y, k) => {
				const a = 3.4 + ((i + k) % 2) * 1.1;
				const pw = (w - 2.6) / 2;
				parcels.push({ x: x0 + i * w + 1.2, y: y - a, w: pw, h: a, c: (i + k) % 3 ? '#C9A46E' : '#F7F3E6' });
				parcels.push({ x: x0 + i * w + 1.4 + pw, y: y - 3, w: pw, h: 3, c: k % 2 ? '#A8854F' : '#C9A46E' });
			});
		return { n, w, x0, shelves, top: piece ? 3 : 8, foot: piece ? 18 : 32, parcels };
	});
</script>

{#if id === 'counter'}
	{#if wide}{@render sash(-H + (piece ? 2.6 : 4), 5, ny)}{/if}
	{@render clock(piece ? 7.6 : H - 5.5, 7, 2.6, 10, 10)}
	{#if piece}
		{@render marble(H, sc.queue > 0)}
	{:else}
		{@render pendant(wide ? 3 : 0)}
		<Person x={wide ? 6 : 3} pose={sc.queue ? 'point' : 'stand'} />
		<g stroke={INK} stroke-width=".35">
			<rect x={-H + 0.5} y="23" width={2 * H - 1} height="1.6" fill="#A8774F" />
			<rect x={-H + 1.5} y="24.6" width={2 * H - 3} height="7.4" fill="#8A5A3C" />
			{#each upTo(Math.max(1, Math.floor((2 * H - 3) / 9))) as i (i)}
				<rect x={-H + 2.5 + i * 9} y="25.8" width="7.6" height="4.8" fill="#5E3C28" stroke="none" />
			{/each}
			<!-- The ledger, the inkwell and the bell. -->
			<path d="M{-H + 3} 23 {-H + 3.6} 21.2 {-H + 6.6} 21.7 {-H + 9.6} 21.2 {-H + 10.2} 23Z" fill="#F7F3E6" />
			<rect x={-H + 11.4} y="21.6" width="1.5" height="1.4" fill={INK} />
			<path d="M{H - 7} 23v-.9l.4-1 1.2-.6 1.2.6.4 1V23Z" fill="#D9B66A" />
		</g>
	{/if}
	{#each upTo(sc.queue) as i (i)}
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
	{#if span >= 3 && !piece}
		<!-- The hoist beam over the door, its hook. -->
		<g stroke={INK} stroke-width=".3">
			<rect x={d.c - 9} y="1" width="18" height="1.4" fill="#3B4246" />
			<path d="M{d.c - 5} 2.4V10" stroke="#3B4246" />
			<path d="M{d.c - 5.8} 10h1.6v1.2l-.8 1-1-.6" fill="none" stroke="#3B4246" stroke-width=".5" />
		</g>
	{/if}
	{#each dock.at as c, i (i)}{@render crate(c.x, c.y, 7.2, 7, c.held)}{/each}
	{#if sc.loading}<Person x={piece ? d.c + 6 : d.c} pose="carry" />{/if}
	{#if span >= 3}
		<!-- A hand truck, waiting. -->
		<g stroke={INK} stroke-width=".3">
			{@render crate(H - 10, 22.6, 6.4, 8.4)}
			<path d="M{H - 8} 31.6 {H - 3} 12.5M{H - 4.6} 13.5h3" stroke="#3B4246" stroke-width=".8" fill="none" />
			<rect x={H - 11} y="31" width="6" height=".9" fill="#3B4246" />
			<circle cx={H - 6.5} cy="30.2" r="1.8" fill="#3B4246" />
		</g>
	{/if}
	{#if piece}{@render crane(H, d.c - (wide && span < 3 ? 1.6 : 3))}{/if}
{:else if id === 'hoist'}
	<!-- 0: a rope and a hook between two posts. 1: a platform on iron rails under a wheel. 2: a cage with a lattice
	     gate, its floor told by a dial. 3: a winding engine at the foot, the cage enclosed and lit. -->
	{#if piece}
		{@render birdcage(sc.loading)}
	{:else if lv.hoist === 0}
		<g stroke={INK} stroke-width=".3">
			<rect x="-7" y="0" width="1.8" height="32" fill="#8A5A3C" />
			<rect x="5.2" y="0" width="1.8" height="32" fill="#8A5A3C" />
			<rect x="-8" y="3.4" width="16" height="1.8" fill="#5E3C28" />
			<circle cx="0" cy="6.8" r="1.9" fill="#3B4246" />
			<circle cx="0" cy="6.8" r=".6" fill="#D9B66A" />
			<path d="M1.8 7C2.4 14 3.4 20 5.4 23.4" stroke="#8C7A5A" stroke-width=".5" fill="none" />
			<path d="M4.4 23.6h1.4" stroke="#8C7A5A" stroke-width="1.6" />
			<path d="M-1.8 7V16" stroke="#8C7A5A" stroke-width=".5" />
			<path d="M-1.8 16 -4.2 19.4M-1.8 16 .6 19.4" stroke="#8C7A5A" stroke-width=".45" />
		</g>
		{#if sc.loading}
			{@render crate(-5, 19.4, 6.4, 6)}
		{:else}
			<path d="M-4.6 25.4 -4.9 21.6 -3.4 19.2H-.2L1.3 21.6 1 25.4Z" fill="#CDBF9C" stroke={INK} stroke-width=".3" />
		{/if}
	{:else}
		{@const wall = lv.hoist >= 3}
		<g stroke={INK} stroke-width=".3">
			<rect x="-6.8" y="0" width="1.4" height="32" fill="#3B4246" />
			<rect x="5.4" y="0" width="1.4" height="32" fill="#3B4246" />
			<path d="M-1.2 3.6V15M1.2 3.6V15" stroke="#8C7A5A" stroke-width=".4" />
			{#if lv.hoist === 1}
				<circle cx="0" cy="2.6" r="2.4" fill="#3B4246" />
				<circle cx="0" cy="2.6" r=".8" fill="#D9B66A" />
				<rect x="-5.4" y="15" width="10.8" height="1" fill="#3B4246" />
				<path d="M-5 16 -5 24M5 16 5 24" stroke="#3B4246" stroke-width=".4" />
			{:else}
				<!-- The dial over the shaft. -->
				<path d="M-4.4 9.6a4.4 4.4 0 0 1 8.8 0Z" fill="#D9B66A" />
				<path d="M-3.2 9.6a3.2 3.2 0 0 1 6.4 0Z" fill="#F7F3E6" />
				<path d="M0 9.5 {wall ? '1.9 7.4' : '-1.9 7.4'}" stroke="#B0453A" stroke-width=".7" stroke-linecap="round" />
				<rect x="-8.4" y="9.6" width="16.8" height="1.6" fill={wall ? '#8E2F2A' : '#8A5A3C'} />
				<!-- The cage. -->
				<rect x="-5.4" y="13" width="10.8" height="11" fill={wall ? '#2E4A3A' : '#C9D1CF'} />
				<rect x="-5.4" y="13" width="10.8" height="1.4" fill={wall ? '#D9B66A' : '#3B4246'} />
				{#if wall}
					<rect x="-4.2" y="15.2" width="8.4" height="8.8" fill="#F2D88E" />
				{/if}
			{/if}
			<rect x="-5.4" y="24" width="10.8" height="1.4" fill="#8A5A3C" />
		</g>
		{#if sc.loading}
			{@render crate(-3.6, 17.4, 7.2, 6.6)}
		{:else}
			<path d="M-3.5 24v-3.4l1.2-2.2h3.6l1.2 2.2V24Z" fill="#CDBF9C" stroke={INK} stroke-width=".3" />
		{/if}
		{#if lv.hoist === 2}
			<path d="M-5 14.8 5 23.6M-5 23.6 5 14.8M-5 19.2-2.5 14.8M5 19.2 2.5 14.8M-5 19.2-2.5 23.6M5 19.2 2.5 23.6" stroke="#3B4246" stroke-width=".4" fill="none" />
		{/if}
		{#if wall}
			<!-- The winding engine: a drum with the rope on it, and its red wheel. -->
			<g stroke={INK} stroke-width=".3">
				<rect x="-5.4" y="30.4" width="10.8" height="1.6" fill="#3B4246" />
				<rect x="-4.8" y="26.8" width="5" height="4" fill="#8C7A5A" />
				<path d="M-3.8 26.8v4M-2.8 26.8v4M-1.8 26.8v4M-.8 26.8v4" stroke="#5E3C28" stroke-width=".3" />
				<circle cx="2.7" cy="28.8" r="2.7" fill="#B0453A" />
				<circle cx="2.7" cy="28.8" r="1.6" fill="none" stroke="#D9B66A" stroke-width=".5" />
				<circle cx="2.7" cy="28.8" r=".6" fill="#D9B66A" />
			</g>
		{:else}
			<!-- The gate at the foot. -->
			<path d="M-5.4 26.5 5.4 32M-5.4 32 5.4 26.5M-5.4 29.25H5.4" stroke="#3B4246" stroke-width=".3" fill="none" />
		{/if}
	{/if}
	{#if wide}
		<Person x={-13} pose="point" flip />
		{#if lv.hoist >= 1}{@render crate(10.4, 25.6, 6.8, 6.4)}{/if}
		{#if lv.hoist >= 2}{@render trunk(10.8, 21.2, 6, 4.4)}{/if}
	{/if}
{:else if id === 'cold'}
	<!-- 0: shut, a sack by the door. 1: ice, a box of fish. 2: more ice, flowers. 3: a rail of hanging fish, milk
	     cans. 4: open, and stocked to the back. -->
	{@const open = lv.cold >= 4}
	{@const dx = piece ? -17 : -8}
	{#if lv.cold >= 3 && !piece}
		<g stroke={INK} stroke-width=".3"><rect x={wide ? -H + 1 : 3.4} y={wide ? 3 : 8.2} width={wide ? 2 * H - 2 : 5.4} height="1.2" fill="#8C9AA2" /></g>
		{#each wide ? [-14.4, -10.8, 6.4, 10.4, 14.4] : [6.4] as x (x)}{@render hung(x, wide ? 4.2 : 9.4)}{/each}
	{/if}
	<g stroke={INK} stroke-width=".35">
		<rect x={dx} y="6" width="11" height="26" fill="#C9D1CF" />
		{#if open}
			<rect x={dx + 1} y="7" width="9" height="25" fill="#33505C" />
			<!-- The shelves inside, and the lamp. -->
			<path d="M{dx + 1} 14.6h9M{dx + 1} 21.4h9" stroke="#8C9AA2" stroke-width=".9" />
			<g stroke-width=".25">
				<rect x={dx + 2} y="11.6" width="3" height="2.6" fill="#F7F3E6" />
				<rect x={dx + 5.8} y="11" width="3.2" height="3.2" fill="#C9A46E" />
				<circle cx={dx + 3.4} cy="19.5" r="1.4" fill="#B0453A" />
				<circle cx={dx + 6} cy="19.5" r="1.4" fill="#D49A2A" />
				<circle cx={dx + 8.4} cy="19.5" r="1.4" fill="#B0453A" />
			</g>
			<rect x={dx + 4.6} y="7" width="1.8" height="1.2" fill="#F2D88E" />
		{:else}
			<rect x={dx + 1} y="7" width="9" height="25" fill="#E6EEEC" />
			<rect x={dx + 8} y="17.5" width="3.6" height="1.2" fill="#3B4246" />
		{/if}
		<rect x={dx - 0.6} y="11" width="2" height="1.4" fill="#3B4246" />
		<rect x={dx - 0.6} y="25" width="2" height="1.4" fill="#3B4246" />
	</g>
	{#if open}{@render ice(dx + 1.4, 28.3)}{@render ice(dx + 5.6, 28.3)}{@render ice(dx + 3.4, 24.6)}{/if}
	{#if piece}
		{@render icePlant()}
	{:else if !wide}
		{#if lv.cold === 0}<path d="M4 32l.8-3.6h3l.8 3.6Z" fill="#CDBF9C" stroke={INK} stroke-width=".3" />{/if}
		{#if lv.cold >= 1}{@render ice(4.4, 28.3)}{/if}
		{#if lv.cold === 1 || lv.cold === 2}{@render ice(4.4, 24.6)}{/if}
		{#if lv.cold >= 2}<g transform="translate(5 {lv.cold >= 3 ? 8.4 : 4.7}) scale(.62)">{@render flowers(0)}</g>{/if}
	{:else}
		{#if lv.cold === 0}
			<path d="M7 32l1-3.4h6l1 3.4Z" fill="#CDBF9C" stroke={INK} stroke-width=".3" />
		{:else}
			<!-- Fish in a box of ice. -->
			<g stroke={INK} stroke-width=".3">
				{#each [2.4, 5.2, 7.8] as x (x)}<path d="M{-H + x - 0.7} 27 {-H + x - 0.3} 24.8 {-H + x - 1.4} 22.4 {-H + x} 23.2 {-H + x + 1.4} 22.4 {-H + x + 0.3} 24.8 {-H + x + 0.7} 27Z" fill="#8C9AA2" />{/each}
				<rect x={-H + 1} y="26" width="8.6" height="6" fill="#D2AE74" />
				<path d="M{-H + 1} 29h8.6" stroke="#9C7A46" />
			</g>
			{@render ice(lv.cold >= 3 ? 3.3 : 5, 28.3)}
			{#if lv.cold < 2}{@render ice(9, 28.3)}{/if}
			{#if lv.cold >= 2}{@render ice(lv.cold >= 3 ? 3.3 : 5, 24.6)}{@render flowers(11.2)}{/if}
			{#if lv.cold >= 3}{@render can(7)}{/if}
		{/if}
	{/if}
{:else if id === 'depot'}
	<!-- A rack more for each level; a lamp over them from 2, a ladder on its rail from 3, a second lamp at 4, a
	     carved cornice with a clock at 5. -->
	{@const dp = depot}
	{@const end = dp.x0 + dp.n * dp.w}
	<path d="M-400 1.2H400" stroke="#5E3C28" stroke-width="1.4" />
	{#if !piece}
		<g transform="translate(0 {lv.depot >= 5 ? -2.4 : 0})">
			{#if lv.depot >= 2}{@render pendant(lv.depot >= 4 ? H * 0.42 : 0)}{/if}
			{#if lv.depot >= 4}{@render pendant(-H * 0.42)}{/if}
		</g>
		{#if lv.depot >= 5}
			<g stroke={INK} stroke-width=".3">
				<rect x={dp.x0 - 0.8} y="6.4" width={dp.n * dp.w + 1.6} height="2" fill="#5E3C28" />
				<path d="M{dp.x0} 7.4h{dp.n * dp.w}" stroke="#D9B66A" stroke-width=".5" />
				<path d="M-6 6.4C-4.6 6-4 3.6 0 1.6 4 3.6 4.6 6 6 6.4Z" fill="#5E3C28" />
			</g>
			{@render clock(0, 5, 2.5, 8, 10, '#D9B66A')}
		{/if}
	{/if}
	{#each upTo(dp.n) as i (i)}
		{@const x = dp.x0 + i * dp.w}
		<g stroke={INK} stroke-width=".3" fill="#8A5A3C">
			<rect x={x + 0.25} y={dp.top} width=".9" height={dp.foot - dp.top} />
			<rect x={x + dp.w - 1.15} y={dp.top} width=".9" height={dp.foot - dp.top} />
			{#each dp.shelves as y (y)}<rect x={x + 0.25} {y} width={dp.w - 0.5} height="1" />{/each}
			<rect x={x + dp.w / 2 - (dp.w < 6 ? 0.8 : 1.2)} y={dp.top + 0.7} width={dp.w < 6 ? 1.6 : 2.4} height="1.4" fill="#D9B66A" stroke-width=".2" />
		</g>
	{/each}
	<g stroke={INK} stroke-width=".25">
		{#each dp.parcels as p, i (i)}<rect x={p.x} y={p.y} width={p.w} height={p.h} fill={p.c} />{/each}
	</g>
	{#if piece}
		{@render conveyor(H)}
	{:else if lv.depot >= 3}
		<g stroke={INK} stroke-width=".3">
			<rect x={dp.x0 - 1} y={dp.top - 0.4} width={end - dp.x0 + 2} height=".8" fill="#3B4246" />
			<path d="M{end - 8.6} {dp.top}L{end - 4.2} 32M{end - 5.6} {dp.top}L{end - 1.2} 32" stroke="#E3CB98" stroke-width=".9" />
			{#each [12, 16, 20, 24, 28] as y (y)}<path d="M{end - 8.6 + (y - 8) * 0.183} {y}h3" stroke="#E3CB98" stroke-width=".7" />{/each}
			<circle cx={end - 8.6} cy={dp.top} r=".9" fill="#D9B66A" />
			<circle cx={end - 5.6} cy={dp.top} r=".9" fill="#D9B66A" />
		</g>
	{/if}
{:else if id === 'wagons'}
	<!-- 0: a handcart. 1: a wagon. 2: two. 3: a horse to them. 4: a motor van. Someone is aboard or carrying while
	     work is under way. -->
	{@const l = lv.wagons}
	{#if piece}
		{@render paradePair(H, sc.wire)}
	{:else if l === 0}
		{@render handcart(-9)}
		<Person x={11} cap pose={sc.wire ? 'carry' : 'stand'} />
	{:else if l === 1}
		{@render wagon(-10)}
		{#if sc.wire}<Person x={13} cap pose="carry" />{/if}
	{:else if l === 2}
		{@render wagon(span >= 3 ? -22 : -17.6, false, span >= 3)}
		{@render wagon(span >= 3 ? -4 : -1, sc.wire && span < 3)}
		{#if sc.wire && span >= 3}<Person x={18} cap pose="carry" />{/if}
	{:else if l === 3}
		{#if span >= 3}
			{@render wagon(-26.4, false, false)}
			{@render horse(6.8)}
			{@render wagon(-9.6, sc.wire)}
		{:else}
			<g transform="translate(0 6.4) scale(.8)">
				{@render wagon(-22.4, false, false)}
				{@render horse(4.6)}
				{@render wagon(-10.6, sc.wire)}
			</g>
		{/if}
	{:else}
		<g transform={span >= 3 ? undefined : 'translate(0 8) scale(.75)'}>
			{@render van(span >= 3 ? 3.6 : 0.8, sc.wire)}
			{@render horse(span >= 3 ? -15 : -13)}
			{@render wagon(span >= 3 ? -26.6 : -23.8, sc.wire)}
		</g>
	{/if}
{:else if id === 'porters'}
	<!-- A locker and a porter more for each level: on the bench first, then on his feet with a hand truck, then behind
	     a trolley of trunks. -->
	{@const l = lv.porters}
	{@const out = piece && sc.loading}
	{@const seats = piece && span < 4 ? (out ? 0 : 1) : span >= 4 ? (out ? 2 : 4) : wide ? 3 : 2}
	{@const lw = span >= 4 ? 5 : wide ? 3.8 : 2.8}
	{@const left = wide ? -H + 0.6 : -8.4}
	{@const top = wide ? 8.6 : 10}
	{@const gap = span >= 4 ? 7.4 : 6.6}
	{@const bench = seats * gap + 1.4}
	{@const rx = span >= 4 ? 5 : 6.4}
	{#if wide && !piece}{@render sash(span >= 4 ? H - 16 : 6.2, 4, ny)}{/if}
	<!-- The rail the lockers go up under, with a peg for each cap to come. -->
	<g stroke={INK} stroke-width=".3">
		<rect x={left - 0.3} y={top - 1.4} width={lw * 6 + 0.6} height="1.4" fill="#5E3C28" />
		{#each upTo(6) as i (i)}{#if i >= l}<rect x={left + (i + 0.5) * lw - 0.3} y={top} width=".6" height="1.5" fill="#D9B66A" />{/if}{/each}
	</g>
	{#each upTo(l) as i (i)}{@render locker(left + i * lw, top, lw)}{/each}
	{#if l >= 6 && !(piece && span < 4)}
		<!-- Six: over them a gilt line and the porters' clock. -->
		<path d="M{left + lw * 4.7 - 4} {top - 1.4}q2-.4 4-5.6 2 5.2 4 5.6Z" fill="#5E3C28" stroke={INK} stroke-width=".3" />
		{@render clock(left + lw * 4.7, top - 4, 2.6, 7, 0, '#D9B66A')}
		<path d="M{left} {top - 0.7}h{lw * 6}" stroke="#D9B66A" stroke-width=".6" />
	{/if}
	{#if seats}
		<g stroke={INK} stroke-width=".3">
			<rect x={left} y="25" width={bench} height="1.4" fill="#8A5A3C" />
			<rect x={left + 1} y="26.4" width="1.2" height="5.6" fill="#5E3C28" />
			<rect x={left + bench - 2.2} y="26.4" width="1.2" height="5.6" fill="#5E3C28" />
		</g>
	{/if}
	{#each upTo(Math.min(seats, l)) as i (i)}
		<Person x={left + 3.2 + i * gap} foot={30} pose="sit" cap />
	{/each}
	{#if piece}
		{#if out}
			<!-- Work comes first: a porter up from the bench with the trolley. -->
			{@const tx = span >= 4 ? -15 : left - 0.4}
			<Person x={tx + 2.6} cap />
			{@render crate(tx + 4.6, 22.2, 5.6, 5.6)}
			{@render trolley(tx)}
		{/if}
		{@render billiards(span >= 4 ? 17 : 5.6, span >= 4 ? 1.15 : 1)}
	{:else if !wide}
		{#if l >= 3}<Person x={6.8} cap />{/if}
	{:else}
		{#each upTo(Math.min(2, l - seats)) as i (i)}
			<Person x={rx + (l >= 5 ? 2.8 : 1.6) + i * 6} cap pose={i === 1 ? 'carry' : 'stand'} />
		{/each}
		{#if l >= 5}
			<!-- The trolley of trunks. -->
			{@render trunk(rx + 0.4, 23.4, 6, 4.4, '#8E4A3A')}
			{#if sc.loading}{@render crate(rx + 6.6, 22.6, 4.8, 5.2)}{:else}{@render trunk(rx + 6.6, 24.4, 4.6, 3.4, '#3C5670')}{/if}
		{:else if sc.loading}
			{@render crate(rx + (l === 4 ? 5 : 2), 22.2, 5.6, 5.6)}
		{/if}
		{#if l >= 5 || sc.loading}
			{@render trolley(rx)}
		{:else if l >= 4}
			<g stroke={INK} stroke-width=".3">
				{@render trunk(rx + 5, 25, 5, 6, '#8E4A3A')}
				<path d="M{rx + 4.4} 31.6 {rx + 3.4} 17" stroke="#3B4246" stroke-width=".9" />
				<rect x={rx + 4} y="31" width="6.4" height=".9" fill="#3B4246" />
				<circle cx={rx + 5} cy="30.2" r="1.8" fill="#3B4246" />
			</g>
		{/if}
	{/if}
{:else if id === 'counting'}
	<!-- The counting house: the charters framed on the wall, the clerk at a high desk, the safe. Insurance adds the
	     fire buckets, the insurer's plaque, and then a strongbox twice the size. -->
	{@const held = Math.min(sc.tier + 1, wide ? 9 : 4)}
	{@const per = piece ? 3 : wide ? 5 : 3}
	{@const fx = wide ? -H + 1 : -8.4}
	{@const dr = piece ? 2.4 : 6}
	{#each upTo(held) as i (i)}
		{#if piece}
			{@render frame(fx + (i % 3) * 4.7, 2 + Math.floor(i / 3) * 4.9, 4.2, 4.3)}
		{:else}
			{@render frame(fx + (i % per) * 5.4, 3 + Math.floor(i / per) * 6.2, 4.6, 5.2)}
		{/if}
	{/each}
	<g transform="translate({wide ? -6 : 2} 0)" stroke={INK} stroke-width=".35">
		<rect x="-9.8" y="26" width="3.6" height=".9" fill="#5E3C28" />
		<rect x="-8.6" y="26.9" width="1.2" height="5.1" fill="#5E3C28" />
		<path d="M-5.6 18.7l1.6 1.8H{dr}V22H-5.6Z" fill="#A8774F" />
		<rect x="-4.4" y="22" width="1.2" height="10" fill="#5E3C28" />
		<rect x={dr - 2.2} y="22" width="1.2" height="10" fill="#5E3C28" />
		<path d="M-2.8 20.4l.4-1.2h4l.4 1.2Z" fill="#F7F3E6" />
	</g>
	<Person x={wide ? -14 : -6} foot={31} pose="sit" />
	{#if piece}
		{@render vault(7.4)}
		{@render firemark(7.4, 1)}
	{:else if wide}
		{@const big = lv.insurance >= 3}
		{#if lv.insurance >= 1}
			<rect x="7" y={big ? 12.4 : 14} width="10.6" height=".9" fill="#5E3C28" stroke={INK} stroke-width=".3" />
			{#each [8.8, 12.3, 15.8] as x (x)}{@render bucket(x, big ? 12 : 13.6)}{/each}
		{/if}
		{#if lv.insurance >= 2}{@render firemark(14, big ? 1.4 : 2.4)}{/if}
		<g stroke={INK} stroke-width=".35">
			{#if big}
				<rect x="3.4" y="18.6" width="14.4" height="13.4" fill="#3B4246" />
				<rect x="2.8" y="17.8" width="15.6" height="1.4" fill="#D9B66A" />
				<rect x="4.4" y="20.2" width="5.9" height="10.4" fill="#2A3034" />
				<rect x="10.9" y="20.2" width="5.9" height="10.4" fill="#2A3034" />
				<rect x="5.2" y="21" width="4.3" height="8.8" fill="none" stroke="#D9B66A" />
				<rect x="11.7" y="21" width="4.3" height="8.8" fill="none" stroke="#D9B66A" />
				<circle cx="8.8" cy="25.4" r="1.3" fill="#D9B66A" />
				<circle cx="12.4" cy="25.4" r="1.3" fill="#D9B66A" />
			{:else}
				<rect x="9" y="21" width="8" height="11" fill="#3B4246" />
				<rect x="10" y="22" width="6" height="9" fill="#2A3034" />
				<circle cx="13" cy="26.5" r="1.4" fill="#D9B66A" />
			{/if}
		</g>
	{:else if lv.insurance}
		{#each upTo(lv.insurance) as i (i)}{@render bucket(-5 + i * 5, 9.4)}{/each}
	{/if}
{:else if id === 'telegraph'}
	<!-- 0: a desk and a message form, no wire yet. 1: a wire in and a sounder. 2: a second, and the batteries. 3: an
	     annunciator board. 4: a bigger one. 5: the exchange, corded, and a second operator. The lamp is lit while
	     work is under way. -->
	{@const l = lv.telegraph}
	{@const dw = piece ? 29 : wide ? (l >= 5 ? 23 : l >= 3 ? 20 : 15) : 12.4}
	{@const x0 = wide ? (l >= 5 ? -11.5 : l >= 3 ? -10 : -5.6) : -8.8}
	{@const sets = Math.min(l, wide ? 4 : 2)}
	{@const cols = piece ? 5 : wide ? [0, 0, 0, 5, 7, 8][l] : [0, 0, 0, 3, 5, 6][l]}
	{@const rows = [0, 0, 0, 2, 3, 4][l] - (wide || l < 4 ? 0 : 1)}
	{@const bx = piece ? -H + 0.8 : wide ? 17 - cols * 2.4 - 1.4 : 8.6 - cols * 2.4 - 1.4}
	{@const by = wide ? 3.6 : 8.8}
	{#if wide && !piece}{@render sash(-H + 1.4, 4, ny)}{/if}
	{#if l > 0}
		<g stroke="#3B4246" stroke-width=".45" fill="none">
			{#if cols}
				{#each upTo(Math.min(3, l - 1)) as i (i)}<path d="M{bx + cols * 1.2 + i * 2} {by}V{2.6 - i * 0.9}H{piece ? -400 : 400}" />{/each}
			{:else}
				<path d="M{x0 + 2.2} 16.6V2.6H400" />
				{#if l >= 2}<path d="M{x0 + 6.6} 16.6V3.9H400" />{/if}
			{/if}
		</g>
	{/if}
	{#if cols}{@render jacks(bx, by, rows, cols, l >= 5)}{/if}
	<g stroke={INK} stroke-width=".3">
		<rect x={x0} y="21" width={dw} height="1.4" fill="#8A5A3C" />
		<rect x={x0 + 0.7} y="22.4" width="1.2" height="9.6" fill="#5E3C28" />
		<rect x={x0 + dw - 1.9} y="22.4" width="1.2" height="9.6" fill="#5E3C28" />
		{#if l === 0}
			<path d="M{x0 + 2} 21l.8-1.4h4.4l.8 1.4Z" fill="#F7F3E6" />
		{/if}
		{#each upTo(l >= 2 ? Math.min(l, wide ? 4 : 2) : 0) as i (i)}
			<!-- The battery jars, one a wire. -->
			<g transform="translate({x0 + 2.8 + i * 3.4} 0)">
				<rect class="g" y="27" width="2.8" height="5" />
				<rect y="26.4" width="2.8" height=".9" fill="#D9B66A" />
			</g>
		{/each}
	</g>
	{#if piece}
		{@render sounder(x0 + 0.6)}{@render sounder(x0 + 4.6)}
		{@render wireless(7)}
		{@render lamp(x0 + 9.8, sc.wire)}
	{:else}
		{#each upTo(sets) as i (i)}{@render sounder(x0 + 0.6 + i * 4 + (wide && l >= 4 && i >= 2 ? 6 : 0))}{/each}
		{@render lamp(wide && l >= 4 ? x0 + 11.6 : x0 + dw - 2.6, sc.wire)}
	{/if}
	{#if wide}
		<Person x={x0 - 3.6} foot={31} pose="sit" />
		{#if l >= 5 && !piece}<Person x={x0 + dw + 3.4} foot={31} pose="sit" flip />{/if}
	{:else}
		<Person x={6.6} foot={31} pose="sit" flip />
	{/if}
{:else if id === 'line'}
	<!-- The leased line as a signal box: its track diagram on the wall, in the line's colour once one is chosen, a
	     block lit while there is work; below it the frame of levers. A lever and a station more for each level; a
	     block bell from 2, a signal from 3, a second track from 4, a clock over it at 5. -->
	{@const l = lv.charters}
	{@const c = l && sc.line ? sc.line : '#7C8A88'}
	{@const two = l >= 4 && !piece}
	{@const bw = wide ? (l >= 4 ? 22 : 18.4) : 17.2}
	{@const by = two ? 5.6 : 8.6}
	{@const run = bw - 3.4}
	{#if l >= 5 && !piece}
		<path d="M-5.6 4.8C-4.4 4.4-3.8 2 0 .8 3.8 2 4.4 4.4 5.6 4.8Z" fill="#D9B66A" stroke={INK} stroke-width=".3" />
		{@render clock(0, 3.4, 2, 10, 10, '#5E3C28')}
	{/if}
	<g transform={piece ? 'translate(0 -5.6)' : undefined} stroke={INK} stroke-width=".3">
		<rect x={-bw / 2} y={by} width={bw} height={16.2 - by} fill="#33403F" />
		<path d="M{-run / 2} 12.4h{run}" stroke={c} stroke-width="1.5" stroke-linecap="round" stroke-dasharray={l ? undefined : '1 2.4'} />
		{#if two}
			<!-- The second track, and the crossover between them. -->
			<path d="M{-run / 2} 8.4h{run}M-2.6 8.4 1.8 12.4" stroke={c} stroke-width="1.5" stroke-linecap="round" fill="none" />
			{#each upTo(l + 1) as i (i)}<circle cx={-run / 2 + (i * run) / l} cy="8.4" r=".95" fill="#F7F3E6" stroke="none" />{/each}
		{/if}
		{#if l}{#each upTo(l + 1) as i (i)}<circle cx={-run / 2 + (i * run) / l} cy="12.4" r=".95" fill="#F7F3E6" stroke="none" />{/each}{/if}
		{#if sc.wire}<rect x="-1.6" y="14.3" width="3.2" height="1.1" fill="#F2C14E" stroke="none" />{/if}
		<rect x={-bw / 2 - 0.8} y={by - 0.8} width={bw + 1.6} height="1" fill={l >= 5 ? '#D9B66A' : '#5E3C28'} />
		<rect x={-bw / 2 - 0.8} y="16" width={bw + 1.6} height="1" fill={l >= 5 ? '#D9B66A' : '#5E3C28'} />
	</g>
	{#if piece}
		{@render railroad(c)}
	{:else}
		<!-- The levers: every other one pulled; slots where the rest will go. -->
		{#each upTo(l + 1) as i (i)}
			{@const x = -6.6 + i * 2.7}
			{@const lean = i % 2 ? 0.9 : 0}
			{@const y = i % 2 ? 21 : 19.2}
			<path d="M{x} 27.6L{x + lean} {y + 1.4}" stroke="#3B4246" stroke-width=".9" stroke-linecap="round" />
			<rect x={x + lean - 0.75} {y} width="1.5" height="2.8" fill={LEVERS[i]} stroke={INK} stroke-width=".25" />
		{/each}
		<g stroke={INK} stroke-width=".35">
			<rect x="-8.4" y="27.4" width="16.8" height="1.6" fill="#8A5A3C" />
			<rect x="-8" y="29" width="16" height="3" fill="#5E3C28" />
			{#each upTo(6) as i (i)}{#if i > l}<rect x={-7.3 + i * 2.7} y="27.7" width="1.4" height=".8" fill="#263238" stroke="none" />{/if}{/each}
		</g>
		{#if wide && l >= 2}
			<!-- The block bell. -->
			<g stroke={INK} stroke-width=".3">
				<rect x="9.4" y="27" width="6" height="5" fill="#8A5A3C" />
				<path d="M9.9 27c0-3.2.9-4.4 2.5-4.4s2.5 1.2 2.5 4.4Z" fill="#D9B66A" />
				<circle cx="12.4" cy="22.1" r=".7" fill="#D9B66A" />
			</g>
		{/if}
		{#if wide && l >= 3}
			<!-- A signal: its arm drops while there is work on the line. -->
			<g stroke={INK} stroke-width=".3">
				<rect x="16" y="4" width="1.1" height="28" fill="#F7F3E6" />
				<rect x="15.2" y="30.4" width="2.7" height="1.6" fill="#3B4246" />
				<path d={sc.wire ? 'M16.5 5.4 12.8 8.4 13.9 9.9 16.9 7.2Z' : 'M16.9 5.2H12.2V7.2H16.9Z'} fill="#B0453A" />
				<circle cx="16.5" cy="3.6" r="1" fill="#D9B66A" />
			</g>
		{/if}
		{#if wide}<Person x={-14} />{/if}
	{/if}
{:else if id === 'maproom'}
	<!-- The map room: the city on the wall with a pin at each branch, the big table. -->
	{@const w = piece ? (span >= 4 ? 38 : span >= 3 ? 30 : 17) : Math.min(2 * H - 6, 40)}
	{@const mx = piece ? (span >= 4 ? -10 : span >= 3 ? -11 : -8.4) : 0}
	<g transform="translate({mx} 0)" stroke={INK} stroke-width=".3">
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
		{#each upTo(Math.min(sc.branches, 8)) as i (i)}
			<circle cx={-w / 2 + 4 + ((i * 7.3) % (w - 8))} cy={6 + ((i * 4.7) % 11)} r=".9" fill="#B0453A" />
		{/each}
		<rect x={-w / 2 - 1} y="1.6" width={w + 2} height="1" fill="#5E3C28" />
		<rect x={-w / 2 - 1} y="19.5" width={w + 2} height="1" fill="#5E3C28" />
	</g>
	{#if !piece || span >= 3}
		<g transform="translate({piece ? mx + 3 : 0} 0)" stroke={INK} stroke-width=".35">
			<rect x="-8" y="24" width="16" height="1.6" fill="#8A5A3C" />
			<path d="M-6.5 24l.8-1.2h11.4l.8 1.2Z" fill="#E6DCC3" />
			<rect x="-7" y="25.6" width="1.3" height="6.4" fill="#5E3C28" />
			<rect x="5.7" y="25.6" width="1.3" height="6.4" fill="#5E3C28" />
		</g>
	{/if}
	{#if piece}{@render globe(span >= 4 ? 22 : span >= 3 ? 15 : 6.8, span >= 3 ? 9 : 8.4)}{/if}
	{#if wide}<Person x={piece ? mx - (span >= 3 ? 9 : 5) : -12} pose="point" stick flip />{/if}
{:else if id === 'trophy'}
	<!-- The trophy case: a medal for each line, a cup for each record. -->
	{@const w = span >= 3 ? (piece ? 26 : 30) : 15}
	{@const mx = piece ? (span >= 3 ? -5 : -9.4) : 0}
	<g transform="translate({mx} 0)">
		<g stroke={INK} stroke-width=".35">
			<rect x={-w / 2} y="5" width={w} height="27" fill="#5E3C28" />
			<rect class="g" x={-w / 2 + 1} y="6" width={w - 2} height="20" opacity=".55" />
			<rect x={-w / 2 + 1} y="15.5" width={w - 2} height=".9" fill="#8A5A3C" />
			<rect x={-w / 2 + 1} y="26.5" width={w - 2} height="4.5" fill="#472D20" />
			<rect x={-w / 2 - 0.8} y="4" width={w + 1.6} height="1.2" fill="#3A2A22" />
		</g>
		<g stroke={INK} stroke-width=".25">
			{#each upTo(Math.min(sc.medals, Math.floor((w - 2) / 3.4))) as i (i)}
				{@const x = -w / 2 + 2.8 + i * 3.4}
				<path d="M{x - 0.7} 7l.7 3 .7-3Z" fill={LINES[i % 4]} />
				<circle cx={x} cy="11.6" r="1.4" fill="#D9B66A" />
			{/each}
			{#each upTo(Math.min(sc.records, Math.floor((w - 2) / 4))) as i (i)}
				{@const x = -w / 2 + 3 + i * 4}
				<path d="M{x - 1.4} 18.4h2.8l-.4 2.2-.8.6v1.4h1v.8h-2.4v-.8h1v-1.4l-.8-.6Z" fill="#D9B66A" />
			{/each}
		</g>
	</g>
	{#if piece}{@render statue(span >= 3 ? 16 : 8.6)}{/if}
{:else if id === 'dispatcher'}
	<!-- The dispatcher's chart of the lines, a tag pinned for each rule in force, the desk and the telephone. -->
	{@const w = piece ? 13 : wide ? 26 : 15}
	<g transform="translate({piece ? -11 : 0} 0)" stroke={INK} stroke-width=".3">
		<rect x={-w / 2} y="3" width={w} height="11.5" fill="#F7F3E6" />
		<path d="M{-w / 2 + 1.5} 12 {-w / 6} 8.5 {w / 6} 8.5 {w / 2 - 1.5} 4.6" stroke="#B0453A" stroke-width=".7" fill="none" />
		<path d="M{-w / 2 + 2} 4.6 {-w / 6} 6.4 {w / 8} 12 {w / 2 - 1.5} 13" stroke="#3C6E96" stroke-width=".7" fill="none" />
		{#each sc.rules as on, i (i)}
			{#if on}<rect x={-w / 2 + 1.4 + i * 3.4} y="14" width="2.6" height="3.2" fill="#E8DDB5" />{/if}
		{/each}
		<rect x={-w / 2 - 0.6} y="2.2" width={w + 1.2} height="1" fill="#5E3C28" />
	</g>
	{#if piece}{@render clocks(6.8)}{/if}
	<g transform="translate({piece ? -7 : 0} 0)" stroke={INK} stroke-width=".35">
		<rect x="-8.5" y="23" width="13" height="1.4" fill="#8A5A3C" />
		<rect x="-8" y="24.4" width="5" height="7.6" fill="#8A5A3C" />
		<rect x="3" y="24.4" width="1.2" height="7.6" fill="#5E3C28" />
		<ellipse cx="0" cy="22.6" rx="1.8" ry=".5" fill="#3B4246" />
		<rect x="-.4" y="18.6" width=".8" height="4" fill="#3B4246" />
		<path d="M-1.2 17.4h2.4l-.6 1.4h-1.2Z" fill="#3B4246" />
	</g>
	<Person x={piece ? 1.4 : wide ? 10 : 6.5} pose={piece ? 'stand' : 'point'} stick />
{:else if id === 'mail'}
	<!-- Pigeonholes, and a sack for each mail route signed. -->
	{@const cols = wide ? (piece ? 4 : 6) : 3}
	<g transform="translate({piece ? -8 : 0} 0)" stroke={INK} stroke-width=".3">
		<rect x={-cols * 2.2 - 0.6} y="3" width={cols * 4.4 + 1.2} height="13" fill="#8A5A3C" />
		{#each upTo(cols * 3) as i (i)}
			{@const x = -cols * 2.2 + (i % cols) * 4.4}
			{@const y = 3.8 + Math.floor(i / cols) * 4}
			<rect {x} {y} width="3.8" height="3.4" fill="#5E3C28" stroke="none" />
			{#if (i * 7) % 5 < 3}<rect x={x + 0.4} y={y + 1.4} width="3" height="2" fill={(i * 7) % 5 === 2 ? '#C9A46E' : '#F7F3E6'} stroke="none" />{/if}
		{/each}
		<rect x={-cols * 2.2 - 1.2} y="16" width={cols * 4.4 + 2.4} height="1.4" fill="#8A5A3C" />
	</g>
	{#if piece}{@render tubes()}{/if}
	<g stroke={INK} stroke-width=".35">
		{#each upTo(Math.min(sc.mail, wide ? 3 : 2)) as i (i)}
			{@const x = piece ? -17.4 + i * 6.4 : -7 + i * 7}
			<path d="M{x} 32l-.4-5 1.6-3.4 1.8-.8h1.6l1.8.8 1.6 3.4-.4 5Z" fill="#CDBF9C" />
			<rect x={x + 0.2} y="28" width="5.8" height="1" fill="#8E4A3A" stroke="none" />
		{/each}
	</g>
	{#if sc.mail === 0}<path d="M-1 31.4h3.4" stroke="#F7F3E6" stroke-width=".8" />{/if}
{:else if id === 'parlour'}
	<!-- The parlour: a picture, the palm, the tea table, and a client in the chair when one has work waiting. -->
	{#if wide}{@render frame(-H + 3, 5, 9, 7)}{/if}
	<g transform="translate({piece ? -7.8 : 0} 0)" stroke={INK} stroke-width=".35">
		<rect x="-8" y="31" width={piece ? 33 : 16} height="1" fill="#8E4A3A" />
		<path d="M-7 27.5V20.6l1-1h5l1 1v6.9Z" fill="#2E4A3A" />
		<rect x="-8.6" y="23.6" width="2.6" height="5" fill="#2E4A3A" />
		<rect x="-1.4" y="23.6" width="2.6" height="5" fill="#2E4A3A" />
		<rect x="-8.2" y="28.4" width="9" height="1.4" fill="#243C2F" />
		{#if !piece}
			<rect x="2.8" y="25" width="6" height="1" fill="#8A5A3C" />
			<rect x="5.4" y="26" width=".9" height="5.4" fill="#5E3C28" />
			<ellipse cx="4.6" cy="24" rx="1.1" ry="1" fill="#D9B66A" />
			<rect x="6.6" y="23.6" width="1.2" height="1.2" fill="#F7F3E6" />
		{/if}
	</g>
	{#if sc.waiting}<Person x={piece ? -11.4 : -3.6} foot={30} pose="sit" />{/if}
	{#if piece}
		{@render piano(6)}
	{:else if wide}
		<g stroke={INK} stroke-width=".3">
			<path d="M{H - 7} 32v-6h4v6Z" fill="#8E4A3A" />
			<path d="M{H - 5} 26l-5-4 2 .4ZM{H - 5} 26l4.6-4.6-1.6.6ZM{H - 5} 26l-.6-7 1.4.8Z" fill="#4E7A52" />
		</g>
	{/if}
{/if}
