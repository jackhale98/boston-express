<script lang="ts">
	// The cold room. 0: shut, and nothing to keep. 1: ice and a box of fish. 2: more ice, and flowers. 3: a rail of
	// hanging fish, milk. 4: open, stocked to the back, and a lodger nobody ordered.
	import { can, flowers, hung, ice } from './Bits.svelte';
	import { cat, penguin } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { icePlant } from './Showpieces.svelte';

	let { sc, span, piece }: { sc: Scene; span: number; piece: boolean } = $props();
	const INK = '#263238';
	const l = $derived(sc.levels.cold);
	const wide = $derived(span >= 2);
	const H = $derived(9 * span);
	const open = $derived(l >= 4);
	const dx = $derived(piece ? -17 : -8);
	const rail = $derived(!wide ? [6.4] : span >= 4 ? [-32, -27.6, -23.2, -18.8, -14.4, -10.4, 6.4, 10.8, 15.2, 28.4, 32.6] : [-14.4, -10.8, 6.4, 10.4, 14.4]);
</script>

{#snippet block()}
	<!-- A block of ice in the tongs. -->
	<g class="mv-hang" stroke={INK} stroke-width=".3">
		<path d="M4.2 7.8 2.4 10.4 3 12.2M4.2 7.8 6.4 10.4 5.8 12.2" stroke="#3B4246" stroke-width=".7" fill="none" />
		<rect x="2.2" y="10.8" width="4.6" height="4.2" fill="#DDEBEE" /><path d="M3 13.8l1.8-1.8" stroke="#FFFFFF" stroke-width=".5" />
	</g>
{/snippet}
{#snippet tongs()}
	<path d="M4.2 7.8 2.8 10.4 3.8 12.6M4.2 7.8 5.8 10.4 4.8 12.6" stroke="#3B4246" stroke-width=".7" fill="none" />
{/snippet}
{#snippet oil()}
	<g stroke={INK} stroke-width=".28"><path d="M4.6 3.4h2.6l.6 2.8H4Z" fill="#B0453A" /><path d="M7.2 4 9.4 2.6" stroke-width=".5" /></g>
{/snippet}

{#if l >= 3 && !piece}
	<g stroke={INK} stroke-width=".3"><rect x={wide ? -H + 1 : 3.4} y={wide ? 3 : 8.2} width={wide ? 2 * H - 2 : 5.4} height="1.2" fill="#8C9AA2" /></g>
	{#each rail as x (x)}{@render hung(x, wide ? 4.2 : 9.4)}{/each}
{/if}
<g stroke={INK} stroke-width=".35">
	<rect x={dx} y="6" width="11" height="26" fill="#C9D1CF" />
	{#if open}
		<rect x={dx + 1} y="7" width="9" height="25" fill="#33505C" />
		<!-- The shelves inside, and the lamp. -->
		<path d="M{dx + 1} 14.6h9M{dx + 1} 21.4h9" stroke="#8C9AA2" stroke-width=".9" />
		<g stroke-width=".25">
			<rect x={dx + 2} y="11.6" width="3" height="2.6" fill="#F7F3E6" /><rect x={dx + 5.8} y="11" width="3.2" height="3.2" fill="#C9A46E" />
			<circle cx={dx + 3.4} cy="19.5" r="1.4" fill="#B0453A" /><circle cx={dx + 6} cy="19.5" r="1.4" fill="#D49A2A" /><circle cx={dx + 8.4} cy="19.5" r="1.4" fill="#B0453A" />
		</g>
		<rect x={dx + 4.6} y="7" width="1.8" height="1.2" fill="#F2D88E" />
	{:else}
		<rect x={dx + 1} y="7" width="9" height="25" fill="#E6EEEC" /><rect x={dx + 2.4} y="9" width="6.2" height="8" fill="none" stroke="#AEB8B8" stroke-width=".4" />
		<rect x={dx + 8} y="19.5" width="3.6" height="1.2" fill="#3B4246" />
	{/if}
	<rect x={dx - 0.6} y="11" width="2" height="1.4" fill="#3B4246" /><rect x={dx - 0.6} y="25" width="2" height="1.4" fill="#3B4246" />
</g>
{#if open}
	{@render ice(dx + 1.4, 28.3)}{@render ice(dx + 1.8, 24.6)}
	{#if wide}{@render penguin(dx + 7.6, 32)}{:else}{@render ice(dx + 5.6, 28.3)}{/if}
{/if}
{#if piece}
	{@render icePlant()}
{:else if !wide}
	{#if l === 0}<path d="M4 32l.8-3.6h3l.8 3.6Z" fill="#CDBF9C" stroke={INK} stroke-width=".3" />{/if}
	{#if l >= 1}{@render ice(4.4, 28.3)}{/if}
	{#if l === 1 || l === 2}{@render ice(4.4, 24.6)}{/if}
	{#if l >= 2}<g transform="translate(5 {l >= 3 ? 8.4 : 4.7}) scale(.62)">{@render flowers(0)}</g>{/if}
{:else}
	{#if l === 0}
		<path d="M4.6 32l1-3.4h6l1 3.4Z" fill="#CDBF9C" stroke={INK} stroke-width=".3" />
	{:else}
		{@render ice(4, 28.3)}
		{#if l < 2}{@render ice(8.2, 28.3)}{:else}{@render ice(4, 24.6)}<g transform="translate(4.6 4.7) scale(.62)">{@render flowers(0)}</g>{/if}
	{/if}
{/if}
{#if wide && l >= 1 && (!piece || span >= 4)}
	<!-- Fish in a box of ice. -->
	{@const bx = -H + 1}
	<g stroke={INK} stroke-width=".3">
		{#each [1.4, 4.2, 6.8] as x (x)}<path d="M{bx + x - 0.7} 27 {bx + x - 0.3} 24.8 {bx + x - 1.4} 22.4 {bx + x} 23.2 {bx + x + 1.4} 22.4 {bx + x + 0.3} 24.8 {bx + x + 0.7} 27Z" fill="#8C9AA2" />{/each}
		<rect x={bx} y="26" width="8.6" height="6" fill="#D2AE74" /><path d="M{bx} 29h8.6" stroke="#9C7A46" />
	</g>
{/if}
{#if wide && !piece}
	{#if l >= 3}{@render can(span >= 4 ? 27 : 14.6)}{/if}
	<Folk who="iceman" x={span >= 4 ? 19.4 : 14.2} pose="carry" flip act={l ? 'mv-heave' : 'mv-breathe'} holding={l ? block : tongs} />
{/if}
{#if span >= 4}
	{#if l >= 1}<Folk who="fish" x={-22} pose="lean" flip act="mv-shift" />{/if}
	{#if piece}<Folk who="iceman" x={26} pose="reach" flip act="mv-breathe" holding={oil} />{/if}
	{#if l >= 3 && piece}{@render can(30)}{/if}
{/if}
{#if sc.cat === 'cold'}{@render cat(piece ? (span >= 4 ? 31 : -11) : wide ? (span >= 4 ? 30 : -11.4) : 0, 32)}{/if}
