<script lang="ts">
	// The leased line as a signal box: its track diagram on the wall, in the line's colour once one is chosen, a block
	// lit while there is work; below it the frame of levers and the signalman. A lever and a station more for each
	// level; a block bell from 2, a signal from 3, a second track from 4, a clock over it at 5.
	import { clock } from './Bits.svelte';
	import { cat, stove } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { railroad } from './Showpieces.svelte';

	let { sc, span, piece }: { sc: Scene; span: number; piece: boolean } = $props();
	const INK = '#263238';
	// A signal box's levers by their colours: red the stop signals, yellow the distant, black the points, blue the lock.
	const LEVERS = ['#B0453A', '#D49A2A', '#3C6E96', '#B0453A', '#F7F3E6', '#D49A2A'];
	const n = (k: number) => Array.from({ length: Math.max(0, k) }, (_, i) => i);
	const l = $derived(sc.levels.charters);
	const wide = $derived(span >= 2);
	const S = $derived(span >= 4);
	const c = $derived(l && sc.line ? sc.line : '#7C8A88');
	const two = $derived(l >= 4 && !piece);
	const bw = $derived(wide ? (l >= 4 ? 22 : 18.4) : 17.2);
	const by = $derived(two ? 5.6 : 8.6);
	const run = $derived(bw - 3.4);
	/** Raised where somebody stands under it. */
	const up = $derived(piece ? -5.6 : wide ? (two ? -4.4 : -5.4) : 0);
</script>

{#snippet notes()}
	<g stroke={INK} stroke-width=".25"><rect x="3.4" y="5" width="3.6" height="3.4" fill="#F7F3E6" /><path d="M4 6h2.2M4 7h1.6" stroke-width=".2" /></g>
{/snippet}

{#if l >= 5 && !piece}
	{#if wide}
		{@render clock(-14.4, 4.4, 2.6, 10, 10, '#D9B66A')}
	{:else}
		<path d="M-5.6 4.8C-4.4 4.4-3.8 2 0 .8 3.8 2 4.4 4.4 5.6 4.8Z" fill="#D9B66A" stroke={INK} stroke-width=".3" />
		{@render clock(0, 3.4, 2, 10, 10, '#5E3C28')}
	{/if}
{/if}
<g transform="translate({wide && !piece ? 1.4 : 0} {up})" stroke={INK} stroke-width=".3">
	<rect x={-bw / 2} y={by} width={bw} height={16.2 - by} fill="#33403F" />
	<path d="M{-run / 2} 12.4h{run}" stroke={c} stroke-width="1.5" stroke-linecap="round" stroke-dasharray={l ? undefined : '1 2.4'} />
	{#if two}
		<!-- The second track, and the crossover between them. -->
		<path d="M{-run / 2} 8.4h{run}M-2.6 8.4 1.8 12.4" stroke={c} stroke-width="1.5" stroke-linecap="round" fill="none" />
		{#each n(l + 1) as i (i)}<circle cx={-run / 2 + (i * run) / l} cy="8.4" r=".95" fill="#F7F3E6" stroke="none" />{/each}
	{/if}
	{#if l}{#each n(l + 1) as i (i)}<circle cx={-run / 2 + (i * run) / l} cy="12.4" r=".95" fill="#F7F3E6" stroke="none" />{/each}{/if}
	{#if sc.wire}<g class="mv-call"><rect x="-1.6" y="14.3" width="3.2" height="1.1" fill="#F2C14E" stroke="none" /></g>{/if}
	<rect x={-bw / 2 - 0.8} y={by - 0.8} width={bw + 1.6} height="1" fill={l >= 5 ? '#D9B66A' : '#5E3C28'} />
	<rect x={-bw / 2 - 0.8} y="16" width={bw + 1.6} height="1" fill={l >= 5 ? '#D9B66A' : '#5E3C28'} />
</g>
{#if S}
	<!-- The box's own window; with work on the line, a train goes by it. -->
	<g stroke={INK} stroke-width=".35">
		<rect x="-34.6" y="2.6" width="16" height="9.6" fill="#F3F4EC" /><rect class="g" x="-33.6" y="3.6" width="14" height="7.6" stroke="none" />
		<path d="M-33.6 9.8h14" stroke="#5E3C28" stroke-width=".5" />
		{#if sc.wire}
			<g class="mv-pass" stroke-width=".25"><rect x="-30.4" y="6.2" width="7.6" height="3" fill={c} /><rect x="-30.7" y="5.7" width="8.2" height=".8" fill="#5E3C28" /><path d="M-29.6 7.6h1.4M-27.5 7.6h1.4M-25.4 7.6h1.4" stroke="#F2D88E" stroke-width="1.1" /><circle cx="-29" cy="9.4" r=".5" fill={INK} /><circle cx="-24.2" cy="9.4" r=".5" fill={INK} /></g>
		{/if}
		<path d="M-26.6 3.6v7.6" stroke="#F3F4EC" stroke-width=".7" /><rect x="-35.6" y="12.2" width="18" height="1" fill="#F3F4EC" />
	</g>
{/if}
{#if piece}
	{#if sc.wire}<g class="mv-breathe">{@render railroad(c)}</g>{:else}{@render railroad(c)}{/if}
	{#if S}
		<Folk who="signalman" x={-25.4} pose="hip" act="mv-breathe" />
		<Folk who="boy" x={25} size={0.8} pose="reach" flip act="mv-hop" />
	{/if}
{:else}
	<!-- The levers: every other one pulled; slots where the rest will go. -->
	{#each n(l + 1) as i (i)}
		{@const x = -6.6 + i * 2.7}
		{@const lean = i % 2 ? 0.9 : 0}
		{@const y = i % 2 ? 21 : 19.2}
		<!-- The first is in the signalman's hand while there is work on the line, and goes as he heaves. -->
		<g transform="translate({x} 27.6)"><g class={i === 0 && wide && sc.wire ? 'mv-lever' : undefined} style:--by={1.4}>
			<path d="M0 0L{lean} {y - 26.2}" stroke={INK} stroke-width="1.1" stroke-linecap="round" />
			<rect x={lean - 0.75} y={y - 27.6} width="1.5" height="2.8" fill={LEVERS[i]} stroke={INK} stroke-width=".25" />
		</g></g>
	{/each}
	<g stroke={INK} stroke-width=".35">
		<rect x="-8.4" y="27.4" width="16.8" height="1.6" fill="#8A5A3C" /><rect x="-8" y="29" width="16" height="3" fill="#5E3C28" />
		{#each n(6) as i (i)}{#if i > l}<rect x={-7.3 + i * 2.7} y="27.7" width="1.4" height=".8" fill="#263238" stroke="none" />{/if}{/each}
	</g>
	{#if wide && l >= 2}
		<!-- The block bell. -->
		<g stroke={INK} stroke-width=".3">
			<rect x="9.4" y="27" width="6" height="5" fill="#8A5A3C" /><g class={sc.wire ? 'mv-ring' : undefined}><path d="M9.9 27c0-3.2.9-4.4 2.5-4.4s2.5 1.2 2.5 4.4Z" fill="#D9B66A" /><circle cx="12.4" cy="22.1" r=".7" fill="#D9B66A" /></g>
		</g>
	{/if}
	{#if wide && l >= 3}
		<!-- A signal: its arm drops while there is work on the line. -->
		<g stroke={INK} stroke-width=".3">
			<rect x="16" y="13.4" width="1.1" height="18.6" fill="#F7F3E6" /><rect x="15.2" y="30.4" width="2.7" height="1.6" fill="#3B4246" />
			<path d={sc.wire ? 'M16.5 14.8 12.8 17.8 13.9 19.3 16.9 16.6Z' : 'M16.9 14.6H12.2V16.6H16.9Z'} fill="#B0453A" /><circle cx="16.5" cy="13" r="1" fill="#D9B66A" />
		</g>
	{/if}
	{#if wide}<Folk who="signalman" x={-12} pose={sc.wire ? 'reach' : 'hip'} act={sc.wire ? 'mv-heave' : 'mv-breathe'} />{/if}
	{#if S}
		<Folk who="boy" x={-26.6} size={0.8} pose="write" act="mv-shift" holding={notes} />
		{@render stove(28.6)}
	{/if}
{/if}
{#if sc.cat === 'line'}{@render cat(S ? (piece ? 32 : 22) : wide ? 2 : 0, 32)}{/if}
