<script lang="ts">
	// The dispatcher's chart of the lines, a tag pinned for each rule in force; the dispatcher on the telephone and the
	// plotter keeping the chart. While work is under way the other telephone rings.
	import { sash } from './Bits.svelte';
	import { cat, fern, stool } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { clocks } from './Showpieces.svelte';

	let { sc, span, ny, piece }: { sc: Scene; span: number; ny: boolean; piece: boolean } = $props();
	const INK = '#263238';
	const wide = $derived(span >= 2);
	const S = $derived(span >= 4);
	const w = $derived(piece ? 13 : wide ? 24 : 15);
	const cx = $derived(piece ? -11 : wide ? 1.4 : 0);
	const dx = $derived(piece ? -7 : 0);
</script>

{#snippet phone()}
	<!-- A candlestick telephone, the receiver at the ear. -->
	<g stroke={INK} stroke-width=".28">
		<path d="M3.8 7.4V2.4" stroke-width="1" /><path d="M3 7.2h2.2v.9H3Z" fill="#3B4246" /><path d="M3 1.6 3.4 2.9 4.6 2.6 4.4 1.3Z" fill="#3B4246" />
		<path d="M-1.5-.6.2-.2-.1 1-1.7.8Z" fill="#3B4246" /><path d="M-1.4.8Q-2.4 5.4 2.8 7.4" fill="none" stroke-width=".25" />
	</g>
{/snippet}
{#snippet pointer()}
	<path d="M4.6 3.8 8.4-4.4" stroke={INK} stroke-width=".9" stroke-linecap="round" /><path d="M4.6 3.8 8.4-4.4" stroke="#C9A46E" stroke-width=".5" stroke-linecap="round" />
{/snippet}
{#snippet watch()}
	<path d="M4.9 3.4V5.6" stroke="#D9B66A" stroke-width=".3" /><circle cx="5.2" cy="2" r="1.3" fill="#F7F3E6" stroke="#D9B66A" stroke-width=".5" /><path d="M5.2 2V1.2M5.2 2h.6" stroke={INK} stroke-width=".25" />
{/snippet}
{#snippet set(x: number, rings: boolean)}
	<g class={rings ? 'mv-ring' : undefined} stroke={INK} stroke-width=".3">
		<ellipse cx={x} cy="22.6" rx="1.7" ry=".5" fill="#3B4246" /><path d="M{x} 22.4V18.6" stroke-width=".9" /><path d="M{x - 1.2} 17.4h2.4l-.6 1.4h-1.2Z" fill="#3B4246" /><path d="M{x + 0.4} 19.8h1.4v2" fill="none" stroke-width=".5" />
	</g>
{/snippet}

<g transform="translate({cx} 0)" stroke={INK} stroke-width=".3">
	<rect x={-w / 2} y="2.4" width={w} height="10.6" fill="#F7F3E6" />
	<path d="M{-w / 2 + 1} 5.4h{w - 2}M{-w / 2 + 1} 8h{w - 2}M{-w / 2 + 1} 10.6h{w - 2}" stroke="#C9BFAD" stroke-width=".25" />
	<path d="M{-w / 2 + 1.5} 11 {-w / 6} 7.6 {w / 6} 7.6 {w / 2 - 1.5} 4" stroke="#B0453A" stroke-width=".8" fill="none" />
	<path d="M{-w / 2 + 2} 4 {-w / 6} 5.8 {w / 8} 11 {w / 2 - 1.5} 11.8" stroke="#3C6E96" stroke-width=".8" fill="none" />
	{#each sc.rules as on, i (i)}
		{#if on}<g class="mv-hang"><path d="M{-w / 2 + 1.4 + i * 3.4} 13.6 {-w / 2 + 2.7 + i * 3.4} 12.6 {-w / 2 + 4 + i * 3.4} 13.6V16.4H{-w / 2 + 1.4 + i * 3.4}Z" fill="#F2D88E" /><path d="M{-w / 2 + 2 + i * 3.4} 14.6h1.4M{-w / 2 + 2 + i * 3.4} 15.4h1" stroke-width=".22" /></g>{/if}
	{/each}
	<rect x={-w / 2 - 0.6} y="1.6" width={w + 1.2} height="1" fill="#5E3C28" />
</g>
{#if piece}{@render clocks(6.8)}{/if}
{#if S && !piece}{@render sash(-34, 3, ny)}{@render fern(-31)}{/if}
{#if wide && (!piece || S)}
	{@render stool(dx - 13.4)}
	<Folk who="dispatcher" x={dx - 13.2} foot={31.4} pose="mug" act="mv-breathe" holding={phone} />
{/if}
<g transform="translate({dx} 0)" stroke={INK} stroke-width=".35">
	<rect x="-8.5" y="23" width="13" height="1.4" fill="#8A5A3C" /><rect x="-8" y="24.4" width="5" height="7.6" fill="#8A5A3C" /><rect x="3" y="24.4" width="1.2" height="7.6" fill="#5E3C28" />
	<path d="M-7.6 26.8h4.2M-7.6 29.2h4.2" stroke-width=".25" /><circle cx="-5.5" cy="25.7" r=".4" fill="#D9B66A" stroke-width=".18" /><circle cx="-5.5" cy="28" r=".4" fill="#D9B66A" stroke-width=".18" />
	<path d="M-6 23l.5-1h3.6l.5 1Z" fill="#F7F3E6" stroke-width=".25" />
</g>
{@render set(dx + 1.6, sc.wire)}
{#if piece}
	{#if S}<Folk who="plotter" x={25} pose="hoist" flip act="mv-shift" holding={watch} />{:else if wide}<Folk who="dispatcher" x={2} foot={31.4} size={0.8} pose="sit" flip act="mv-breathe" />{/if}
{:else}
	<Folk who="plotter" x={wide ? 13.6 : 6.6} size={wide ? 1 : 0.9} pose="hoist" flip act="mv-shift" holding={pointer} />
{/if}
{#if S && !piece}
	<!-- Every train there has ever been, filed. -->
	<g stroke={INK} stroke-width=".32"><rect x="23.4" y="15.4" width="8.6" height="16.6" fill="#8A6A44" />{#each [16.4, 20.2, 27.8] as y (y)}<rect x="24.2" {y} width="7" height="3.2" fill="#A8774F" /><path d="M26.8 {y + 1.6}h1.8" stroke="#D9B66A" stroke-width=".6" />{/each}<path d="M24.8 23.4 25.6 21.6 27 23 28 21.4 29.4 23.4 30.4 22.2 30.6 24Z" fill="#F7F3E6" stroke-width=".22" /><rect x="22.4" y="24" width="8.2" height="3.2" fill="#A8774F" /><path d="M25.6 25.6h1.8" stroke="#D9B66A" stroke-width=".6" /></g>
{/if}
{#if sc.cat === 'dispatcher'}{@render cat(S ? (piece ? 14 : 27.4) : wide ? 9 : -1, S && !piece ? 15.4 : 32)}{/if}
