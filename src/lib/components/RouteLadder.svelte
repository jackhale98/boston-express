<script lang="ts">
	// A job's route as a ladder of lines: each train a column, read top to bottom in the order it runs,
	// showing only the stops it rides, with the stop before and after faded for bearings. The next line
	// starts level with the stop where the cargo changes, so a change is a straight line across. Lines
	// alternate between two columns, which is what fits on a phone.
	import type { Leg } from '#lib/game/routing.ts';
	import { WALK, cartWords } from '#lib/game/routing.ts';
	import { live } from '#lib/live.svelte.ts';
	import { network, routeById } from '#lib/network.svelte.ts';
	import type { StoryLine } from '#lib/game/engine.ts';
	import StoryGlyph, { TONE_INK } from '#lib/game/ui/StoryGlyph.svelte';

	let {
		legs,
		cargo,
		labelFrom = 'Load here',
		labelTo = 'Deliver here',
		blocked = null,
		marks = {}
	}: {
		legs: Leg[];
		/** Where the cargo is now: an index into `legs`, the station it's at, and the train it rides, if any. */
		cargo?: { leg: number; at: string; vehicleId?: string } | null;
		labelFrom?: string;
		labelTo?: string;
		/** A route that can't run yet: these legs (indices into `legs`) and stations are why, named by `tag`. */
		blocked?: { legs: number[]; stations: string[]; tag: string } | null;
		/** The trip's story so far, station by station: a small mark for each thing that happened there. */
		marks?: Record<string, StoryLine[]>;
	} = $props();
	/** The marks at a station, one of each kind (the latest). */
	const marksAt = (id: string | undefined) => {
		const all = (id && marks[id]) || [];
		return all.filter((l, i) => !all.slice(i + 1).some((x) => x.code === l.code));
	};
	const legBlocked = (i: number) => !!blocked?.legs.includes(i);
	const stationBlocked = (id: string | undefined) => !!id && !!blocked?.stations.includes(id);

	const net = $derived(network.net);
	const name = (id: string) => net?.stations[id]?.name ?? id;
	/** More stops than this between boarding and getting off fold into one "n more stops" row. */
	const FOLD = 4;
	let unfolded = $state<Record<number, boolean>>({});

	type Kind = 'faded' | 'end' | 'stop' | 'fold';
	interface Cell {
		row: number;
		col: 0 | 1;
		leg: number;
		kind: Kind;
		id?: string;
		/** Rail drawn above and below the dot. */
		up: 'solid' | 'faded' | null;
		down: 'solid' | 'faded' | null;
		note?: string;
		count?: number;
	}
	interface Change {
		row: number;
		caption: string;
		/** The station on column 0's rail when it isn't the same station as column 1's. */
		leftName?: string;
		leftId?: string;
		/** The cart between the two lines is the blocked part. */
		blocked?: boolean;
	}
	interface Head {
		row: number;
		col: 0 | 1;
		leg: number;
		routeId: string;
		toward: string;
		minutes: number;
	}

	/** The line's stop before `from` and after `to`, in the direction this leg runs. */
	function neighbours(g: Leg): { before?: string; after?: string } {
		for (const p of net?.patterns ?? []) {
			if (p.routeId !== g.routeId) continue;
			const i = p.stops.indexOf(g.from),
				j = p.stops.indexOf(g.to, i + 1);
			if (i < 0 || j < 0) continue;
			return { before: p.stops[i - 1], after: p.stops[j + 1] };
		}
		return {};
	}

	const layout = $derived.by(() => {
		const cells: Cell[] = [];
		const changes: Change[] = [];
		const heads: Head[] = [];
		const used = new Set<string>();
		const free = (row: number, col: number) => row >= 0 && !used.has(`${row}:${col}`);
		const put = (c: Cell) => {
			cells.push(c);
			used.add(`${c.row}:${c.col}`);
		};
		let rail = 0;
		let lastEnd: { row: number; col: 0 | 1; station: string } | null = null;
		let pendingWalk: Leg | null = null;
		let pendingWalkIdx = -1;
		let lead: Leg | null = null;
		let tail: Leg | null = null;
		const railIdx: number[] = [];
		legs.forEach((g, i) => {
			if (g.routeId !== WALK) railIdx.push(i);
		});
		if (!net || !railIdx.length) return { cells, changes, heads, rows: 0, lead: legs[0] ?? null, tail: null };
		if (railIdx[0] > 0) lead = legs[0];
		if (railIdx[railIdx.length - 1] < legs.length - 1) tail = legs[legs.length - 1];
		legs.forEach((g, i) => {
			if (g.routeId === WALK) {
				if (lastEnd) {
					pendingWalk = g;
					pendingWalkIdx = i;
				}
				return;
			}
			const col = (rail % 2) as 0 | 1;
			const { before, after } = neighbours(g);
			const mids = g.stops.slice(1, -1);
			const fold = mids.length > FOLD && !unfolded[i] && !(cargo && cargo.leg === i && mids.includes(cargo.at));
			const board = lastEnd ? lastEnd.row : 2;
			const first = rail === 0;
			const route = routeById(net, g.routeId);
			// Header two rows above boarding (one if the faded stop is left out), where the column is free.
			const headRow = before && free(board - 1, col) ? board - 2 : board - 1;
			if (free(headRow, col))
				heads.push({ row: headRow, col, leg: i, routeId: g.routeId, toward: route?.directionDestinations[directionOf(g)] ?? '', minutes: Math.round(g.minutes) });
			if (before && free(board - 1, col)) put({ row: board - 1, col, leg: i, kind: 'faded', id: before, up: null, down: 'faded' });
			put({ row: board, col, leg: i, kind: 'end', id: g.from, up: before && free(board - 1, col) ? 'faded' : null, down: 'solid', note: first ? labelFrom : undefined });
			if (lastEnd) {
				const w = pendingWalk as Leg | null;
				const same = lastEnd.station === g.from || name(lastEnd.station) === name(g.from);
				const caption = w
					? `${cartWords(w, net)}, ${Math.max(1, Math.round(w.minutes))} min`
					: 'Change trains';
				// Column one's stop is named on the wire when it's a different station from column two's.
				const leftStation = col === 0 ? g.from : lastEnd.station;
				changes.push({ row: board, caption, leftName: same ? undefined : name(leftStation), leftId: leftStation, blocked: !!w && legBlocked(pendingWalkIdx) });
				pendingWalk = null;
			}
			let row = board + 1;
			if (fold) {
				put({ row, col, leg: i, kind: 'fold', up: 'solid', down: 'solid', count: mids.length });
				row++;
			} else {
				for (const m of mids) put({ row: row++, col, leg: i, kind: 'stop', id: m, up: 'solid', down: 'solid' });
			}
			const last = rail === railIdx.length - 1;
			put({ row, col, leg: i, kind: 'end', id: g.to, up: 'solid', down: after && last ? 'faded' : null, note: last ? labelTo : undefined });
			// The stop after only at the end of the journey: mid-journey that space belongs to the next line.
			if (after && last) put({ row: row + 1, col, leg: i, kind: 'faded', id: after, up: 'faded', down: null });
			lastEnd = { row, col, station: g.to };
			rail++;
		});
		const rows = Math.max(...cells.map((c) => c.row), ...heads.map((h) => h.row)) + 1;
		const top = Math.min(...cells.map((c) => c.row), ...heads.map((h) => h.row));
		for (const c of cells) c.row -= top;
		for (const c of changes) c.row -= top;
		for (const h of heads) h.row -= top;
		return { cells, changes, heads, rows: rows - top, lead, tail };
	});

	/** The direction a leg runs, read from the patterns. */
	function directionOf(g: Leg): number {
		for (const p of net?.patterns ?? []) {
			if (p.routeId !== g.routeId) continue;
			const i = p.stops.indexOf(g.from),
				j = p.stops.indexOf(g.to, i + 1);
			if (i >= 0 && j >= 0) return p.direction;
		}
		return 0;
	}

	const colorOf = (routeId: string) => (net ? routeById(net, routeId)?.color : undefined) ?? 'var(--ink)';
	const textColorOf = (routeId: string) => (net ? routeById(net, routeId)?.textColor : undefined) ?? 'var(--paper)';

	/** Where to draw the crate: on a station's row, or between it and the stop above when the train is moving. */
	const crate = $derived.by(() => {
		if (!cargo) return null;
		const v = cargo.vehicleId ? live.vehicles[cargo.vehicleId] : undefined;
		const onLeg = (id: string | null | undefined) => layout.cells.find((c) => c.leg === cargo.leg && c.id === id);
		if (v?.stop) {
			const c = onLeg(v.stop);
			if (c) return { row: c.row, col: c.col, between: v.status !== 'STOPPED_AT' };
			// Somewhere among the stops folded into "9 more stops": the crate sits on that fold.
			const fold = layout.cells.find((x) => x.leg === cargo.leg && x.kind === 'fold');
			if (fold && legs[cargo.leg]?.stops.slice(1, -1).includes(v.stop)) return { row: fold.row, col: fold.col, between: false };
		}
		// Otherwise where it was loaded, on this leg's own column (a change station appears on both lines).
		const c = onLeg(cargo.at) ?? layout.cells.find((x) => x.id === cargo.at && x.kind === 'end');
		return c ? { row: c.row, col: c.col, between: false } : null;
	});
	// The grid's columns: rail, label, rail, label.
	const gc = (col: 0 | 1) => (col === 0 ? 1 : 3);
</script>

{#if net}
	{#if layout.lead}
		{@const w = layout.lead}
		<p class="walk small" class:blocked={legBlocked(0)}>
			{cartWords(w, net)} from {name(w.from)}{#if w.shuttle} to {name(w.to)}{/if}, {Math.max(1, Math.round(w.minutes))} min{#if legBlocked(0)}<span class="tag">{blocked?.tag}</span>{/if}
		</p>
	{/if}
	<div class="ladder" class:single={!layout.cells.some((c) => c.col === 1)} style:grid-template-rows="repeat({layout.rows}, auto)" role="group" aria-label="Route, stop by stop">
		{#each layout.heads as h (h.leg)}
			{@const r = routeById(net, h.routeId)}
			<a class="head" class:blocked={legBlocked(h.leg)} href="#/line/{h.routeId}" style:grid-row={h.row + 1} style:grid-column="{gc(h.col)} / span 2" title="See the whole line">
				<span class="bullet" style:background={colorOf(h.routeId)} style:color={textColorOf(h.routeId)}>{r?.short}</span>
				<span class="head-text"
					><b>{r?.name}</b>{#if legBlocked(h.leg)}<span class="tag">{blocked?.tag}</span>{:else if h.toward}<span class="toward">toward {h.toward}</span>{/if}</span
				>
			</a>
		{/each}
		{#each layout.cells as c (`${c.leg}:${c.row}`)}
			{@const color = colorOf(legs[c.leg].routeId)}
			<div
				class="rail {c.kind}"
				class:blocked={legBlocked(c.leg)}
				style:grid-row={c.row + 1}
				style:grid-column={gc(c.col)}
				style:--line={color}
				class:up-solid={c.up === 'solid'}
				class:up-faded={c.up === 'faded'}
				class:down-solid={c.down === 'solid'}
				class:down-faded={c.down === 'faded'}
				aria-hidden="true"
			>
				{#if c.kind !== 'fold'}<span class="dot"></span>{/if}
				{#if crate && crate.row === c.row && crate.col === c.col}
					<span class="crate" class:between={crate.between} title="Your cargo"></span>
				{/if}
			</div>
			{#if !(c.col === 0 && layout.changes.some((x) => x.row === c.row))}
				<div class="label {c.kind}" class:blocked={stationBlocked(c.id)} style:grid-row={c.row + 1} style:grid-column={gc(c.col) + 1}>
					{#if c.kind === 'fold'}
						<button class="fold-btn" onclick={() => (unfolded = { ...unfolded, [c.leg]: true })}>{c.count} more stops</button>
					{:else}
						<a class="name" href="#/station/{c.id}">{name(c.id!)}</a>
						{#if stationBlocked(c.id)}<span class="tag">{blocked?.tag}</span>{/if}
						{#if c.note}<span class="note">{c.note}</span>{/if}
						{#if c.kind !== 'faded' && marksAt(c.id).length}
							<span class="marks">
								{#each marksAt(c.id) as l (l.code)}<span class="mk" title={l.text} style:color={l.tone === 'info' ? undefined : TONE_INK[l.tone]}><StoryGlyph line={l} size={13} />{l.short}{#if l.lasted}, {l.lasted} min{/if}</span>{/each}
							</span>
						{/if}
						{#if c.kind === 'end' && c.col === 1 && layout.changes.some((x) => x.row === c.row)}<span class="note">Change here</span>{/if}
					{/if}
				</div>
			{/if}
		{/each}
		{#each layout.changes as x (x.row)}
			<!-- Above and below the wire hold the same two texts, one hidden in each, so the wire sits exactly halfway, level with the dots. -->
			<div class="change" class:blocked={x.blocked} style:grid-row={x.row + 1} style:grid-column="2">
				<div class="half above">
					<span class="left">{#if x.leftName}<a href="#/station/{x.leftId}">{x.leftName}</a>{/if}</span>
					<span class="caption" aria-hidden="true">{x.caption}</span>
				</div>
				<span class="wire" aria-hidden="true"></span>
				<div class="half below">
					<span class="left" aria-hidden="true">{x.leftName ?? ''}</span>
					<span class="caption">{x.caption}{#if x.blocked}<span class="tag">{blocked?.tag}</span>{/if}</span>
				</div>
			</div>
		{/each}
	</div>
	{#if layout.tail}
		{@const w = layout.tail}
		<p class="walk small" class:blocked={legBlocked(legs.length - 1)}>
			Then {w.shuttle ? 'by replacement bus' : cartWords(w, net).replace(/^Hand truck/, 'by hand truck').replace(/^Porter’s cart/, 'by porter’s cart')} to {name(w.to)}, {Math.max(1, Math.round(w.minutes))} min{#if legBlocked(legs.length - 1)}<span class="tag">{blocked?.tag}</span>{/if}
		</p>
	{/if}
{/if}

<style>
	/* The part of a route that can't run yet: the line greyed and hatched, with a tag saying why. */
	.tag {
		display: inline-block;
		width: fit-content;
		align-self: flex-start;
		margin-left: 6px;
		padding: 0 6px;
		border: 1px solid var(--caution);
		color: var(--caution);
		font-family: var(--body);
		font-size: 0.75rem;
		font-weight: 600;
		line-height: 1.5;
		white-space: nowrap;
		vertical-align: 1px;
	}
	.rail.blocked {
		--line: color-mix(in srgb, var(--ink) 30%, var(--paper)) !important;
		filter: grayscale(1);
		opacity: 0.6;
	}
	.head.blocked .bullet {
		filter: grayscale(1);
		opacity: 0.6;
	}
	.label.blocked .name {
		text-decoration: line-through 2px var(--caution);
	}
	.change.blocked .wire {
		border-color: var(--caution) !important;
	}
	.walk.blocked {
		color: var(--caution);
	}
	.ladder {
		display: grid;
		grid-template-columns: 26px minmax(0, 1fr) 26px minmax(0, 1fr);
		column-gap: 8px;
		margin: 8px 0 4px;
	}
	/* One line only: its names get the whole width. */
	.ladder.single {
		grid-template-columns: 26px minmax(0, 1fr);
	}
	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 2px 0 8px;
		text-decoration: none;
		color: var(--ink);
		min-width: 0;
	}
	.bullet {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 26px;
		height: 26px;
		padding: 0 4px;
		border-radius: 999px;
		font-family: var(--display);
		font-weight: 800;
		font-size: 0.9rem;
		line-height: 1;
	}
	.head-text {
		display: flex;
		flex-direction: column;
		font-size: 0.85rem;
		line-height: 1.2;
		min-width: 0;
	}
	.toward {
		color: var(--ink-2);
	}
	.head-text b {
		font-family: var(--display);
		font-size: 0.95rem;
	}
	/* The rail: a dot on a line in the line's own colour; faded stretches before and after are dotted. */
	.rail {
		position: relative;
		min-height: 34px;
	}
	.rail::before,
	.rail::after {
		content: '';
		position: absolute;
		left: 50%;
		width: 4px;
		margin-left: -2px;
	}
	.rail::before {
		top: 0;
		bottom: 50%;
	}
	.rail::after {
		top: 50%;
		bottom: 0;
	}
	.up-solid::before,
	.down-solid::after {
		background: var(--line);
	}
	.up-faded::before,
	.down-faded::after {
		background: repeating-linear-gradient(to bottom, var(--rule) 0 3px, transparent 3px 7px);
	}
	.dot {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 8px;
		height: 8px;
		margin: -4px 0 0 -4px;
		border-radius: 50%;
		background: var(--paper);
		border: 2px solid var(--line);
		box-sizing: border-box;
		z-index: 1;
	}
	.end .dot {
		width: 16px;
		height: 16px;
		margin: -8px 0 0 -8px;
		border-width: 4px;
	}
	.faded .dot {
		border-color: var(--rule);
		width: 7px;
		height: 7px;
		margin: -3.5px 0 0 -3.5px;
	}
	.crate {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 16px;
		height: 12px;
		margin: -6px 0 0 -8px;
		background: var(--brass);
		border: 2px solid var(--ink);
		border-radius: 2px;
		z-index: 2;
	}
	.crate.between {
		top: 0;
	}
	.label {
		display: flex;
		flex-direction: column;
		justify-content: center;
		min-height: 34px;
		min-width: 0;
		line-height: 1.2;
		padding: 3px 0;
	}
	.name {
		overflow-wrap: anywhere;
	}
	.label.stop .name {
		font-size: 0.9rem;
		color: var(--ink-2);
	}
	.label.faded .name {
		font-size: 0.85rem;
		color: var(--ink-2);
		opacity: 0.75;
	}
	.label.end .name {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
	}
	.note {
		font-size: 0.8rem;
		color: var(--ink-2);
	}
	/* The trip's story at this station: small marks with a word or two each. */
	.marks {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 8px;
		margin-top: 1px;
	}
	.mk {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		font-size: 0.75rem;
		line-height: 1.3;
		color: var(--ink-2);
	}
	.fold-btn {
		align-self: flex-start;
		border: 0;
		padding: 2px 0;
		background: none;
		font: inherit;
		font-size: 0.85rem;
		color: var(--ink-2);
		text-decoration: underline dotted;
		cursor: pointer;
	}
	/* A change: a dashed wire from column one's stop across to column two's, the caption under it. */
	.change {
		display: grid;
		grid-template-rows: auto 2px auto;
		align-content: center;
		min-height: 52px;
		margin: 0 -8px;
	}
	.half {
		display: grid;
		padding: 0 10px;
	}
	.half > * {
		grid-area: 1 / 1;
	}
	.above {
		align-items: end;
		padding-bottom: 3px;
	}
	.below {
		align-items: start;
		padding-top: 4px;
	}
	.above .caption,
	.below .left {
		visibility: hidden;
	}
	.change .wire {
		margin: 0 -13px;
		border-top: 2px dashed var(--ink-2);
	}
	.change .left {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1rem;
		line-height: 1.15;
	}
	.change .caption {
		font-size: 0.8rem;
		line-height: 1.25;
		color: var(--ink-2);
		text-align: center;
	}
	.walk {
		margin: 6px 0;
		color: var(--ink-2);
	}
</style>
