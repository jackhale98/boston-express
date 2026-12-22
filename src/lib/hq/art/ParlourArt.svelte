<script lang="ts">
	// The parlour: a client in the armchair when one has work waiting, and tea brought. With nobody to receive, the chair is
	// empty, unless the cat has it.
	import { frame } from './Bits.svelte';
	import { cat, fern, stool } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { piano } from './Showpieces.svelte';

	let { sc, span, piece }: { sc: Scene; span: number; piece: boolean } = $props();
	const INK = '#263238';
	const wide = $derived(span >= 2);
	const S = $derived(span >= 4);
	const H = $derived(9 * span);
	const cx = $derived(piece ? (S ? -18.6 : -7.8) : 0);
	const client = $derived(sc.day % 2 ? 'dowager' : 'client');
</script>

{#snippet cup()}
	<g stroke={INK} stroke-width=".28"><path d="M3.4 2.6h2.4l-.4 1.8H3.8Z" fill="#F7F3E6" /><path d="M5.8 3q.8 0 .5.9" fill="none" /><path class="mv-steam" d="M4.6 1.9q.7-.8.1-1.6" fill="none" stroke="#8C9AA2" stroke-width=".45" /></g>
{/snippet}
{#snippet pot()}
	<g stroke={INK} stroke-width=".28"><path d="M4.8 4.2Q4.6 2 6.6 2T8.6 4.2Q8 5.8 6.6 5.8T4.8 4.2Z" fill="#D9B66A" /><path d="M8.4 3.6 10.2 2.6" stroke-width=".6" /><circle cx="6.6" cy="1.7" r=".4" fill="#D9B66A" /></g>
{/snippet}
{#snippet tray()}
	<g stroke={INK} stroke-width=".28"><path d="M2.8 7H9.2" stroke-width=".8" /><path d="M4 6.6V4.6h2.6v2Z" fill="#D9B66A" /><path d="M7.2 6.6V5.4h1.2v1.2Z" fill="#F7F3E6" /></g>
{/snippet}

{#if S && !piece}
	<!-- The fire, and the founder over it, who would like to know who has been moving the clock. -->
	<g stroke={INK} stroke-width=".32">
		<rect x="-32.6" y="19" width="14" height="13" fill="#E6EEEC" /><rect x="-33.4" y="17.6" width="15.6" height="1.6" fill="#F7F3E6" /><path d="M-29.6 32V25.4Q-25.6 21.4-21.6 25.4V32Z" fill="#2B2321" />
		<g class="mv-fire" stroke="none"><path d="M-28 32Q-28.8 28.4-26.6 26 -25.6 28.2-24.4 26.8-22.6 29.4-23.2 32Z" fill="#D49A2A" /><path d="M-26.8 32q0-2 1.2-3.2 1.4 1.2 1.2 3.2Z" fill="#F2D88E" /></g>
		<rect x="-30.4" y="3" width="9.6" height="12" fill="#D9B66A" /><rect x="-29.4" y="4" width="7.6" height="10" fill="#4A3528" />
		<path d="M-28.8 14Q-28.4 10.8-25.6 10.8T-22.4 14Z" fill="#33403F" /><ellipse cx="-25.6" cy="8.6" rx="1.9" ry="2.3" fill="#EBC09A" /><path d="M-27.6 8Q-27.8 5.6-25.6 5.6T-23.6 8L-24.2 7.2H-27Z" fill="#C9C4B6" /><path d="M-27.2 9.8Q-25.6 8.8-24 9.8-24.6 11.4-25.6 10.4-26.6 11.4-27.2 9.8Z" fill="#C9C4B6" stroke-width=".18" />
		<g class="mv-look"><circle cx="-26.5" cy="8.4" r=".3" fill={INK} stroke="none" /><circle cx="-25" cy="8.4" r=".3" fill={INK} stroke="none" /></g>
		<path d="M-32.4 17.6V15.4l1-1 1 1v2.2ZM-20 17.6V15.8h.9v1.8Z" fill="#D9B66A" />
	</g>
{:else if S || (wide && !piece)}
	{@render frame(-H + (S ? 1.4 : 3), 4, 9, 7)}
	<path d="M{-H + (S ? 2.6 : 4.2)} 9.4q1.6-3 3-.8t3.4-1.8" fill="none" stroke="#4E7A52" stroke-width=".6" />
{/if}
{#if S && !piece}
	<!-- A gramophone, for between clients. -->
	<g transform="translate(1.4 0)" stroke={INK} stroke-width=".32"><rect x="22" y="23.4" width="6.4" height="3" fill="#8A5A3C" /><path d="M22.8 26.4 22.2 32M27.6 26.4 28.2 32" stroke="#5E3C28" stroke-width=".9" /><path d="M23 23.4h4.6" stroke-width=".9" /><path d="M26.6 23Q27.4 18.6 24.6 17.2L20.8 20Q18.4 14.6 22.4 11.8 28.8 12 28 18.8 27.8 21 27.2 23Z" fill="#D9B66A" /><ellipse cx="21.8" cy="16" rx="1.6" ry="4.2" fill="#8E2F2A" transform="rotate(14 21.8 16)" /></g>
{/if}
<g transform="translate({cx} 0)" stroke={INK} stroke-width=".35">
	<rect x="-8" y="31" width={piece ? 33 : 16} height="1" fill="#8E4A3A" />
	<!-- The armchair's back and seat; its near arm goes over whoever is in it. -->
	<path d="M-8.4 28.4V17.6Q-8.4 15.8-6.6 15.8T-4.8 17.6V25H1V28.4Z" fill="#2E4A3A" /><path d="M-7.4 26V18.4" stroke="#4E7A56" stroke-width=".4" />
	<path d="M-7.4 29.6V31.2M0 29.6V31.2" stroke="#5E3C28" stroke-width=".9" />
	{#if !piece}
		<rect x="3.6" y="24.6" width="6" height="1" fill="#8A5A3C" /><rect x="6.2" y="25.6" width=".9" height="5.8" fill="#5E3C28" /><path d="M4.6 31.4h4" stroke-width=".7" />
		{#if !sc.waiting || !wide}<ellipse cx="5.4" cy="23.6" rx="1.1" ry="1" fill="#D9B66A" />{/if}<rect x="7.4" y="23.4" width="1.2" height="1.2" fill="#F7F3E6" />
	{/if}
</g>
{#if sc.waiting}<Folk who={client} x={cx - 3} foot={30.6} pose="mug" act="mv-breathe" holding={cup} />{:else if sc.cat === 'parlour'}<g transform="translate({cx - 1.8} 23.7) scale(.66)">{@render cat(0, 0)}</g>{/if}
<path d="M{cx - 6.4} 28.6V24.4Q{cx - 6.4} 23.2 {cx - 5} 23.2H{cx + 0.2}Q{cx + 1.4} 23.2 {cx + 1.4} 24.4V28.6Z" fill="#3B5E4A" stroke={INK} stroke-width=".35" /><rect x={cx - 8.6} y="28.2" width="10.4" height="1.5" fill="#243C2F" stroke={INK} stroke-width=".35" />
{#if piece}
	{#if S}
		{@render stool(-7.8)}
		<Folk who="pianist" x={-7.6} foot={31.4} pose={sc.waiting ? 'tap' : 'sit'} act={sc.waiting ? 'mv-code' : 'mv-breathe'} />
		{#if sc.waiting}
			<g stroke={INK} stroke-width=".35" fill={INK}><g class="mv-z1"><circle cx="-6" cy="8" r=".7" /><path d="M-5.4 8V5l1.4.6" fill="none" /></g><g class="mv-z2"><circle cx="-2" cy="6" r=".7" /><path d="M-1.4 6V3l1.4.6" fill="none" /></g></g>
			<Folk who="maid" x={25.6} pose="carry" flip act="mv-shift" holding={tray} />
		{/if}
	{/if}
	{@render piano(6)}
{:else if wide && sc.waiting}
	<Folk who="maid" x={S ? 14.4 : 13.8} pose="reach" flip act="mv-shift" holding={pot} />
{/if}
{#if wide && (S || (!piece && !sc.waiting))}{@render fern(H - 4.6)}{/if}
{#if sc.cat === 'parlour' && sc.waiting}{@render cat(S ? (piece ? 6 : -12.6) : wide ? (piece ? 6 : 5) : 3, 32)}{/if}
