<script lang="ts">
	// The counting house: the charters framed on the wall, the bookkeeper at a high desk, the safe. Insurance adds the
	// fire buckets, the insurer's plaque, and then a strongbox twice the size.
	import { bucket, firemark, frame, sash } from './Bits.svelte';
	import { cat, stool } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { vault } from './Showpieces.svelte';

	let { sc, span, ny, piece }: { sc: Scene; span: number; ny: boolean; piece: boolean } = $props();
	const INK = '#263238';
	const wide = $derived(span >= 2);
	const S = $derived(span >= 4);
	const l = $derived(sc.levels.insurance);
	const big = $derived(l >= 3);
	/** The frames: how many, how many to a row, how far apart, how big, from where. */
	const wall = $derived(S ? { per: 5, dx: 5.4, dy: 5.3, w: 4.6, h: 4.7, x: piece ? -35 : -22.6 } : wide ? (piece ? { per: 3, dx: 4.2, dy: 4, w: 3.6, h: 3.5, x: -17 } : { per: 5, dx: 4.9, dy: 5, w: 4.2, h: 4.4, x: -17 }) : { per: 3, dx: 5.4, dy: 6.2, w: 4.6, h: 5.2, x: -8.4 });
	const held = $derived(Math.min(sc.tier + 1, wide ? 9 : 4));
	const desk = $derived(wide ? (S && piece ? -11 : -6) : 2);
	const right = $derived(piece ? 2.4 : 6);
	const n = (k: number) => Array.from({ length: k }, (_, i) => i);
</script>

{#snippet coin()}<circle cx="6.1" cy="3.4" r=".85" fill="#D9B66A" stroke={INK} stroke-width=".25" />{/snippet}
{#snippet pen()}<path d="M4 7.2 5.4 3.6 6.4 2.6 6 4.4Z" fill="#F7F3E6" stroke={INK} stroke-width=".22" />{/snippet}

{#each n(held) as i (i)}{@render frame(wall.x + (i % wall.per) * wall.dx, 1.6 + Math.floor(i / wall.per) * wall.dy, wall.w, wall.h)}{/each}
{#if S && !piece}{@render sash(-35, 3, ny)}{/if}
<g transform="translate({desk} 0)" stroke={INK} stroke-width=".35">
	<rect x="-9.8" y="26.4" width="3.8" height=".9" fill="#5E3C28" /><rect x="-8.6" y="27.3" width="1.2" height="4.7" fill="#5E3C28" />
	<path d="M-5.6 20.7l1.6 1.8H{right}V24H-5.6Z" fill="#A8774F" />
	<rect x="-4.4" y="24" width="1.2" height="8" fill="#5E3C28" /><rect x={right - 2.2} y="24" width="1.2" height="8" fill="#5E3C28" />
	<path d="M-3.6 22.4l.5-1.4h4.6l.5 1.4Z" fill="#F7F3E6" /><path d="M-2.4 21.6h1.6M0 21.6h1" stroke-width=".25" />
	{#if !piece}<rect x="3.2" y="20.8" width="1.5" height="1.7" fill="#3C5670" />{/if}
</g>
<Folk who="ledger" x={desk - 8.4} foot={30.6} pose="write" seated act="mv-breathe" holding={pen} />
{#if piece}
	{@render vault(7.4)}
	{@render firemark(7.4, 1)}
{:else if wide}
	{#if l >= 1}
		<rect x="7" y={big ? 12.4 : 14} width="10.6" height=".9" fill="#5E3C28" stroke={INK} stroke-width=".3" />
		{#each [8.8, 12.3, 15.8] as x (x)}{@render bucket(x, big ? 12 : 13.6)}{/each}
	{/if}
	{#if l >= 2}{@render firemark(S ? 14 : 12.8, big ? 1.2 : 2.4)}{/if}
	<g stroke={INK} stroke-width=".35">
		{#if big}
			<rect x="3.4" y="18.6" width="14.4" height="13.4" fill="#3B4246" /><rect x="2.8" y="17.8" width="15.6" height="1.4" fill="#D9B66A" />
			<rect x="4.4" y="20.2" width="5.9" height="10.4" fill="#2A3034" /><rect x="10.9" y="20.2" width="5.9" height="10.4" fill="#2A3034" />
			<rect x="5.2" y="21" width="4.3" height="8.8" fill="none" stroke="#D9B66A" /><rect x="11.7" y="21" width="4.3" height="8.8" fill="none" stroke="#D9B66A" />
			<circle cx="8.8" cy="25.4" r="1.3" fill="#D9B66A" /><circle cx="12.4" cy="25.4" r="1.3" fill="#D9B66A" />
		{:else}
			<rect x="9" y="21" width="8" height="11" fill="#3B4246" /><rect x="10" y="22" width="6" height="9" fill="#2A3034" /><circle cx="13" cy="26.5" r="1.4" fill="#D9B66A" />
			<!-- The petty cash, on the safe. -->
			<path d="M11 21Q9.6 18 12.6 17.8L13.2 17l.4.9Q15.6 18.2 15.4 19.6L16 20l-.7.6-.3.4Z" fill="#D98F7E" /><circle cx="14.4" cy="19.2" r=".22" fill={INK} stroke="none" /><path d="M12 18.1h1" stroke-width=".4" />
		{/if}
	</g>
{:else if l}
	{#each n(l) as i (i)}{@render bucket(-5 + i * 5, 9.4)}{/each}
{/if}
{#if S}
	<!-- The cashier and the day's takings. -->
	<g stroke={INK} stroke-width=".32">
		<rect x="20.6" y="23.6" width="8.4" height="1.3" fill="#8A5A3C" /><path d="M21.6 24.9V32M28 24.9V32" stroke="#5E3C28" stroke-width="1" />
		{#each [{ x: 21.4, n: 4 }, { x: 23.6, n: 2 }, { x: 25.8, n: 3 }] as p (p.x)}{#each n(p.n) as i (i)}<rect x={p.x} y={22.8 - i * 0.8} width="1.8" height=".8" fill="#D9B66A" stroke-width=".22" />{/each}{/each}
	</g>
	{@render stool(32.2)}
	<Folk who="cashier" x={32} foot={31.4} pose="tap" flip act="mv-breathe" holding={coin} />
	<!-- A mouse, with what fell off the table. -->
	<g transform="translate(-22 32)"><g class="mv-look" stroke={INK} stroke-width=".25"><path d="M-2.2-.3Q-4-.2-4.4-1.6" fill="none" stroke="#8C7A6A" stroke-width=".4" /><path d="M-2.4 0Q-2.6-2 0-2L1.8-.7Q1.8 0 1.2 0Z" fill="#9A8C80" /><circle cx="0" cy="-2" r=".55" fill="#9A8C80" /><circle cx=".9" cy="-1.1" r=".18" fill={INK} stroke="none" /><circle cx="3" cy="-.8" r=".8" fill="#D9B66A" /></g></g>
{/if}
{#if sc.cat === 'counting'}{@render cat(piece ? (S ? -29 : -12) : wide ? (big ? 10.8 : -1) : 4, !piece && wide && big ? 17.8 : 32)}{/if}
