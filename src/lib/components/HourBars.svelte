<script lang="ts">
	// One-series bar chart of trains (or riders) per hour, from 4 am to 1 am, or right round to 3 am where something
	// runs all night. Hover or focus a bar for its value; the same numbers are in the table underneath.
	let { counts, label, unit = 'trains' }: { counts: number[]; label: string; unit?: string } = $props();
	const hours = $derived(Array.from({ length: counts[2] || counts[3] ? 24 : 22 }, (_, i) => (4 + i) % 24));
	const max = $derived(Math.max(1, ...hours.map((h) => counts[h] ?? 0)));
	const W = 600,
		H = 150,
		pad = 22;
	const bw = $derived((W - pad) / hours.length);
	let hover = $state<number | null>(null);
	const fmt = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);
	// Zero, half and the top, each once: with one train at the busiest hour, half is the top.
	const ticks = $derived([...new Set([0, Math.ceil(max / 2), max])]);
</script>

<figure>
	<svg viewBox="0 0 {W} {H + 24}" role="img" aria-label={label}>
		{#each ticks as t (t)}
			<line x1={pad} x2={W} y1={H - (t / max) * (H - 10)} y2={H - (t / max) * (H - 10)} class="grid" />
			<text x={pad - 4} y={H - (t / max) * (H - 10) + 4} text-anchor="end" class="ax">{t}</text>
		{/each}
		{#each hours as h, i (h)}
			{@const n = counts[h] ?? 0}
			{@const bh = (n / max) * (H - 10)}
			<g
				role="presentation"
				onmouseenter={() => (hover = i)}
				onmouseleave={() => (hover = null)}
			>
				<rect x={pad + i * bw} y="0" width={bw} height={H} fill="transparent" />
				{#if n > 0}
					<path
						class="bar"
						class:on={hover === i}
						d="M{pad + i * bw + 1} {H} v{-(bh - 4)} q0 -4 4 -4 h{bw - 10} q4 0 4 4 v{bh - 4} z"
					/>
				{/if}
			</g>
			{#if i % 3 === 0}
				<text x={pad + i * bw + bw / 2} y={H + 16} text-anchor="middle" class="ax">{fmt(h)}</text>
			{/if}
		{/each}
		{#if hover !== null}
			{@const h = hours[hover]}
			{@const n = counts[h] ?? 0}
			{@const x = Math.min(W - 120, Math.max(pad, pad + hover * bw - 40))}
			<g class="tip">
				<rect x={x} y="2" width="118" height="34" rx="3" />
				<text x={x + 8} y="16">{fmt(h)} to {fmt((h + 1) % 24)}</text>
				<text x={x + 8} y="31" class="strong">{n.toLocaleString('en-US')} {unit}{n && unit === 'trains' ? `, every ~${Math.max(1, Math.round(60 / n))} min` : ''}</text>
			</g>
		{/if}
	</svg>
	<details>
		<summary class="small muted">Show as a table</summary>
		<table class="small">
			<thead><tr><th>Hour</th><th>{unit[0].toUpperCase() + unit.slice(1)}</th></tr></thead>
			<tbody>
				{#each hours as h (h)}<tr><td>{fmt(h)}</td><td class="num">{(counts[h] ?? 0).toLocaleString('en-US')}</td></tr>{/each}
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
	.bar {
		fill: var(--brass);
	}
	.bar.on {
		fill: var(--ink);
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
