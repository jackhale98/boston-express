<script lang="ts">
	// The mail room: pigeonholes, a sorter who doesn't need to look, a sack for each mail route signed, and the postman
	// with company.
	import { cat, letter, parcel, terrier } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { tubes } from './Showpieces.svelte';

	let { sc, span, piece }: { sc: Scene; span: number; piece: boolean } = $props();
	const INK = '#263238';
	const wide = $derived(span >= 2);
	const S = $derived(span >= 4);
	const cols = $derived(wide ? (piece ? 4 : 6) : 3);
	const rx = $derived(piece ? -8 : wide && !S ? -3.6 : 0);
	const n = (k: number) => Array.from({ length: k }, (_, i) => i);
</script>

{#snippet bundle()}
	<g stroke={INK} stroke-width=".28"><path d="M-3.4 5.4Q-5.4 7-4.6 11H-.8Q-.6 7-1.8 5.4Z" fill="#8A5A3C" /><path d="M-1.8 5.4 1.6 3.4" stroke-width=".6" /><rect x="3" y="4.4" width="4.4" height="3.2" fill="#F7F3E6" /><path d="M3 5.4h4.4M3 6.4h4.4" stroke-width=".2" /><path d="M5.2 4.4v3.2" stroke="#8E2F2A" stroke-width=".5" /></g>
{/snippet}
{#snippet fan()}
	<g stroke={INK} stroke-width=".25"><path d="M4.6 5.6 8 3.8 8.8 5.6 5.4 7.2Z" fill="#F7F3E6" /><path d="M4.4 5 7.4 2.6 8.6 4.2 5.4 6.6Z" fill="#F2D88E" /></g>
{/snippet}

<g transform="translate({rx} 0)" stroke={INK} stroke-width=".3">
	<rect x={-cols * 2.2 - 0.6} y="3" width={cols * 4.4 + 1.2} height="13" fill="#8A5A3C" />
	{#each n(cols * 3) as i (i)}
		{@const x = -cols * 2.2 + (i % cols) * 4.4}
		{@const y = 3.8 + Math.floor(i / cols) * 4}
		<rect {x} {y} width="3.8" height="3.4" fill="#5E3C28" stroke="none" />
		{#if (i * 7) % 5 < 3}<rect x={x + 0.4} y={y + 1.4} width="3" height="2" fill={(i * 7) % 5 === 2 ? '#C9A46E' : '#F7F3E6'} stroke-width=".2" />{/if}
	{/each}
	<rect x={-cols * 2.2 - 1.2} y="16" width={cols * 4.4 + 2.4} height="1.4" fill="#8A5A3C" />
</g>
{#if piece}{@render tubes()}{/if}
<g stroke={INK} stroke-width=".35">
	{#each n(Math.min(sc.mail, wide ? 3 : 2)) as i (i)}
		{@const x = piece ? -17.4 + i * 6.4 : wide ? -14.6 + i * 7 : -7 + i * 7}
		{#if i === 0}{@render letter(x + 1.6, 21.6)}{/if}
		<path d="M{x} 32l-.4-5 1.6-3.4 1.8-.8h1.6l1.8.8 1.6 3.4-.4 5Z" fill="#CDBF9C" /><path d="M{x + 1.4} 23.4q1.6 1 3.2 0" fill="none" stroke-width=".4" />
		<rect x={x + 0.2} y="28" width="5.8" height="1" fill="#8E4A3A" stroke="none" />
	{/each}
</g>
{#if sc.mail === 0}<path d="M-1 31.4h3.4" stroke="#F7F3E6" stroke-width=".8" />{/if}
{#if wide && (!piece || S)}
	{@const x = piece ? 24.6 : S ? 20.4 : 14}
	<Folk who="sorter" {x} pose="reach" flip act="mv-shift" holding={fan} />
	{#if !piece}<g transform="translate({x - 9} 15.4)"><g class="mv-toss">{@render letter(0, 0)}</g></g>{/if}
{/if}
{#if S}
	<Folk who="postie" x={piece ? -26 : -22.6} pose="carry" act="mv-heave" holding={bundle} />
	{@render terrier(piece ? -32.4 : -30)}
	{#if !piece}{@render parcel(26.6, 26, 7.4, 6)}{@render parcel(27.6, 21.4, 5.4, 4.6, '#A8854F')}{@render parcel(28.2, 18.6, 4, 2.8, '#F7F3E6')}{/if}
{/if}
{#if sc.cat === 'mail'}{@render cat(wide ? 11 : 4, 32)}{/if}
