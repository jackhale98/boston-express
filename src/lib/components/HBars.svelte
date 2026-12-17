<script lang="ts" module>
	export interface BarRow {
		key: string;
		label: string;
		href?: string;
		/** Line colours shown as small dots beside the name (identity, not value). */
		marks?: string[];
		value: number;
		/** The one number printed at the bar's tip. */
		text: string;
		/** A quieter second line under the bar. */
		sub?: string;
		/** Optional range drawn under the bar on its own scale (e.g. good / typical / slow run). */
		range?: { lo: number; mid: number; hi: number };
		/** Extra cells for the table view, in the order of `columns` after the first two. */
		cells?: string[];
	}
</script>

<script lang="ts">
	// Horizontal bars, one row per item: the name above its bar, the value at the bar's tip.
	// Names sit on their own line so long station names never squeeze the bars on a phone.
	let {
		rows,
		label,
		columns,
		max,
		rangeMax,
		rangeLabel
	}: {
		rows: BarRow[];
		label: string;
		/** Table headers: name, value, then any extra cells. */
		columns: string[];
		max?: number;
		rangeMax?: number;
		rangeLabel?: (r: { lo: number; mid: number; hi: number }) => string;
	} = $props();

	const top = $derived(max ?? Math.max(1, ...rows.map((r) => r.value)));
	const rtop = $derived(rangeMax ?? Math.max(1, ...rows.map((r) => r.range?.hi ?? 0)));
	const pct = (v: number, m: number) => `${Math.max(0, Math.min(1, v / m)) * 100}%`;
</script>

<figure>
	<ol class="hb" aria-label={label}>
		{#each rows as r (r.key)}
			<li title={`${r.label}: ${r.text}${r.sub ? `. ${r.sub}` : ''}`}>
				<div class="name">
					{#each r.marks ?? [] as c, i (i)}<span class="mark" style:background={c}></span>{/each}
					{#if r.href}<a href={r.href}>{r.label}</a>{:else}{r.label}{/if}
				</div>
				<div class="track">
					{#if r.value > 0}<span class="bar" style:--w={Math.max(0, Math.min(1, r.value / top))}></span>{/if}
					<span class="val num">{r.text}</span>
				</div>
				{#if r.range}
					<div class="range" aria-hidden="true">
						<span class="span" style:left={pct(r.range.lo, rtop)} style:width={pct(r.range.hi - r.range.lo, rtop)}></span>
						<span class="tick lo" style:left={pct(r.range.lo, rtop)}></span>
						<span class="dot" style:left={pct(r.range.mid, rtop)}></span>
						<span class="tick hi" style:left={pct(r.range.hi, rtop)}></span>
					</div>
					{#if rangeLabel}<div class="sub small muted">{rangeLabel(r.range)}</div>{/if}
				{/if}
				{#if r.sub}<div class="sub small muted">{r.sub}</div>{/if}
			</li>
		{/each}
	</ol>
	<details>
		<summary class="small muted">Show as a table</summary>
		<table class="small">
			<thead><tr>{#each columns as c (c)}<th>{c}</th>{/each}</tr></thead>
			<tbody>
				{#each rows as r (r.key)}
					<tr><td>{r.label}</td><td class="num">{r.text}</td>{#each r.cells ?? [] as c, i (i)}<td class="num">{c}</td>{/each}</tr>
				{/each}
			</tbody>
		</table>
	</details>
</figure>

<style>
	figure {
		margin: 8px 0 0;
	}
	.hb {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.hb li {
		padding: 6px 0 8px;
		border-bottom: 1px solid var(--rule);
	}
	.hb li:first-child {
		border-top: 2px solid var(--ink);
	}
	.name {
		line-height: 1.3;
		margin-bottom: 4px;
		overflow-wrap: anywhere;
	}
	.mark {
		display: inline-block;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		margin-right: 4px;
		vertical-align: 1px;
		box-shadow: 0 0 0 1px var(--paper);
	}
	.mark:last-of-type {
		margin-right: 7px;
	}
	.track {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	/* The bar takes its share of the row, leaving room for the number at its tip. */
	.bar {
		display: block;
		height: 12px;
		width: calc((100% - 5.5em) * var(--w));
		min-width: 2px;
		background: var(--brass);
		border-radius: 0 4px 4px 0;
	}
	.val {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		white-space: nowrap;
	}
	.range {
		position: relative;
		height: 12px;
		margin: 6px calc(5.5em + 8px) 0 0;
		border-left: 1px solid var(--rule);
	}
	.range::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: 50%;
		border-top: 1px solid var(--rule);
	}
	.range .span {
		position: absolute;
		top: 5px;
		height: 2px;
		background: var(--ink-2);
	}
	.range .tick {
		position: absolute;
		top: 2px;
		width: 2px;
		height: 8px;
		margin-left: -1px;
		background: var(--ink-2);
	}
	.range .dot {
		position: absolute;
		top: 1px;
		width: 10px;
		height: 10px;
		margin-left: -5px;
		border-radius: 50%;
		background: var(--ink);
		box-shadow: 0 0 0 2px var(--paper);
	}
	.sub {
		margin-top: 3px;
		line-height: 1.35;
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
