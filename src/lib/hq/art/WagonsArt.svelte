<script lang="ts">
	// The wagon yard. 0: a handcart. 1: a wagon. 2: two. 3: a horse to them, and somebody with an apple. 4: a motor van.
	// Someone is aboard or carrying while work is under way.
	import { crate, handcart, horse, van, wagon } from './Bits.svelte';
	import { cat, hen } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { paradePair } from './Showpieces.svelte';

	let { sc, span, piece }: { sc: Scene; span: number; piece: boolean } = $props();
	const INK = '#263238';
	const l = $derived(sc.levels.wagons);
	const S = $derived(span >= 4);
	const H = $derived(9 * span);
	const roomy = $derived(span >= 3);
</script>

{#snippet load()}{@render crate(2.6, 4, 6, 5)}{/snippet}
{#snippet apple()}<circle cx="6.2" cy="3.6" r="1" fill="#B0453A" stroke={INK} stroke-width=".25" /><path d="M6.2 2.7 6.6 1.9" stroke={INK} stroke-width=".3" />{/snippet}
{#snippet oncat(x: number, y = 14.2)}
	<!-- On a wagon's roof, in the sun. -->
	{#if sc.cat === 'wagons'}<g transform="translate({x} {y}) scale(.8)">{@render cat(0, 0)}</g>{/if}
{/snippet}

{#if S}
	<!-- Tack on the wall, hay under it, a hen who lives here. -->
	<g fill="none" stroke={INK} stroke-width=".35">
		{#each l === 4 && !piece ? [-32, -27.4] : [-32, -27.4, -22.8] as x (x)}
			<path d="M{x - 1.5} 7.4Q{x - 2} 4 {x} 4T{x + 1.5} 7.4" stroke-width="1.3" /><path d="M{x - 1.5} 7.4Q{x - 2} 4 {x} 4T{x + 1.5} 7.4" stroke="#8C9AA2" stroke-width=".7" />
		{/each}
		<path d="M-16.6 3.4V4.4M-19 6.4Q-16.6 2.4-14.2 6.4-13.6 10-16.6 11.6-19.6 10-19 6.4Z" stroke="#5E3C28" stroke-width="1" />
		<path d="M28.6 5.4h4.8" stroke="#5E3C28" stroke-width=".8" /><path d="M30.2 5.4 30 7.4H32.4L32.2 5.4ZM29.8 7.4H32.6L32.9 11.4H29.5Z" fill="#E3CB98" /><path d="M30.4 11.4 31.2 7.8 32 11.4" stroke="#D49A2A" stroke-width=".5" />
	</g>
	{#if l <= 1 && !piece}
		<g stroke={INK} stroke-width=".32"><rect x="-34.6" y="25.6" width="10" height="6.4" fill="#D9B66A" /><path d="M-32 25.6v6.4M-27.2 25.6v6.4" stroke="#8A5A28" stroke-width=".5" /><path d="M-34 27.4l1.4.4M-30.6 28.8l2 .4M-26.4 27l1.2.6M-30 26.6l1.6.3M-33.6 30.4l1.2.2M-29.8 31l1.8-.4" stroke="#8A6A2C" stroke-width=".3" /></g>
	{/if}
{/if}
{#if piece}
	{@render paradePair(H, sc.wire)}
	{@render oncat(H >= 27 ? -6.6 : -13.2)}
	{#if S}<Folk who="groom" x={32} size={0.88} pose="reach" flip act="mv-shift" holding={apple} />{/if}
{:else if l === 0}
	{@render handcart(-9)}
	<Folk who="carter" x={12.8} pose={sc.wire ? 'lean' : 'hip'} flip act={sc.wire ? 'mv-heave' : 'mv-breathe'} />
	{@render oncat(S ? -29.8 : -12, S ? 25.6 : 32)}
{:else if l === 1}
	{@render wagon(-10)}
	{@render oncat(-5.4)}
	<Folk who="carter" x={13.4} pose={sc.wire ? 'carry' : 'hip'} flip act="mv-breathe" holding={sc.wire ? load : undefined} />
{:else if l === 2}
	{@render wagon(roomy ? -22 : -17.6, false, roomy)}
	{@render wagon(roomy ? -4 : -1, sc.wire && !roomy)}
	{@render oncat(roomy ? -17.4 : -13)}
	{#if roomy}<Folk who="carter" x={19.6} pose={sc.wire ? 'carry' : 'hip'} flip act="mv-breathe" holding={sc.wire ? load : undefined} />{/if}
{:else if l === 3}
	{#if roomy}
		{@render wagon(-26.4, false, false)}
		{@render horse(6.8)}
		{@render wagon(-9.6, sc.wire)}
		{@render oncat(-21.8)}
		{#if S}<Folk who="groom" x={31.6} size={0.88} pose="reach" flip act="mv-shift" holding={apple} />{/if}
	{:else}
		<g transform="translate(0 6.4) scale(.8)">
			{@render wagon(-22.4, false, false)}
			{@render horse(4.6)}
			{@render wagon(-10.6, sc.wire)}
			{@render oncat(-17.8)}
		</g>
	{/if}
{:else}
	<g transform={roomy ? undefined : 'translate(0 8) scale(.75)'}>
		{@render van(S ? 10.4 : roomy ? 3.6 : 0.8, sc.wire)}
		{@render horse(S ? -20.4 : roomy ? -15 : -13)}
		{@render wagon(S ? -34 : roomy ? -26.6 : -23.8, sc.wire)}
		{@render oncat(S ? -29.8 : roomy ? -22 : -19.2)}
	</g>
	{#if S}<Folk who="groom" x={5.6} size={0.88} pose="reach" flip act="mv-shift" holding={apple} />{/if}
{/if}
{#if S && (l < 4 || piece)}{@render hen(piece ? -31 : l <= 1 ? 27 : l === 2 ? 28 : -31)}{/if}
