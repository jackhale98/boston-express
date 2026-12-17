<script lang="ts">
	// Stations against the network average: a stem from the average to each station's dot, blue when
	// the station does better than the network, amber when worse. Position carries the value; the colour
	// and the words in the legend repeat which side it falls on.
	let {
		rows,
		avg,
		label,
		format,
		avgLabel = 'Network average'
	}: {
		rows: { key: string; label: string; href?: string; value: number; note?: string }[];
		avg: number;
		label: string;
		format: (v: number) => string;
		avgLabel?: string;
	} = $props();

	const lo = $derived(Math.min(avg, ...rows.map((r) => r.value)));
	const hi = $derived(Math.max(avg, ...rows.map((r) => r.value)));
	const pad = $derived(Math.max(0.005, (hi - lo) * 0.06));
	const pos = (v: number) => `${((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100}%`;
	const avgAt = $derived(pos(avg));
	const avgF = $derived((avg - (lo - pad)) / (hi - lo + 2 * pad));
</script>

<figure>
	<div class="legend small">
		<span><i class="sw above"></i>Better than the network</span>
		<span><i class="sw below"></i>Worse than the network</span>
	</div>
	<ol class="dp" aria-label={label} style:--avg={avgAt}>
		<li class="ref" aria-hidden="true"><div class="row"><div class="plot"><span class="reflabel small muted" style:left={avgAt} style:transform="translateX({avgF < 0.3 ? -8 : avgF > 0.7 ? -92 : -50}%)">{avgLabel}, {format(avg)}</span></div><span class="val"></span></div></li>
		{#each rows as r (r.key)}
			{@const up = r.value >= avg}
			<li title="{r.label}: {format(r.value)}{r.note ? `, ${r.note}` : ''}">
				<div class="name">{#if r.href}<a href={r.href}>{r.label}</a>{:else}{r.label}{/if}</div>
				<div class="row">
					<div class="plot">
						<span
							class="stem"
							class:above={up}
							class:below={!up}
							style:left={up ? avgAt : pos(r.value)}
							style:right={up ? `calc(100% - ${pos(r.value)})` : `calc(100% - ${avgAt})`}
						></span>
						<span class="dot" class:above={up} class:below={!up} style:left={pos(r.value)}></span>
					</div>
					<span class="val num">{format(r.value)}</span>
				</div>
			</li>
		{/each}
	</ol>
	<details>
		<summary class="small muted">Show as a table</summary>
		<table class="small">
			<thead><tr><th>Station</th><th>On schedule</th><th>Against the network</th></tr></thead>
			<tbody>
				{#each rows as r (r.key)}
					<tr>
						<td>{r.label}</td>
						<td class="num">{format(r.value)}</td>
						<td class="num">{r.value >= avg ? '+' : '−'}{Math.abs(Math.round((r.value - avg) * 1000) / 10)} points</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</details>
</figure>

<style>
	figure {
		margin: 8px 0 0;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 16px;
		margin-bottom: 6px;
	}
	.sw {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		margin-right: 6px;
		vertical-align: -1px;
	}
	.sw.above,
	.dot.above,
	.stem.above {
		background: var(--above);
	}
	.sw.below,
	.dot.below,
	.stem.below {
		background: var(--below);
	}
	.dp {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 2px solid var(--ink);
		position: relative;
	}
	.dp li {
		padding: 5px 0 7px;
		border-bottom: 1px solid var(--rule);
	}
	.dp li.ref {
		padding: 4px 0;
		border-bottom: 0;
	}
	.reflabel {
		position: absolute;
		top: -2px;
		white-space: nowrap;
		background: var(--paper);
		padding: 0 4px;
		z-index: 1;
	}
	.ref .plot {
		height: 18px;
	}
	.name {
		line-height: 1.3;
		margin-bottom: 3px;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.plot {
		position: relative;
		flex: 1;
		height: 14px;
	}
	/* The network average: a dashed reference line through every row. */
	.plot::before {
		content: '';
		position: absolute;
		left: var(--avg);
		top: -6px;
		bottom: -8px;
		border-left: 1.5px dashed var(--ink-2);
	}
	.stem {
		position: absolute;
		top: 6px;
		height: 2px;
	}
	.dot {
		position: absolute;
		top: 2px;
		width: 10px;
		height: 10px;
		margin-left: -5px;
		border-radius: 50%;
		box-shadow: 0 0 0 2px var(--paper);
	}
	.val {
		width: 3.2em;
		text-align: right;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
	}
	details {
		margin-top: 6px;
	}
	table {
		border-collapse: collapse;
		margin-top: 6px;
		width: 100%;
	}
	td,
	th {
		padding: 3px 10px 3px 0;
		text-align: left;
		border-bottom: 1px solid var(--rule);
	}
</style>
