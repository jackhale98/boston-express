<script lang="ts">
	// The map room: the city on the wall with a pin at each branch, the big table and the mapmaker at it, the surveyor
	// saying where next.
	import { sash } from './Bits.svelte';
	import { cat, stool } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { globe } from './Showpieces.svelte';

	let { sc, span, ny, piece }: { sc: Scene; span: number; ny: boolean; piece: boolean } = $props();
	const INK = '#263238';
	const LINES = ['#B0453A', '#3C6E96', '#2E6A4A', '#D49A2A'];
	const S = $derived(span >= 4);
	const w = $derived(piece ? (S ? 38 : span >= 3 ? 30 : 17) : Math.min(18 * span - 6, S ? 36 : 40));
	const mx = $derived(piece ? (S ? -10 : span >= 3 ? -11 : -8.4) : 0);
	const tx = $derived(piece ? mx + 3 : 2);
	const n = (k: number) => Array.from({ length: k }, (_, i) => i);
</script>

{#snippet pointer()}
	<path d="M4.6 3.8 9.6-6.4" stroke={INK} stroke-width=".9" stroke-linecap="round" /><path d="M4.6 3.8 9.6-6.4" stroke="#C9A46E" stroke-width=".5" stroke-linecap="round" />
{/snippet}
{#snippet pencil()}<path d="M4 3.4 5.9 7.2" stroke="#D49A2A" stroke-width=".6" />{/snippet}

<g transform="translate({mx} 0)" stroke={INK} stroke-width=".3">
	<rect x={-w / 2} y="2.5" width={w} height="17" fill="#F7F3E6" />
	{#if ny}
		<!-- New York: the island between its two rivers, the harbor at its foot. -->
		<path d="M{-w / 2} 19.5V15C{-w / 4} 13 {-w / 6} 17 {-w / 12} 19.5Z" fill="#9FB7BA" stroke="none" />
		<path d="M{-w / 6} 2.5C{-w / 8} 8 {-w / 14} 13 {-w / 20} 19.5M{w / 14} 2.5C{w / 12} 9 {w / 9} 14 {w / 7} 19.5" stroke="#9FB7BA" stroke-width="1.8" fill="none" />
	{:else}
		<path d="M{-w / 2 + 2} 16C{-w / 4} 12 {-w / 8} 15 0 10S{w / 4} 6 {w / 2 - 2} 5" stroke="#9FB7BA" stroke-width="2.2" fill="none" />
	{/if}
	{#each [-1, 0, 1, 2] as k (k)}<path d="M{-w / 2 + 1} {6 + k * 3.4 + 2}L{w / 2 - 1} {5 + k * 3}" stroke={LINES[k + 1]} stroke-width=".6" fill="none" />{/each}
	{#if span >= 3}
		<!-- Here be monsters; and which way is up. -->
		<g transform="translate({w / 2 - 15} 17.4)" fill="none" stroke="#4E7A56" stroke-width=".7"><path d="M-3 .4q1-2.4 2 0M0 .4q1-2.4 2 0M3 .6V-1.6q.2-1.4 1.6-.8" /></g>
		<g transform="translate({w / 2 - 3.4} 7.6)"><path d="M0-2.4.7-.7 2.4 0 .7.7 0 2.4-.7.7-2.4 0-.7-.7Z" fill="#D9B66A" stroke-width=".2" /><path d="M0-2.4.7-.7 0 0Z" fill="#B0453A" stroke="none" /></g>
	{/if}
	{#each n(Math.min(sc.branches, 8)) as i (i)}
		{@const [px, py] = [-w / 2 + 4 + ((i * 7.3) % (w - 8)), 6 + ((i * 4.7) % 11)]}
		<path d="M{px} {py}v-1.8" stroke-width=".35" /><circle cx={px} cy={py - 2} r="1" fill="#B0453A" />
	{/each}
	<rect x={-w / 2 - 1} y="1.6" width={w + 2} height="1" fill="#5E3C28" /><rect x={-w / 2 - 1} y="19.5" width={w + 2} height="1" fill="#5E3C28" />
</g>
{#if S && !piece}
	{@render sash(-34.4, 3, ny)}
	<!-- A telescope at the window, in good hands. -->
	<g stroke={INK} stroke-width=".3"><path d="M-27.6 21 -30 32M-27.6 21 -25.2 32M-27.6 21V32" stroke="#5E3C28" stroke-width=".8" fill="none" /><path d="M-31.8 16.6 -31 15 -23.8 19.4 -24.6 21Z" fill="#D9B66A" /><path d="M-31.9 16.8-30.9 14.8" stroke-width=".9" /></g>
	<Folk who="boy" x={-20.4} size={0.82} pose="hoist" flip act="mv-breathe" />
	<!-- The rest of the world, rolled up. -->
	<g stroke={INK} stroke-width=".3">
		{#each [[23.4, 14, -5], [26, 12.4, 3], [28.8, 15, 9]] as [x, y, a] (x)}<g transform="rotate({a} {x + 1} 27)"><rect {x} {y} width="1.9" height="12" fill="#E6DCC3" /><rect {x} y={y + 3} width="1.9" height=".9" fill="#8E2F2A" /></g>{/each}
		<path d="M22.4 23.4H31L30 32H23.4Z" fill="#A8774F" /><path d="M22.8 26h7.8M23.2 29h7" stroke="#6E5236" stroke-width=".4" />
	</g>
{/if}
{#if !piece || span >= 3}
	{#if !piece || S}
		{@render stool(tx + 11.8)}
		<Folk who="cartographer" x={tx + 11.6} foot={31.4} pose="draw" flip act="mv-breathe" holding={pencil} />
	{/if}
	<g transform="translate({tx} 0)" stroke={INK} stroke-width=".35">
		<rect x="-8" y="24" width="16" height="1.6" fill="#8A5A3C" /><path d="M-6.5 24l.8-1.2h11.4l.8 1.2Z" fill="#E6DCC3" />
		<path d="M-3.4 22.8V20.6M-4.6 22.8-3.4 20.4-2.2 22.8" stroke="#8A6A2C" stroke-width=".4" fill="none" />
		<rect x="-7" y="25.6" width="1.3" height="6.4" fill="#5E3C28" /><rect x="5.7" y="25.6" width="1.3" height="6.4" fill="#5E3C28" />
	</g>
{/if}
{#if piece}{@render globe(S ? 22 : span >= 3 ? 15 : 6.8, span >= 3 ? 9 : 8.4)}{/if}
<Folk who="surveyor" x={piece ? (S ? -22 : span >= 3 ? -21 : -13) : -11.6} pose="hoist" act="mv-shift" holding={pointer} />
{#if sc.cat === 'maproom'}{#if piece && span < 3}{@render cat(8, 32)}{:else}<g transform="translate({tx + 1} 22.8) scale(.85)">{@render cat(0, 0)}</g>{/if}{/if}
