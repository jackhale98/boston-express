<script lang="ts">
	// The week as a printed grid: one row per day, one column per hour of service, each square
	// inked darker the more often trains kept to their planned gaps. Tap a square to read it;
	// the same numbers are in the table underneath.
	import { hourLabel, pct, WEEKDAYS } from '../history';

	let { week, label }: { week: (number | null)[][]; label: string } = $props();

	// Service-day order: 5 am through 1 am.
	const HOURS = [...Array.from({ length: 19 }, (_, i) => i + 5), 0, 1];
	const SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
	// Five steps of one ink, light to dark. Fixed breaks so a page read in March means what it did in June.
	const STEPS = [
		{ min: 0, label: 'under 75%', mix: 14 },
		{ min: 0.75, label: '75 to 85%', mix: 32 },
		{ min: 0.85, label: '85 to 90%', mix: 52 },
		{ min: 0.9, label: '90 to 95%', mix: 74 },
		{ min: 0.95, label: '95% or more', mix: 100 }
	];
	const stepOf = (v: number) => STEPS.findLastIndex((s) => v >= s.min);

	// Drawn at the width it's given, so the day and hour labels stay a readable size on a phone.
	let width = $state(360);
	const GAP = 2,
		LEFT = 40,
		TOP = 20;
	const CELL = $derived(Math.max(8, Math.min(26, (width - LEFT) / HOURS.length - GAP)));
	const W = $derived(LEFT + HOURS.length * (CELL + GAP));
	const H = $derived(TOP + 7 * (CELL + GAP));

	let pick = $state<{ d: number; h: number } | null>(null);
	const readout = $derived.by(() => {
		if (!pick) return 'Tap a square to read it.';
		const v = week[pick.d]?.[pick.h];
		const when = `${WEEKDAYS[pick.d]}s, ${hourLabel(pick.h)}`;
		return v === null || v === undefined ? `${when}: too few trains to say.` : `${when}: ${pct(v)} of departures on schedule.`;
	});
</script>

<figure bind:clientWidth={width}>
	<!-- Squares too small to tap aren't drawn: zoomed in, the grid scrolls sideways instead. -->
	<div class="pan">
	<svg width={W} height={H} viewBox="0 0 {W} {H}" role="img" aria-label={label}>
		{#each HOURS as h, i (h)}
			{#if i % 3 === 0}<text x={LEFT + i * (CELL + GAP) + CELL / 2} y="13" text-anchor="middle" class="ax">{hourLabel(h)}</text>{/if}
		{/each}
		{#each SHORT as d, di (d)}
			<text x={LEFT - 6} y={TOP + di * (CELL + GAP) + CELL / 2 + 5} text-anchor="end" class="ax">{d}</text>
			{#each HOURS as h, i (h)}
				{@const v = week[di]?.[h] ?? null}
				<rect
					x={LEFT + i * (CELL + GAP)}
					y={TOP + di * (CELL + GAP)}
					width={CELL}
					height={CELL}
					rx="2"
					class="cell"
					class:empty={v === null}
					class:on={pick?.d === di && pick?.h === h}
					style:fill={v === null ? undefined : `color-mix(in srgb, var(--brass) ${STEPS[stepOf(v)].mix}%, var(--paper))`}
					role="presentation"
					onclick={() => (pick = { d: di, h })}
					onmouseenter={() => (pick = { d: di, h })}
				/>
			{/each}
		{/each}
	</svg>
	</div>
	<p class="readout small" aria-live="polite">{readout}</p>
	<ul class="key small" aria-label="Key">
		{#each STEPS as s (s.label)}
			<li><span class="sw" style:background="color-mix(in srgb, var(--brass) {s.mix}%, var(--paper))"></span>{s.label}</li>
		{/each}
		<li><span class="sw empty"></span>few or no trains</li>
	</ul>
	<details>
		<summary class="small muted">Show as a table</summary>
		<div class="scroll">
			<table class="small">
				<thead>
					<tr><th></th>{#each HOURS as h (h)}<th>{hourLabel(h)}</th>{/each}</tr>
				</thead>
				<tbody>
					{#each SHORT as d, di (d)}
						<tr>
							<th>{d}</th>
							{#each HOURS as h (h)}{@const v = week[di]?.[h] ?? null}<td class="num">{v === null ? '' : Math.round(v * 100)}</td>{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="small muted">Percent of departures on schedule; blank where too few trains ran.</p>
	</details>
</figure>

<style>
	figure {
		margin: 0;
	}
	.pan {
		overflow-x: auto;
	}
	svg {
		display: block;
		touch-action: manipulation;
	}
	.ax {
		fill: var(--ink-2);
		font-size: 13px;
		font-family: var(--body);
	}
	.cell {
		cursor: pointer;
		stroke: transparent;
		stroke-width: 2;
	}
	.cell.empty {
		fill: transparent;
		stroke: var(--rule);
		stroke-width: 1;
		stroke-dasharray: 2 2;
	}
	.cell.on {
		stroke: var(--ink);
		stroke-dasharray: none;
	}
	.readout {
		margin: 6px 0 4px;
		min-height: 1.4em;
	}
	.key {
		list-style: none;
		padding: 0;
		margin: 0 0 6px;
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
		color: var(--ink-2);
	}
	.key li {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.sw {
		width: 12px;
		height: 12px;
		border-radius: 2px;
		display: inline-block;
	}
	.sw.empty {
		border: 1px dashed var(--rule);
	}
	.scroll {
		overflow-x: auto;
	}
	table {
		border-collapse: collapse;
		margin-top: 6px;
	}
	td,
	th {
		padding: 2px 6px 2px 0;
		text-align: right;
		font-weight: normal;
	}
	th:first-child {
		text-align: left;
	}
</style>
