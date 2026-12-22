<script lang="ts">
	// The loading dock: a crate for each shipment under way, stacked beside the open door, a red band on one that is
	// held up. While something is loaded the docker carries; otherwise it is lunch, under a gull's eye.
	import { clock, crate } from './Bits.svelte';
	import { cat, gull } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { crane } from './Showpieces.svelte';

	let { sc, span, piece }: { sc: Scene; span: number; piece: boolean } = $props();
	const INK = '#263238';
	const H = $derived(9 * span);
	const d = $derived(span >= 4 ? { c: 12, w: 22 } : span >= 3 ? { c: 9, w: 20 } : { c: 6, w: 16 });
	const [l, r] = $derived([d.c - d.w / 2, d.c + d.w / 2]);
	/** The crates, from the floor up: as many across as the room allows beside its door. */
	const stack = $derived.by(() => {
		const left = -H + 1.5;
		const across = Math.max(1, Math.floor((l - 3.5 - left) / 7.6));
		const at: { x: number; y: number; held: boolean }[] = [];
		let i = 0;
		[across, Math.max(1, across - 1), Math.max(1, across - 2)].forEach((n, row) => {
			for (let k = 0; k < n && i < sc.crates.length; k++, i++) at.push({ x: left + row * 3.8 + k * 7.6, y: 32 - 7 * (row + 1), held: sc.crates[i] });
		});
		return at;
	});
	// The crane's load hangs left of the middle, so with it in, the docker keeps to the right.
	const side = $derived(piece ? -1 : 1);
</script>

{#snippet load()}{@render crate(2.6, 4, 6.4, 5.4)}{/snippet}
{#snippet sandwich()}
	<g stroke={INK} stroke-width=".25"><path d="M3.2 3.2 6 2.6 6.2 4.4 3.4 4.8Z" fill="#E3CB98" /><path d="M3.3 4 6.1 3.5" stroke="#4E7A56" stroke-width=".5" /></g>
{/snippet}
{#snippet board()}
	<g stroke={INK} stroke-width=".28"><path d="M3.4 3.6 7.2 2.8 8 7.4 4.2 8.2Z" fill="#8A5A3C" /><path d="M4.2 4.2 6.9 3.6 7.4 6.9 4.7 7.5Z" fill="#F7F3E6" stroke-width=".18" /><path d="M4.8 5 6.6 4.6M5 5.8 6.8 5.4M5.1 6.6 6.3 6.3" stroke-width=".2" /></g>
{/snippet}

<g stroke={INK} stroke-width=".35">
	<rect x={l - 2} y="3" width={d.w + 4} height="29" fill="#5E3C28" />
	<rect class="op" x={l} y="5" width={d.w} height="27" stroke="none" />
	<!-- The street: roofs over the way, a lamp. -->
	<path d="M{l} 25V15.4h2.6v-1.6h1.2v1.6h2.4V13l2.6-2.4L{l + 11.4} 13v4h{d.w - 11.4}V25Z" fill="#7C8A88" opacity=".45" stroke="none" />
	<path d="M{r - 3} 25V12.4" stroke="#3B4246" stroke-width=".7" /><path d="M{r - 4} 12.4 {r - 4.4} 9.6h2.8l-.4 2.8Z" class="lg" /><path d="M{r - 4.6} 9.6 {r - 3} 8.2 {r - 1.4} 9.6Z" fill="#3B4246" />
	<rect class="opd" x={l} y="25" width={d.w} height="7" stroke="none" />
	<path d="M{l - 5} 5 {l} 6.5V32H{l - 5}Z" fill="#8A5A3C" />
	<path d="M{r} 6.5 {r + 5} 5V32H{r}Z" fill="#78533B" />
	<path d="M{l - 4.4} 10.4 {l - 0.6} 11.4M{l - 4.4} 27 {l - 0.6} 26.6M{r + 0.6} 11.4 {r + 4.4} 10.4M{r + 0.6} 26.6 {r + 4.4} 27" stroke="#3B4246" stroke-width=".8" />
</g>
{#if span >= 3 && !piece}
	<!-- The hoist beam over the door, its hook. -->
	<g stroke={INK} stroke-width=".3">
		<rect x={d.c - 9} y="1" width="18" height="1.4" fill="#3B4246" />
		<g class="mv-hang"><path d="M{d.c - 5} 2.4V9" stroke="#3B4246" /><path d="M{d.c - 5.8} 9h1.6v1.2l-.8 1-1-.6" fill="none" stroke="#3B4246" stroke-width=".5" /></g>
	</g>
{/if}
{#if span >= 4 && !piece}
	{@render clock(-31.4, 6, 3, 10, 10)}
	<!-- Rope on its peg, a hook beside it. -->
	<g fill="none" stroke={INK} stroke-width=".3">
		{#each [2.6, 2, 1.4] as r (r)}<ellipse cx="-8" cy="8.4" rx={r} ry={r * 1.3} stroke="#A8854F" stroke-width=".55" />{/each}
		<path d="M-8 3.6V5" stroke-width=".9" /><path d="M-12.6 4V8.6q0 1.8 1.4 1.8 1.2 0 1.2-1.2" stroke-width=".7" />
	</g>
{/if}
{#each stack as c, i (i)}{@render crate(c.x, c.y, 7.2, 7, c.held)}{/each}
{#if sc.loading}
	<Folk who="docker" x={d.c - side * (piece ? 7.8 : 4)} pose="carry" flip={!piece} act="mv-heave" holding={load} />
	{#if span >= 3}{@render gull(d.c + side * 5.4, 32, !piece)}{/if}
{:else if !piece || span > 2}
	{@render crate(d.c - side * (piece ? 7.8 : 4.4) - 3, 27.2, 6, 4.8)}
	<Folk who="docker" x={d.c - side * (piece ? 7.8 : 4)} foot={31.4} pose="mug" flip={piece} act="mv-breathe" holding={sandwich} />
	{@render gull(d.c + side * 5.4, 32, !piece)}
{/if}
{#if span === 3}
	<!-- A hand truck, waiting. -->
	<g stroke={INK} stroke-width=".3">
		{@render crate(H - 8, 22.6, 6.4, 8.4)}
		<path d="M{H - 6} 31.6 {H - 1.6} 12.5M{H - 3.2} 13.5h3" stroke="#3B4246" stroke-width=".8" fill="none" />
		<circle cx={H - 4.5} cy="30.2" r="1.8" fill="#3B4246" />
	</g>
{:else if span >= 4}
	<Folk who="tally" x={30.6} pose="write" flip act="mv-shift" holding={board} />
{/if}
{#if piece}{@render crane(H, d.c - (span === 2 ? 1.6 : 3))}{/if}
{#if sc.cat === 'dock'}{@render cat(-H + 8, stack.length ? stack[0].y : 32)}{/if}
