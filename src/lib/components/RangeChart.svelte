<script lang="ts">
	// One series of ranges: a dot at the typical value with a whisker from the low to the high
	// value, per category (hour of day or date). Hover or focus a column for its numbers;
	// the same numbers are in the table underneath.
	export interface RangeRow {
		label: string;
		lo?: number;
		mid: number;
		hi: number;
	}
	let {
		rows,
		label,
		unit = 'min',
		loName = 'fast',
		midName = 'typical',
		hiName = 'slow',
		every = 3
	}: {
		rows: (RangeRow | null)[];
		label: string;
		unit?: string;
		loName?: string;
		midName?: string;
		hiName?: string;
		every?: number;
	} = $props();

	const W = 600,
		H = 170,
		left = 30,
		top = 8,
		bottom = 22;
	const present = $derived(rows.filter((r): r is RangeRow => r !== null));
	const max = $derived(Math.max(1, ...present.map((r) => r.hi)));
	const step = $derived(niceStep(max));
	const ticks = $derived(Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step));
	const yMax = $derived(ticks.at(-1)! < max ? ticks.at(-1)! + step : ticks.at(-1)!);
	const bw = $derived((W - left) / Math.max(1, rows.length));
	const y = (v: number) => top + (H - top) * (1 - v / yMax);
	const x = (i: number) => left + i * bw + bw / 2;
	let hover = $state<number | null>(null);

	function niceStep(m: number) {
		const raw = m / 4;
		const p = 10 ** Math.floor(Math.log10(raw));
		return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? raw;
	}
	const fmt = (v: number | undefined) => (v === undefined ? '' : `${Math.round(v)} ${unit}`);
</script>

<figure>
	<svg viewBox="0 0 {W} {H + bottom}" role="img" aria-label={label}>
		{#each ticks as t (t)}
			<line x1={left} x2={W} y1={y(t)} y2={y(t)} class="grid" />
			<text x={left - 5} y={y(t) + 4} text-anchor="end" class="ax">{t}</text>
		{/each}
		{#each rows as r, i (i)}
			<g role="presentation" onmouseenter={() => (hover = i)} onmouseleave={() => (hover = null)}>
				<rect x={left + i * bw} y="0" width={bw} height={H} fill="transparent" />
				{#if r}
					<line x1={x(i)} x2={x(i)} y1={y(r.lo ?? r.mid)} y2={y(r.hi)} class="whisker" class:on={hover === i} />
					<circle cx={x(i)} cy={y(r.mid)} r="4.5" class="dot" class:on={hover === i} />
				{/if}
			</g>
			{#if i % every === 0}
				<text x={x(i)} y={H + 16} text-anchor="middle" class="ax">{rows[i] ? rows[i]!.label : ''}</text>
			{/if}
		{/each}
		{#if hover !== null && rows[hover]}
			{@const r = rows[hover]!}
			{@const tx = Math.min(W - 150, Math.max(left, x(hover) - 70))}
			<g class="tip">
				<rect x={tx} y="2" width="148" height={r.lo === undefined ? 50 : 64} rx="3" />
				<text x={tx + 8} y="17" class="strong">{r.label}</text>
				<text x={tx + 8} y="32">{midName}: {fmt(r.mid)}</text>
				{#if r.lo !== undefined}<text x={tx + 8} y="46">{loName}: {fmt(r.lo)}</text>{/if}
				<text x={tx + 8} y={r.lo === undefined ? 46 : 60}>{hiName}: {fmt(r.hi)}</text>
			</g>
		{/if}
	</svg>
	<details>
		<summary class="small muted">Show as a table</summary>
		<table class="small">
			<thead>
				<tr><th></th>{#if present.some((r) => r.lo !== undefined)}<th>{loName}</th>{/if}<th>{midName}</th><th>{hiName}</th></tr>
			</thead>
			<tbody>
				{#each present as r (r.label)}
					<tr>
						<td>{r.label}</td>
						{#if present.some((p) => p.lo !== undefined)}<td class="num">{fmt(r.lo)}</td>{/if}
						<td class="num">{fmt(r.mid)}</td>
						<td class="num">{fmt(r.hi)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</details>
</figure>

<style>
	figure {
		margin: 0;
	}
	svg {
		width: 100%;
		height: auto;
		display: block;
	}
	.grid {
		stroke: var(--rule);
		stroke-width: 1;
	}
	.ax {
		fill: var(--ink-2);
		font-size: 11px;
		font-family: var(--body);
	}
	.whisker {
		stroke: var(--brass);
		stroke-width: 2;
		stroke-linecap: round;
	}
	.dot {
		fill: var(--brass);
		stroke: var(--paper);
		stroke-width: 2;
	}
	.on {
		stroke: var(--ink);
	}
	.dot.on {
		fill: var(--ink);
		stroke: var(--paper);
	}
	.tip rect {
		fill: var(--slate);
	}
	.tip text {
		fill: var(--lamp);
		font-size: 11px;
		font-family: var(--body);
	}
	.tip .strong {
		font-weight: 600;
	}
	table {
		border-collapse: collapse;
		margin-top: 6px;
	}
	td,
	th {
		padding: 2px 12px 2px 0;
		text-align: left;
	}
</style>
