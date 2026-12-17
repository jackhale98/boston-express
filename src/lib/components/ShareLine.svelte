<script lang="ts">
	// One series over time: the share of departures on schedule, week by week, as a brass line
	// with a dot per week. The scale hugs the data (a share, not a count, so no zero baseline);
	// the axis says where it starts. Hover or tap a week for its numbers; the table has them all.
	let { points, label }: { points: { label: string; value: number | null; note?: string }[]; label: string } = $props();

	const W = 600,
		H = 160,
		left = 36,
		top = 10,
		bottom = 22,
		right = 10;
	const vals = $derived(points.map((p) => p.value).filter((v): v is number => v !== null));
	const lo = $derived(Math.max(0, Math.floor((Math.min(...vals) - 0.02) * 20) / 20));
	const hi = $derived(Math.min(1, Math.ceil((Math.max(...vals) + 0.01) * 20) / 20));
	const ticks = $derived(Array.from({ length: Math.round((hi - lo) / 0.05) + 1 }, (_, i) => lo + i * 0.05).filter((_, i, a) => a.length <= 6 || i % 2 === 0));
	const x = (i: number) => left + (points.length < 2 ? (W - left - right) / 2 : (i * (W - left - right)) / (points.length - 1));
	const y = (v: number) => top + (H - top) * (1 - (v - lo) / Math.max(0.01, hi - lo));
	const d = $derived(
		points
			.map((p, i) => (p.value === null ? null : `${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`))
			.reduce((acc, pt, i, a) => (pt === null ? acc : acc + (i === 0 || a[i - 1] === null ? 'M' : 'L') + pt), '')
	);
	let hover = $state<number | null>(null);
	const pctText = (v: number) => `${Math.round(v * 100)}%`;
	function move(e: PointerEvent) {
		const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
		const vx = ((e.clientX - r.left) / r.width) * W;
		let best = 0;
		points.forEach((_, i) => {
			if (Math.abs(x(i) - vx) < Math.abs(x(best) - vx)) best = i;
		});
		hover = best;
	}
</script>

{#if vals.length}
	<figure>
		<svg viewBox="0 0 {W} {H + bottom}" role="img" aria-label={label} onpointermove={move} onpointerdown={move} onpointerleave={() => (hover = null)}>
			{#each ticks as t (t)}
				<line x1={left} x2={W - right} y1={y(t)} y2={y(t)} class="grid" />
				<text x={left - 5} y={y(t) + 4} text-anchor="end" class="ax">{pctText(t)}</text>
			{/each}
			<path {d} class="line" />
			{#each points as p, i (i)}
				{#if p.value !== null}<circle cx={x(i)} cy={y(p.value)} r={hover === i ? 5.5 : 4} class="dot" class:on={hover === i} />{/if}
				{#if i === 0 || i === points.length - 1 || i % 4 === 0}
					<text x={x(i)} y={H + 16} text-anchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} class="ax">{p.label}</text>
				{/if}
			{/each}
			{#if hover !== null && points[hover].value !== null}
				{@const p = points[hover]}
				{@const tx = Math.min(W - right - 168, Math.max(left, x(hover) - 84))}
				<g class="tip">
					<rect x={tx} y="2" width="168" height={p.note ? 48 : 34} rx="3" />
					<text x={tx + 8} y="17" class="strong">Week of {p.label}</text>
					<text x={tx + 8} y="30">{pctText(p.value!)} on schedule</text>
					{#if p.note}<text x={tx + 8} y="43">{p.note}</text>{/if}
				</g>
			{/if}
		</svg>
		<details>
			<summary class="small muted">Show as a table</summary>
			<table class="small">
				<thead><tr><th>Week of</th><th>On schedule</th>{#if points.some((p) => p.note)}<th></th>{/if}</tr></thead>
				<tbody>
					{#each points as p, i (i)}
						<tr><td>{p.label}</td><td class="num">{p.value === null ? '' : pctText(p.value)}</td>{#if points.some((q) => q.note)}<td>{p.note ?? ''}</td>{/if}</tr>
					{/each}
				</tbody>
			</table>
		</details>
	</figure>
{/if}

<style>
	figure {
		margin: 0;
	}
	svg {
		width: 100%;
		height: auto;
		display: block;
		touch-action: pan-y;
	}
	.grid {
		stroke: var(--rule);
	}
	.ax {
		fill: var(--ink-2);
		font-size: 11px;
		font-family: var(--body);
	}
	.line {
		fill: none;
		stroke: var(--brass);
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.dot {
		fill: var(--brass);
		stroke: var(--paper);
		stroke-width: 2;
	}
	.dot.on {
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
