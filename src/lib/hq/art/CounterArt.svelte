<script lang="ts">
	// The front counter: customers in line from the left, one for each few jobs on offer, the clerk among the
	// pigeonholes to the right. With nobody waiting he nods off. Drawn the same in any bay; a wide one shows more of it.
	import { clock, pendant, sash } from './Bits.svelte';
	import { cat, customer, fern, line, parcel, queueOn } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { marble } from './Showpieces.svelte';

	let { sc, ny, piece }: { sc: Scene; ny: boolean; piece: boolean } = $props();
	const INK = '#263238';
	const n = (k: number) => Array.from({ length: k }, (_, i) => i);
</script>

{@render sash(-34, 4, ny)}
<!-- The sailing poster, and the regulator clock. -->
<g stroke={INK} stroke-width=".3">
	<rect x="-20.4" y="2.8" width="8" height="10.4" fill="#F7F3E6" />
	<rect x="-19.8" y="3.4" width="6.8" height="5.6" fill="#9FB7BA" stroke="none" />
	<path d="M-19.4 8h1.2V6.2h1.4v-1h1v1h.8V8h2.2V9h-6.6Z" fill="#8E2F2A" stroke-width=".18" />
	<path d="M-19.6 10.4h6.4M-19 11.8h5.2" stroke-width=".6" />
</g>
{@render clock(-8.9, 5.8, 2.7, 10, 10)}
<g transform="translate(-8.9 8.6)" stroke={INK} stroke-width=".28">
	<path d="M-1.7-.4h3.4v4.6l-1.7 1.4-1.7-1.4Z" fill="#8A5A3C" />
	<g class="mv-pendulum"><path d="M0 0V3" stroke="#D9B66A" stroke-width=".35" /><circle cy="3.2" r=".75" fill="#D9B66A" /></g>
</g>
{@render pendant(-2.6)}
{#if piece}
	{@render marble(sc.queue > 0)}
	{#if sc.cat === 'counter'}{@render cat(29, 21.8)}{/if}
{:else}
	<g stroke={INK} stroke-width=".3">
		<rect x="1" y="2.6" width="30" height="13.4" fill="#5E3C28" />
		{#each n(12) as i (i)}<rect x={2 + (i % 6) * 4.8} y={3.6 + Math.floor(i / 6) * 6} width="4" height="5.2" fill="#3E2A1E" stroke="none" />{/each}
	</g>
	{@render parcel(2.4, 6.2, 3.2, 2.6)}{@render parcel(7.2, 5.4, 2.4, 3.4, '#F7F3E6')}{@render parcel(12, 6.6, 3.2, 2.2, '#B0633F')}
	{@render parcel(21.6, 5, 2.8, 3.8)}{@render parcel(26.4, 6.4, 3, 2.4, '#F7F3E6')}{@render parcel(2.6, 11.6, 2.2, 3.2, '#8C9AA2')}
	{@render parcel(16.8, 12, 3, 2.8)}{@render parcel(21.4, 12.4, 3.4, 2.4, '#D49A2A')}{@render parcel(26.6, 11.2, 2.4, 3.6)}
	{#if sc.queue}
		<Folk who="clerk" x={13.4} foot={32.4} pose="write" flip size={1.12} act="mv-breathe" />
	{:else}
		<Folk who="clerk" x={13.4} foot={31} pose="doze" flip size={1.12} act="mv-breathe" />
	{/if}
	<!-- The counter: ledger, bell, the parcel scale. -->
	<g stroke={INK} stroke-width=".35">
		<rect x="2" y="23" width="36" height="1.7" fill="#A8774F" />
		<rect x="3" y="24.7" width="34" height="7.3" fill="#8A5A3C" />
		{#each n(4) as i (i)}<rect x={4 + i * 8.3} y="25.9" width="7.2" height="4.8" fill="#5E3C28" stroke="none" />{/each}
		<path d="M6 23 6.4 21.6 8.8 22 11.2 21.6 11.6 23Z" fill="#F7F3E6" />
		<path d="M3.4 23v-.7q0-1.6 1.2-1.6t1.2 1.6v.7Z" fill="#D9B66A" />
		{#if sc.queue}<path class="mv-ding" stroke="#8A6A2C" fill="none" stroke-width=".35" d="M2.4 20.4 1.6 19.6M4.6 19.8V18.6M6.8 20.4 7.6 19.6" />{/if}
	</g>
	<g stroke={INK} stroke-width=".3" transform="translate(-1.2 0)">
		<rect x="29.6" y="21.6" width="7.4" height="1.4" fill="#3B4246" /><rect x="32.8" y="17.6" width="1" height="4" fill="#3B4246" />
		<circle cx="33.3" cy="16" r="2.5" fill="#F7F3E6" stroke="#8A6A2C" stroke-width=".7" /><path class={sc.queue ? 'mv-needle' : undefined} d="M33.3 16V14.2" stroke="#B0453A" stroke-width=".4" />
	</g>
	{#if sc.cat === 'counter'}{@render cat(21.4, 23)}{/if}
{/if}
{#each line(queueOn(sc.day, sc.queue)).reverse() as c (c.who)}{@render customer(c.who, c.x)}{/each}
{@render fern(-33)}
