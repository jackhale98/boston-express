<script lang="ts">
	// The porters' room: a locker and a porter more for each level. In the order they are taken on: one asleep and one
	// at tea on the bench, one fighting a trunk, one at the paper, one with three on her head, one sweeping up. Work
	// comes first: with something being loaded, the trolley goes out.
	import { clock, crate, locker, sash, trolley, trunk } from './Bits.svelte';
	import { cat, dog, parcel, porter, stove } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { billiards } from './Showpieces.svelte';

	let { sc, span, ny, piece }: { sc: Scene; span: number; ny: boolean; piece: boolean } = $props();
	const INK = '#263238';
	const l = $derived(sc.levels.porters);
	const out = $derived(sc.loading);
	const n = (k: number) => Array.from({ length: k }, (_, i) => i);
	/** Where things stand, by the room's width: lockers, the bench, each porter's place, the stove, the trolley. */
	const plan = $derived(
		span >= 4
			? { lw: 4.2, left: -35.6, top: 8.6, bench: [-34.4, 28.4], at: [-30.2, -21.8, 7.6, -12.6, 23.4, 29.6], stove: piece ? 60 : 0.6, sash: piece ? -8.6 : 9, trolley: piece ? -9 : 11.4 }
			: span >= 2
				? { lw: 3.1, left: -17.6, top: 8.6, bench: piece ? [-17.8, 9.6] : [-17.8, 23.2], at: piece ? [-14.8, 0, 0, 0, 0, -26] : [-15, -7.8, 10.6, 0.8, 34, -26], stove: piece ? 34 : 30.4, sash: -34, trolley: piece ? -12 : 13.6 }
				: { lw: 2.8, left: -8.4, top: 10, bench: [-8.6, 16], at: [-5.6, 2, 13, 0, 0, 0], stove: 0, sash: 0, trolley: -2.6 }
	);
	/** The porters there is room for: two in a narrow room, those not at the table once there is one. */
	const seen = $derived(span < 2 ? [0, 1] : piece ? (span >= 4 ? [0, 1, 3] : [0, 5]) : [0, 1, 2, 3, 4, 5]);
	/** Who takes the trolley out: the one at the trunk, or whoever is nearest it. */
	const up = $derived(span < 2 ? -1 : piece ? (span >= 4 ? 3 : 0) : 2);
</script>

{#if span >= 2}{@render sash(plan.sash, 4, ny)}{/if}
<!-- The rail the lockers go up under, with a peg for each cap to come. The fourth is left open: a likeness, braces. -->
<g stroke={INK} stroke-width=".3">
	<rect x={plan.left - 0.4} y={plan.top - 1.4} width={plan.lw * 6 + 0.8} height="1.4" fill="#5E3C28" />
	{#each n(6) as i (i)}{#if i >= l}<rect x={plan.left + (i + 0.5) * plan.lw - 0.3} y={plan.top} width=".6" height="1.5" fill="#D9B66A" />{/if}{/each}
</g>
{#each n(l) as i (i)}
	{#if i === 3 && span >= 2}
		{@const x = plan.left + 3 * plan.lw}
		<g stroke={INK} stroke-width=".3">
			<rect {x} y={plan.top} width={plan.lw} height={31 - plan.top} fill="#4A3528" />
			<rect x={x + plan.lw / 2 - 1} y="10" width="2" height="2.6" fill="#F7F3E6" /><circle cx={x + plan.lw / 2} cy="11.2" r=".5" fill="#C98F63" stroke="none" />
			<path d="M{x + plan.lw / 2 - 0.7} 14.4v5M{x + plan.lw / 2 + 0.7} 14.4v5" stroke="#B0453A" stroke-width=".5" />
		</g>
	{:else}
		{@render locker(plan.left + i * plan.lw, plan.top, plan.lw)}
	{/if}
{/each}
{#if span >= 2}
	{#if sc.cat === 'porters'}
		{@render cat(plan.left + 6.4, plan.top - 1.4)}
	{:else}
		{@render trunk(plan.left + 1, plan.top - 5.2, 6, 3.8, '#8E4A3A')}{@render parcel(plan.left + 8.4, plan.top - 3.8, 4, 2.4)}
	{/if}
{/if}
{#if l >= 6}
	<!-- Six: a gilt line, and the porters' clock over them. -->
	<path d="M{plan.left} {plan.top - 0.7}h{plan.lw * 6}" stroke="#D9B66A" stroke-width=".6" />
	{#if span >= 2}
		<path d="M{plan.left + plan.lw * 4.9 - 4} {plan.top - 1.4}q2-.4 4-5.6 2 5.2 4 5.6Z" fill="#5E3C28" stroke={INK} stroke-width=".3" />
		{@render clock(plan.left + plan.lw * 4.9, plan.top - 4, 2.6, 7, 0, '#D9B66A')}
	{/if}
{/if}
{#if span >= 2}
	{@render stove(plan.stove)}
	{#if !piece}
		<!-- Socks drying over the stove. -->
		{@const x = plan.stove}
		<g stroke={INK} stroke-width=".32">
			<path d="M{x - 13} 6.6Q{x - 7.4} 8 {x - 1} 6.2" fill="none" stroke-width=".25" />
			<path d="M{x - 11} 7.1h1.8v3l1.4.9q.4.9-.8.9l-2.4-.8Z" fill="#B0453A" /><path d="M{x - 7.2} 7.2h1.8v3l1.4.9q.4.9-.8.9l-2.4-.8Z" fill="#F7F3E6" />
		</g>
	{/if}
{/if}
<g stroke={INK} stroke-width=".3">
	<rect x={plan.bench[0]} y="27.4" width={plan.bench[1]} height="1.4" fill="#8A5A3C" />
	<rect x={plan.bench[0] + 1} y="28.8" width="1.2" height="3.2" fill="#5E3C28" /><rect x={plan.bench[0] + plan.bench[1] - 2.2} y="28.8" width="1.2" height="3.2" fill="#5E3C28" />
</g>
{#each seen as i (i)}{#if !(out && i === up)}{@render porter(i, plan.at[i], l > i)}{/if}{/each}
{#if span >= 2 && !piece}{@render dog(plan.at[0] + 7)}{/if}
{#if piece}{@render billiards(span >= 4 ? 17 : 5.6, span >= 4 ? 1.15 : 1)}{/if}
{#if out}
	<!-- Something is going out: the trolley, loaded, and the porter behind it. -->
	{@const tx = plan.trolley}
	{#if up >= 0 && l > up}<Folk who={piece && span < 4 ? 'strain' : piece ? 'reader' : 'strain'} x={tx - 5.5} pose="reach" act="mv-breathe" />{/if}
	<path d="M{tx + 0.6} 28 {tx + 0.7} 19.4h-1.6" fill="none" stroke={INK} stroke-width=".9" stroke-linecap="round" />
	{@render crate(tx + 1.2, 22.2, 5.4, 5.6)}{@render trunk(tx + 6.8, 24, 4.4, 3.8, '#3C5670')}{@render parcel(tx + 1.8, 19.8, 3.4, 2.4, '#F7F3E6')}
	{@render trolley(tx)}
{/if}
