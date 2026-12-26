<script lang="ts">
	// The depot: a narrow rack for each of its places, stocked where a shipment has the place. A rack more for each
	// level; a lamp over them from 2, a ladder on its rail and a stock clerk up it from 3, a second lamp at 4, a carved
	// cornice with a clock at 5. The conveyor runs under racks two shelves high.
	import { clock, crate, pendant } from './Bits.svelte';
	import { cat } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { conveyor } from './Showpieces.svelte';

	let { sc, span, piece }: { sc: Scene; span: number; piece: boolean } = $props();
	const INK = '#263238';
	const H = $derived(9 * span);
	const l = $derived(sc.levels.depot);
	const n = $derived(l + 2);
	const w = $derived(Math.min(7, (2 * H - 2) / 7));
	const x0 = $derived(-(n * w) / 2);
	const end = $derived(-x0);
	const shelves = $derived(piece ? [10, 17] : [15, 22.2, 29.4]);
	const [top, foot] = $derived(piece ? [3, 18] : [8, 32]);
	const parcels = $derived.by(() => {
		const [used, cap] = sc.depot;
		const full = cap > 0 ? Math.min(n, Math.ceil((used / cap) * n)) : 0;
		const out: { x: number; y: number; w: number; h: number; c: string }[] = [];
		for (let i = 0; i < full; i++)
			shelves.forEach((y, k) => {
				const a = 3.4 + ((i + k) % 2) * 1.1;
				const pw = (w - 2.6) / 2;
				out.push({ x: x0 + i * w + 1.2, y: y - a, w: pw, h: a, c: (i + k) % 3 ? '#C9A46E' : '#F7F3E6' });
				out.push({ x: x0 + i * w + 1.4 + pw, y: y - 3, w: pw, h: 3, c: k % 2 ? '#A8854F' : '#C9A46E' });
			});
		return out;
	});
	/** The floor clear of the racks, to either side. */
	const room = $derived(H - end);
</script>

{#snippet book()}
	<g stroke={INK} stroke-width=".28"><path d="M3.2 5.4 5.8 6.2 8.4 5V8L5.8 9.2 3.2 8.2Z" fill="#8E2F2A" /><path d="M3.5 5 5.8 5.8 8.1 4.7V7.3L5.8 8.4 3.5 7.6Z" fill="#F7F3E6" stroke-width=".2" /><path d="M5.8 5.8V8.4" stroke-width=".2" /></g>
{/snippet}
{#snippet box()}{@render crate(3.4, 3.8, 4.8, 4)}{/snippet}

<path d="M-400 1.2H400" stroke="#5E3C28" stroke-width="1.4" />
{#if !piece}
	<g transform="translate(0 {l >= 5 ? -2.4 : 0})">
		{#if l >= 2}{@render pendant(l >= 4 ? H * 0.42 : 0)}{/if}
		{#if l >= 4}{@render pendant(-H * 0.42)}{/if}
	</g>
	{#if l >= 5}
		<g stroke={INK} stroke-width=".3">
			<rect x={x0 - 0.8} y="6.4" width={n * w + 1.6} height="2" fill="#5E3C28" /><path d="M{x0} 7.4h{n * w}" stroke="#D9B66A" stroke-width=".5" />
			<path d="M-6 6.4C-4.6 6-4 3.6 0 1.6 4 3.6 4.6 6 6 6.4Z" fill="#5E3C28" />
		</g>
		{@render clock(0, 5, 2.5, 8, 10, '#D9B66A')}
	{/if}
{/if}
{#each Array.from({ length: n }, (_, i) => i) as i (i)}
	{@const x = x0 + i * w}
	<g stroke={INK} stroke-width=".3" fill="#8A5A3C">
		<rect x={x + 0.7} y={top + 0.4} width={w - 1.4} height={foot - top - 0.4} fill="#5E3C28" fill-opacity=".28" stroke="none" />
		<rect x={x + 0.25} y={top} width=".9" height={foot - top} /><rect x={x + w - 1.15} y={top} width=".9" height={foot - top} />
		<rect {x} y={top - 0.6} width={w} height="1" />
		{#each shelves as y (y)}<rect x={x + 0.25} {y} width={w - 0.5} height="1" />{/each}
		<rect x={x + w / 2 - (w < 6 ? 0.8 : 1.2)} y={top + 0.7} width={w < 6 ? 1.6 : 2.4} height="1.4" fill="#D9B66A" stroke-width=".2" />
	</g>
{/each}
<g stroke={INK} stroke-width=".25">{#each parcels as p, i (i)}<rect x={p.x} y={p.y} width={p.w} height={p.h} fill={p.c} />{/each}</g>
{#if piece}
	{@render conveyor(Math.min(H, 27))}
	{#if span >= 4}<Folk who="stock" x={31.4} pose="carry" flip act="mv-heave" holding={box} />{/if}
{:else if l >= 3}
	<g stroke={INK} stroke-width=".3">
		<rect x={x0 - 1} y={top - 0.8} width={end - x0 + 2} height=".8" fill="#3B4246" />
		<path d="M{end - 8.6} {top}L{end - 4.2} 32M{end - 5.6} {top}L{end - 1.2} 32" stroke={INK} stroke-width="1.3" /><path d="M{end - 8.6} {top}L{end - 4.2} 32M{end - 5.6} {top}L{end - 1.2} 32" stroke="#E3CB98" stroke-width=".8" />
		{#each [12, 16, 20, 24, 28] as y (y)}<path d="M{end - 8.6 + (y - 8) * 0.183} {y}h3" stroke="#E3CB98" stroke-width=".7" />{/each}
		<circle cx={end - 8.6} cy={top} r=".9" fill="#D9B66A" /><circle cx={end - 5.6} cy={top} r=".9" fill="#D9B66A" />
	</g>
	<Folk who="stock" x={end - 3.4} foot={24.4} size={0.74} pose="reach" flip act="mv-breathe" />
{/if}
{#if room >= 7}
	<Folk who="keeper" x={-end - room / 2 - 1.6} pose="write" act="mv-breathe" holding={book} />
	{#if !piece}
		<!-- One with air holes, looking back. -->
		{@const x = end + room / 2 - 3.6}
		{@render crate(x, 25, 7.2, 7)}
		<g><rect x={x + 1.2} y="27.2" width="4.8" height="2" fill="#2B2321" stroke={INK} stroke-width=".25" /><g class="mv-look"><circle cx={x + 2.6} cy="28.2" r=".62" fill="#F7F3E6" /><circle cx={x + 4.4} cy="28.2" r=".62" fill="#F7F3E6" /><circle cx={x + 2.8} cy="28.2" r=".28" fill={INK} /><circle cx={x + 4.6} cy="28.2" r=".28" fill={INK} /></g></g>
	{/if}
{/if}
{#if sc.cat === 'depot'}
	<g transform="translate({l >= 5 && !piece ? x0 + 6 : x0 + n * w * 0.3} {piece ? top - 0.6 : l >= 5 ? 6.4 : top - 0.6}) scale({piece ? 0.6 : 0.8})">{@render cat(0, 0)}</g>
{/if}
