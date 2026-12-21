<script lang="ts" module>
	import type { StoryLine } from '../engine';

	/**
	 * Which station of `stations` each line happened at, in time order: a station passed twice (a train that
	 * turned back, say) takes the visit after the last one placed. -1 for a station not on the strip.
	 */
	export function placeLines(stations: string[], lines: StoryLine[]): number[] {
		let at = 0;
		return lines.map((l) => {
			let i = stations.indexOf(l.station, at);
			if (i < 0) i = stations.indexOf(l.station);
			if (i >= 0) at = i;
			return i;
		});
	}
</script>

<script lang="ts">
	// A route as a row of stations, with the cargo where it is and the trip's story marked above the stations
	// where each thing happened, a dot in the colour of the most telling thing there. Tapping a mark picks its
	// station; the caller says what happened there.
	import { headline, TONE_INK } from './storyInk';

	let {
		stations,
		name,
		lines = [],
		crates = [],
		via,
		picked = null,
		active = null,
		onpick,
		label
	}: {
		stations: string[];
		name: (id: string) => string;
		lines?: StoryLine[];
		crates?: { index: number; moving?: boolean; title?: string }[];
		via?: string;
		/** The station picked (an index into `stations`), drawn ringed. */
		picked?: number | null;
		/** The line being shown (an index into `lines`), whose mark is drawn ringed. */
		active?: number | null;
		onpick?: (index: number) => void;
		label: string;
	} = $props();

	const last = $derived(Math.max(1, stations.length - 1));
	const pos = (i: number) => `${(i / last) * 100}%`;
	const placed = $derived(placeLines(stations, lines));
	/** One mark a station: what happened there (taken in goes without saying), the most telling first. */
	const marks = $derived.by(() => {
		const by = new Map<number, { lines: StoryLine[]; ids: number[] }>();
		lines.forEach((l, k) => {
			const i = placed[k];
			if (i < 0 || l.code === 'k') return;
			const m = by.get(i) ?? { lines: [], ids: [] };
			m.lines.push(l);
			m.ids.push(k);
			by.set(i, m);
		});
		return [...by].map(([index, m]) => ({ index, top: headline(m.lines), more: m.lines.length > 1, ids: m.ids }));
	});
</script>

<div class="story-strip" class:marked={marks.length > 0}>
	{#if marks.length}
		<div class="marks">
			{#each marks as m (m.index)}
				<button
					class="mark"
					class:on={picked === m.index || (active !== null && m.ids.includes(active))}
					style:left={pos(m.index)}
					onclick={() => onpick?.(m.index)}
					aria-label="{name(stations[m.index])}: {m.top.text}{m.more ? ', and more' : ''}"
					title={m.top.short}
				>
					<span class="pip {m.top.tone}" style:--tone={TONE_INK[m.top.tone]} aria-hidden="true"></span>
					{#if m.more}<span class="more" aria-hidden="true"></span>{/if}
				</button>
			{/each}
		</div>
	{/if}
	<div class="strip" role="img" aria-label={label}>
		<div class="rail"></div>
		{#each stations as st, i (st + i)}
			<span class="stop" class:end={i === 0 || i === stations.length - 1} class:via={st === via} style:left={pos(i)} title={name(st)}></span>
		{/each}
		{#each crates as c, k (k)}
			<span class="crate" class:moving={c.moving} style:left={pos(c.index)} title={c.title}></span>
		{/each}
	</div>
	<div class="ends small muted"><a class="stn" href="#/station/{stations[0]}">{name(stations[0])}</a><a class="stn" href="#/station/{stations[stations.length - 1]}">{name(stations[stations.length - 1])}</a></div>
</div>

<style>
	.story-strip {
		margin: 4px 0 0;
	}
	.marks {
		position: relative;
		height: 22px;
		margin: 0 8px;
	}
	.mark {
		position: absolute;
		bottom: 1px;
		width: 22px;
		height: 21px;
		margin-left: -11px;
		padding: 2px 3px;
		border: 1px solid transparent;
		border-radius: 3px;
		background: var(--paper);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.mark.on {
		border-color: var(--ink);
	}
	.mark:focus-visible {
		outline: 2px solid var(--brass);
	}
	/* A plain beat a ring, anything that went well or badly a filled dot in its colour. */
	.pip {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		border: 2px solid var(--tone);
		background: var(--tone);
	}
	.pip.info {
		background: var(--paper);
	}
	.pip.bad {
		width: 12px;
		height: 12px;
	}
	.more {
		position: absolute;
		right: -1px;
		top: 0;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--ink-2);
	}
	.strip {
		position: relative;
		height: 22px;
		margin: 0 8px;
	}
	.rail {
		position: absolute;
		left: 0;
		right: 0;
		top: 10px;
		height: 3px;
		background: var(--ink-2);
	}
	.stop {
		position: absolute;
		top: 7px;
		width: 9px;
		height: 9px;
		margin-left: -4.5px;
		border-radius: 50%;
		background: var(--paper);
		border: 2px solid var(--ink-2);
	}
	.stop.end {
		border-color: var(--ink);
		width: 11px;
		height: 11px;
		margin-left: -5.5px;
		top: 6px;
	}
	.stop.via {
		background: var(--brass);
	}
	.crate {
		position: absolute;
		top: 2px;
		width: 14px;
		height: 14px;
		margin-left: -7px;
		background: var(--brass);
		border: 2px solid var(--slate);
		transition: left 0.6s ease;
	}
	.crate.moving {
		transition: left 8s linear;
	}
	.ends {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 4px;
	}
	@media (prefers-reduced-motion: reduce) {
		.crate,
		.crate.moving {
			transition: none;
		}
	}
</style>
