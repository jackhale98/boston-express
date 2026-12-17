<script lang="ts">
	// A small line of a figure's history, month by month, with the latest month marked.
	let { values, label, width = 72, height = 22 }: { values: (number | null)[]; label: string; width?: number; height?: number } = $props();
	const pts = $derived(values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] !== null));
	const lo = $derived(Math.min(...pts.map((p) => p[1])));
	const hi = $derived(Math.max(...pts.map((p) => p[1])));
	const x = (i: number) => 3 + (i * (width - 6)) / Math.max(1, values.length - 1);
	const y = (v: number) => 3 + (height - 6) * (1 - (v - lo) / Math.max(1e-9, hi - lo));
	const d = $derived(pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(''));
	const last = $derived(pts.at(-1));
</script>

{#if pts.length >= 2}
	<svg {width} {height} viewBox="0 0 {width} {height}" role="img" aria-label={label}>
		<path {d} />
		{#if last}<circle cx={x(last[0])} cy={y(last[1])} r="3" />{/if}
	</svg>
{/if}

<style>
	svg {
		display: inline-block;
		vertical-align: middle;
		overflow: visible;
	}
	path {
		fill: none;
		stroke: var(--brass);
		stroke-width: 1.5;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	circle {
		fill: var(--brass);
		stroke: var(--paper);
		stroke-width: 1.5;
	}
</style>
