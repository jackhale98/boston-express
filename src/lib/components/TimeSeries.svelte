<script lang="ts" module>
	export interface SeriesPoint {
		key: string;
		/** Axis label (short), e.g. "Nov" or "Nov 3". */
		label: string;
		/** Full label for the tooltip and table, e.g. "November 2026". */
		long: string;
		value: number | null;
		/** Not a complete period: drawn hollow (line) or lighter (bars), and said so in the tooltip. */
		partial?: boolean;
		note?: string;
		/** Points sharing a group (e.g. a year) are labelled `label`; the first shown tick of a new group gets `groupLabel`. */
		group?: string;
		groupLabel?: string;
	}
</script>

<script lang="ts">
	import { holdToScrub } from '#lib/scrub.ts';
	// One series over time, drawn at the width it's given so the lettering stays a readable size on a
	// phone. Line for a share or a time, bars for a count. Hover or tap for a crosshair and the numbers;
	// the table has them all.
	let {
		points,
		label,
		kind = 'line',
		format,
		valueName,
		height = 170,
		zero = kind === 'bar'
	}: {
		points: SeriesPoint[];
		label: string;
		kind?: 'line' | 'bar';
		format: (v: number) => string;
		valueName: string;
		height?: number;
		zero?: boolean;
	} = $props();

	let width = $state(340);
	const left = 44,
		right = 12,
		top = 12,
		bottom = 24;
	const H = $derived(height);
	const innerW = $derived(Math.max(60, width - left - right));
	const vals = $derived(points.map((p) => p.value).filter((v): v is number => v !== null));

	function nice(lo: number, hi: number, n: number) {
		const span = Math.max(1e-9, hi - lo);
		const raw = span / n;
		const mag = 10 ** Math.floor(Math.log10(raw));
		const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) ?? 10 * mag;
		const a = Math.floor(lo / step) * step;
		const b = Math.ceil(hi / step) * step;
		const ticks = [];
		for (let t = a; t <= b + step / 2; t += step) ticks.push(+t.toFixed(10));
		return { a, b, ticks };
	}
	const scale = $derived.by(() => {
		if (!vals.length) return { a: 0, b: 1, ticks: [0, 1] };
		const lo = zero ? 0 : Math.min(...vals);
		const hi = Math.max(...vals);
		return nice(lo === hi ? lo - 1 : lo, hi, 3);
	});
	const band = $derived(innerW / Math.max(1, points.length));
	const x = (i: number) => left + band * (i + 0.5);
	const y = (v: number) => top + (H - top - bottom) * (1 - (v - scale.a) / Math.max(1e-9, scale.b - scale.a));
	const barW = $derived(Math.max(3, Math.min(24, band * 0.7)));

	// Label as many periods along the bottom as fit, always the first and last.
	const every = $derived(Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(innerW / 64)))));
	const shown = (i: number) => i === 0 || i === points.length - 1 || (i % every === 0 && points.length - 1 - i >= every * 0.6);
	const ticks = $derived.by(() => {
		let lastGroup: string | undefined;
		return points.map((p, i) => {
			if (!shown(i)) return null;
			const text = p.group !== undefined && p.group !== lastGroup && p.groupLabel ? p.groupLabel : p.label;
			lastGroup = p.group;
			return text;
		});
	});

	const path = $derived(
		points
			.map((p, i) => (p.value === null ? null : `${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`))
			.reduce((acc, pt, i, a) => (pt === null ? acc : acc + (i === 0 || a[i - 1] === null ? 'M' : 'L') + pt), '')
	);

	let hover = $state<number | null>(null);
	let svgEl = $state<SVGSVGElement>();
	function at(clientX: number) {
		if (!svgEl) return;
		const vx = clientX - svgEl.getBoundingClientRect().left;
		hover = Math.max(0, Math.min(points.length - 1, Math.floor((vx - left) / band)));
	}
	const move = (e: PointerEvent) => at(e.clientX);
	const tipW = 196;
</script>

{#if vals.length}
	<figure bind:clientWidth={width}>
		<svg width={width} height={H} viewBox="0 0 {width} {H}" role="img" aria-label={label} bind:this={svgEl} use:holdToScrub={at} onpointermove={move} onpointerdown={move} onpointerleave={() => (hover = null)} onpointercancel={() => (hover = null)}>
			{#each scale.ticks as t (t)}
				<line x1={left} x2={width - right} y1={y(t)} y2={y(t)} class="grid" />
				<text x={left - 6} y={y(t) + 4} text-anchor="end" class="ax">{format(t)}</text>
			{/each}
			{#if kind === 'bar'}
				{#each points as p, i (p.key)}
					{#if p.value !== null}
						{@const h = Math.max(1, y(scale.a) - y(p.value))}
						{@const bx = x(i) - barW / 2}
						{@const by = y(p.value)}
						{@const r = Math.min(4, h, barW / 2)}
						<path
							class="bar"
							class:partial={p.partial}
							class:on={hover === i}
							d="M{bx} {by + h} V{by + r} Q{bx} {by} {bx + r} {by} H{bx + barW - r} Q{bx + barW} {by} {bx + barW} {by + r} V{by + h} Z"
						/>
					{/if}
				{/each}
			{:else}
				<path d={path} class="line" />
				{#each points as p, i (p.key)}
					{#if p.value !== null}
						<circle cx={x(i)} cy={y(p.value)} r={hover === i ? 5 : 4} class="dot" class:partial={p.partial} />
					{/if}
				{/each}
			{/if}
			{#each points as p, i (p.key)}
				{#if ticks[i]}
					<text x={x(i)} y={H - 6} text-anchor={i === 0 && band < 30 ? 'start' : i === points.length - 1 && band < 30 ? 'end' : 'middle'} class="ax">{ticks[i]}</text>
				{/if}
			{/each}
			{#if hover !== null && points[hover]}
				{@const p = points[hover]}
				{@const tx = Math.min(width - right - tipW, Math.max(left, x(hover) - tipW / 2))}
				<line x1={x(hover)} x2={x(hover)} y1={top} y2={H - bottom} class="cross" />
				<g class="tip">
					<rect x={tx} y="0" width={tipW} height={p.partial || p.note ? 52 : 36} rx="3" />
					<text x={tx + 8} y="16" class="strong">{p.long}</text>
					<text x={tx + 8} y="31">{p.value === null ? 'No record' : `${format(p.value)} ${valueName}`}</text>
					{#if p.partial || p.note}<text x={tx + 8} y="46">{p.note ?? 'Not a full month yet'}</text>{/if}
				</g>
			{/if}
		</svg>
		<details>
			<summary class="small muted">Show as a table</summary>
			<table class="small">
				<thead><tr><th></th><th>{valueName.charAt(0).toUpperCase() + valueName.slice(1)}</th><th></th></tr></thead>
				<tbody>
					{#each points as p (p.key)}
						<tr><td>{p.long}</td><td class="num">{p.value === null ? '' : format(p.value)}</td><td class="muted">{p.note ?? (p.partial ? 'part month' : '')}</td></tr>
					{/each}
				</tbody>
			</table>
		</details>
	</figure>
{/if}

<style>
	figure {
		margin: 6px 0 0;
	}
	svg {
		display: block;
		touch-action: pan-y;
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
		overflow: visible;
	}
	.grid {
		stroke: var(--rule);
		stroke-width: 1;
	}
	.ax {
		fill: var(--ink-2);
		font-size: 13px;
		font-family: var(--body);
	}
	.line {
		fill: none;
		stroke: var(--brass);
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.dot {
		fill: var(--brass);
		stroke: var(--paper);
		stroke-width: 2;
	}
	.dot.partial {
		fill: var(--paper);
		stroke: var(--brass);
	}
	.bar {
		fill: var(--brass);
	}
	.bar.partial {
		fill: color-mix(in srgb, var(--brass) 45%, var(--paper));
	}
	.bar.on {
		fill: var(--ink);
	}
	.cross {
		stroke: var(--ink-2);
		stroke-width: 1;
	}
	.tip rect {
		fill: var(--slate);
	}
	.tip text {
		fill: var(--lamp);
		font-size: 13px;
		font-family: var(--body);
	}
	.tip .strong {
		font-weight: 600;
	}
	details {
		margin-top: 4px;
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
