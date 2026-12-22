<script lang="ts">
	// The telegraph room. 0: a desk, a message form and a carrier pigeon. 1: a wire in and a sounder. 2: a second, the
	// tape machine and the batteries. 3: an annunciator board. 4: a bigger one, and more tape than the floor can hold.
	// 5: the exchange, corded, and a second operator. While work is under way the lamp is lit and the wire is busy:
	// the key goes, the tape runs, a call flashes on the board and the messenger waits.
	import { frame, jacks, lamp, sash, sounder } from './Bits.svelte';
	import { cat, fern, pigeon } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { wireless } from './Showpieces.svelte';

	let { sc, span, ny, piece }: { sc: Scene; span: number; ny: boolean; piece: boolean } = $props();
	const INK = '#263238';
	const l = $derived(sc.levels.telegraph);
	const wide = $derived(span >= 2);
	const n = (k: number) => Array.from({ length: Math.max(0, k) }, (_, i) => i);
	/** The desk, the operators' places and the window, by the room's width; the wireless set takes a longer desk. */
	const plan = $derived(
		piece
			? { desk: [-10.6, 28.4], op: -15, ex: 24, sash: -34, pigeon: -26, frame: 23.4 }
			: span >= 4
				? { desk: [-8, 22], op: -12.4, ex: 18.4, sash: -6, pigeon: 2.4, frame: -13.4 }
				: wide
					? { desk: [-8.6, 18.4], op: -13, ex: 14.6, sash: -17.6, pigeon: -14.4, frame: -27 }
					: { desk: [-8.8, 12.4], op: 6.4, ex: 0, sash: 0, pigeon: 0, frame: 0 }
	);
	const dx = $derived(plan.desk[0]);
	const cols = $derived(l < 3 ? 0 : piece ? 5 : span >= 4 ? [4, 6, 7][l - 3] : wide ? [4, 5, 6][l - 3] : [3, 5, 6][l - 3]);
	const rows = $derived(l < 3 ? 0 : wide && !piece ? l - 1 - (l > 4 ? 1 : 0) : 2 + (l > 4 && !piece ? 1 : 0));
	const bw = $derived(cols * 2.4 + 1.4);
	const bx = $derived(piece ? -17.2 : span >= 4 ? 28.8 - bw : wide ? 17.6 - bw : 8.6 - bw);
	const sets = $derived(piece ? [0.6, 4.6] : n(Math.min(l, 2)).map((i) => 5.2 + i * 4 - (wide ? 0 : 0.4)));
	/** The tape machine and its tape, from the second wire. */
	const reel = $derived(!piece && wide && l >= 2 ? dx + (span >= 4 ? 13.2 : 12.2) : null);
	const tape = $derived(
		l >= 4
			? 'M0 19.4Q-2.8 19.6-1.8 23T-3.4 27.6Q-5.4 30-2.4 30.6T1 28.6Q3 29.6 1 31.4T-5.8 31.4Q-7.4 30-6 28.6'
			: 'M0 19.4Q-2.8 19.6-1.8 23T-3.4 27.6Q-5.4 30-2.4 30.6T1 28.6'
	);
</script>

{#snippet stool(x: number)}
	<g stroke={INK} stroke-width=".3"><rect x={x - 2.4} y="27.6" width="4.4" height="1.1" fill="#8A5A3C" /><path d="M{x - 1.8} 28.7 {x - 2.4} 32M{x + 1.4} 28.7 {x + 2} 32" stroke="#5E3C28" stroke-width=".8" /></g>
{/snippet}

{#if wide}
	{@render sash(plan.sash, 2.2, ny)}
	{@render pigeon(plan.pigeon, 13)}
	<g transform="translate({plan.frame} 8.4)" stroke={INK} stroke-width=".28">{@render frame(-3.6, -5.6, 7.2, 7.4)}<path d="M-2.2-1.8q1.2-1.6 2.2 0t2.2 0M-2.2 0h4.4" stroke-width=".35" fill="none" /></g>
{/if}
{#if l > 0}
	<g stroke="#3B4246" stroke-width=".45" fill="none">
		{#if cols}
			{#each n(Math.min(3, l - 1)) as i (i)}<path d="M{bx + bw / 2 + i * 2} 4V{2.6 - i * 0.9}H{piece ? -400 : 400}" />{/each}
		{:else}
			<path d="M{dx + 6.8} 16.6V15.4H{dx + 18.4}V2.6H400" />
			{#if l >= 2}<path d="M{dx + 10.8} 16.6V16H{dx + 19.6}V3.9H400" />{/if}
		{/if}
	</g>
{/if}
{#if cols}
	{@render jacks(bx, 4, rows, cols, l >= 5)}
	{#if sc.wire}
		<g class="mv-call"><circle cx={bx + 6.7} cy="5.9" r="1.3" fill="#F2D88E" opacity=".7" /><circle cx={bx + 6.7} cy="5.9" r=".8" fill="#B0453A" stroke={INK} stroke-width=".25" /></g>
	{/if}
{/if}
{#if wide && l >= 2}
	<!-- The batteries on their shelves, one a wire; a spare jar's worth in the can. -->
	<g stroke={INK} stroke-width=".3">
		<path d="M29.8 14h9M29.8 22h9" stroke="#5E3C28" stroke-width="1.1" />
		{#each n(l + 1) as i (i)}
			<g transform="translate({30.4 + (i % 3) * 2.7} {i < 3 ? 8 : 0})"><rect class="g" y="8.8" width="2.3" height="4.6" /><rect y="8.2" width="2.3" height=".8" fill="#D9B66A" /></g>
		{/each}
	</g>
{/if}
<!-- The desk. -->
<g stroke={INK} stroke-width=".3">
	<rect x={dx} y="21" width={plan.desk[1]} height="1.5" fill="#8A5A3C" />
	<rect x={dx + 1} y="22.5" width="1.4" height="9.5" fill="#5E3C28" /><rect x={dx + plan.desk[1] - 2.4} y="22.5" width="1.4" height="9.5" fill="#5E3C28" />
	{#if wide}<rect x={dx + plan.desk[1] - 10} y="22.5" width="7" height="4.4" fill="#A8774F" /><circle cx={dx + plan.desk[1] - 6.5} cy="24.7" r=".5" fill="#D9B66A" />{/if}
	{#if l === 0}<path d="M{dx + 5} 21l.8-1.4h4.4l.8 1.4Z" fill="#F7F3E6" />{/if}
</g>
{#if !wide && l >= 2}
	<g stroke={INK} stroke-width=".3">
		{#each [0, 1] as i (i)}<g transform="translate({dx + 3 + i * 3.4} 0)"><rect class="g" y="27" width="2.8" height="5" /><rect y="26.4" width="2.8" height=".9" fill="#D9B66A" /></g>{/each}
	</g>
{/if}
{#if l > 0 && wide && !piece}
	<!-- The key, under the operator's hand. -->
	<g stroke={INK} stroke-width=".28"><rect x={dx + 0.6} y="20.1" width="4" height=".9" fill="#5E3C28" /><path class={sc.wire ? 'mv-key' : undefined} d="M{dx + 0.8} 19.4 {dx + 4.2} 19" stroke="#D9B66A" stroke-width=".7" /><circle cx={dx + 1} cy="19.1" r=".6" fill={INK} /></g>
{/if}
{#each sets as s, i (s)}
	{#if sc.wire && i === 0}
		<g class="mv-key">{@render sounder(dx + s)}</g>
		<path class="mv-spark" stroke="#D49A2A" stroke-width=".4" stroke-linecap="round" fill="none" d="M{dx + s + 1.8} 15.2V13.8M{dx + s + 3.4} 15.6l1-1M{dx + s + 0.2} 15.6l-1-1" />
	{:else}
		{@render sounder(dx + s)}
	{/if}
{/each}
{#if reel !== null}
	<g transform="translate({reel} 0)">
		<g stroke={INK} stroke-width=".3">
			<rect y="19.8" width="5" height="1.2" fill="#5E3C28" />
			<g class={sc.wire ? 'mv-reel' : undefined}><circle cx="2.5" cy="17.6" r="1.9" fill="#D9B66A" /><path d="M2.5 15.7V19.5M.6 17.6H4.4" stroke-width=".35" /></g>
			<path d="M0 19.8V16.6Q0 14 2.5 14T5 16.6V19.8Z" fill="#E6EEEC" fill-opacity=".4" />
		</g>
		<g fill="none" stroke-linejoin="round">
			<path d={tape} stroke={INK} stroke-width="1.15" /><path d={tape} stroke="#F7F3E6" stroke-width=".79" />
			<path class={sc.wire ? 'mv-tape' : undefined} d={tape} stroke={INK} stroke-width=".28" stroke-dasharray="1 .5 .3 .5 .3 1.2" />
		</g>
	</g>
{/if}
{#if piece}{@render wireless(7)}{/if}
{@render lamp(piece ? dx + 9.8 : wide ? dx + plan.desk[1] - 2.8 : dx + 2.4, sc.wire)}
{#if wide}
	{@render stool(plan.op - 0.2)}
	<Folk who="operator" x={plan.op} foot={31.4} pose={l === 0 ? 'write' : sc.wire ? 'tap' : 'sit'} seated act={sc.wire && l ? 'mv-code' : 'mv-breathe'} />
	{#if l >= 5}
		{@render stool(plan.ex + 0.2)}
		<Folk who="exchange" x={plan.ex} foot={31.4} pose="tap" flip act="mv-breathe" />
	{/if}
	{#if sc.wire}
		<Folk who="boy" x={piece ? -27 : -25} size={0.86} pose="reach" act="mv-hop" holding={telegram} />
	{:else}
		{@render fern(-32)}
	{/if}
	{#if sc.cat === 'telegraph'}{@render cat(piece ? 4 : dx + plan.desk[1] - 6.4, 32)}{/if}
{:else}
	{@render stool(plan.op + 0.2)}
	<Folk who="operator" x={plan.op} foot={31.4} pose={l === 0 ? 'write' : sc.wire ? 'tap' : 'sit'} seated flip act={sc.wire && l ? 'mv-code' : 'mv-breathe'} />
{/if}

{#snippet telegram()}
	<g stroke={INK} stroke-width=".25"><rect x="5" y="2.4" width="3.8" height="2.6" fill="#F2D88E" /><path d="M5 2.4 6.9 4 8.8 2.4" fill="none" /></g>
{/snippet}
