<script lang="ts">
	// What stands in each finished room, drawn once for a bay of any width: the room's middle 18 units always, more
	// to either side as its span allows. Coordinates are the room's own: x from the middle, the floor at y 32. What
	// is drawn reads the company as it is (Scene): crates on the dock for the work under way, the telegraph lamp lit
	// while it is busy, a client in the parlour's chair. Each level of a room's improvement adds something of its own
	// (RoomArt.test.ts checks every one), and its showpiece takes the place of something, never the room's news.
	import type { Theme } from '#lib/game/hq/frames.ts';
	import type { RoomId } from '#lib/game/hq/rooms.ts';
	import { bucket, can, clock, crate, firemark, flowers, frame, handcart, horse, hung, ice, jacks, lamp, locker, pendant, sash, sounder, trolley, trunk, van, wagon } from './Bits.svelte';
	import ColdArt from './ColdArt.svelte';
	import CounterArt from './CounterArt.svelte';
	import DepotArt from './DepotArt.svelte';
	import DockArt from './DockArt.svelte';
	import HoistArt from './HoistArt.svelte';
	import Person from './Person.svelte';
	import PortersArt from './PortersArt.svelte';
	import { billiards, birdcage, clocks, conveyor, crane, globe, icePlant, marble, paradePair, piano, railroad, statue, tubes, vault, wireless } from './Showpieces.svelte';
	import type { Scene } from './scene.ts';
	import TelegraphArt from './TelegraphArt.svelte';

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
</script>

{#if id === 'counter'}
	<CounterArt {sc} {ny} {piece} />
{:else if id === 'dock'}
	<DockArt {sc} {span} {piece} />
{:else if id === 'hoist'}
	<HoistArt {sc} {span} {ny} {piece} />
{:else if id === 'cold'}
	<ColdArt {sc} {span} {piece} />
{:else if id === 'depot'}
	<DepotArt {sc} {span} {piece} />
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
	<PortersArt {sc} {span} {ny} {piece} />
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
	<TelegraphArt {sc} {span} {ny} {piece} />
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
