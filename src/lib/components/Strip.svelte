<script lang="ts">
	// The line as a printed timetable column: stations down the page, trains as lanterns
	// in two lanes (one per direction). Bunched trains glow amber; our cargo shows as a crate.
	import { elevatorOutages, live, type Vehicle } from '../live.svelte';
	import { network, routeById, stripFor } from '../network.svelte';
	import { game } from '../game/store.svelte';
	import { cap, trainOn } from '../game/engine';
	import { isBusId } from '../netbuild';

	/** `only`: show just these stations (a stretch being ridden) and one either side. */
	let { routeId, only }: { routeId: string; only?: string[] } = $props();
	const ROW = 34;

	const net = $derived(network.net);
	const route = $derived(net ? routeById(net, routeId) : undefined);
	const strip = $derived(net ? stripFor(net, routeId) : { main: [], branches: [] });

	type Row = { kind: 'station'; id: string } | { kind: 'branch'; label: string };
	const allRows = $derived.by(() => {
		const out: Row[] = strip.main.map((id) => ({ kind: 'station' as const, id }));
		for (const b of strip.branches) {
			out.push({ kind: 'branch', label: `${b.label} branch, from ${net?.stations[b.after]?.name ?? ''}` });
			for (const id of b.stops) out.push({ kind: 'station', id });
		}
		return out;
	});
	// A stretch of the line: the stations asked for, one either side, and a branch's label when its stations show.
	const rows = $derived.by(() => {
		if (!only?.length) return allRows;
		const want = new Set(only);
		const keep = new Set<number>();
		allRows.forEach((r, i) => {
			if (r.kind !== 'station' || !want.has(r.id)) return;
			keep.add(i);
			for (const j of [i - 1, i + 1]) if (allRows[j]?.kind === 'station') keep.add(j);
		});
		allRows.forEach((r, i) => {
			if (r.kind === 'branch' && keep.has(i + 1)) keep.add(i);
		});
		return allRows.filter((_, i) => keep.has(i));
	});
	const rowOf = $derived(new Map(rows.flatMap((r, i) => (r.kind === 'station' ? [[r.id, i] as const] : []))));

	const cargoVehicles = $derived(
		new Set(
			(game.state?.shipments ?? []).flatMap((s) =>
				s.status === 'active' ? s.lots.filter((l) => l.state === 'riding' && l.vehicleId).map((l) => l.vehicleId!) : []
			)
		)
	);

	interface Placed {
		v: Vehicle;
		pos: number;
		bunched: boolean;
		quiet: boolean; // label hidden because another train sits right above it
	}
	const placed = $derived.by(() => {
		const out: Placed[] = [];
		for (const v of Object.values(live.vehicles)) {
			if (v.routeId !== routeId || !v.stop) continue;
			const i = rowOf.get(v.stop);
			if (i === undefined) continue;
			const step = v.status === 'STOPPED_AT' ? 0 : v.status === 'INCOMING_AT' ? 0.25 : 0.5;
			// Direction 0 runs down the page.
			const pos = v.direction === 0 ? i - step : i + step;
			out.push({ v, pos: Math.max(0, Math.min(rows.length - 1, pos)), bunched: false, quiet: false });
		}
		for (const d of [0, 1]) {
			const lane = out.filter((p) => p.v.direction === d).sort((a, b) => a.pos - b.pos);
			for (let k = 1; k < lane.length; k++) {
				// Not for buses: the stops drawn are only the big ones, often miles apart.
				if (!isBusId(routeId) && lane[k].pos - lane[k - 1].pos <= 1) lane[k].bunched = lane[k - 1].bunched = true;
				if (lane[k].pos - lane[k - 1].pos < 0.8) lane[k].quiet = true;
			}
		}
		return out;
	});
	const counts = $derived({
		0: placed.filter((p) => p.v.direction === 0).length,
		1: placed.filter((p) => p.v.direction === 1).length,
		bunched: placed.filter((p) => p.bunched).length
	});
	const lifts = $derived(new Set(elevatorOutages(live.alerts).flatMap((a) => a.stops)));
	const closed = $derived(
		new Set(
			live.alerts
				.filter((a) => !a.trains && a.routes.includes(routeId) && ['SUSPENSION', 'SHUTTLE', 'STATION_CLOSURE', 'STOP_CLOSURE'].includes(a.effect) && a.lifecycle !== 'UPCOMING')
				.flatMap((a) => a.stops)
		)
	);

	/** "train", "boat" or "bus", and their plurals. */
	const noun = (n: number) => {
		const m = route?.mode;
		const [one, many] = m === 'ferry' ? ['boat', 'boats'] : m === 'bus' ? ['bus', 'buses'] : ['train', 'trains'];
		return n === 1 ? one : many;
	};

	function crowd(v: Vehicle): string {
		const p = v.carriages.map((c) => c.pct).filter((x): x is number => x !== null);
		if (!p.length) return '';
		const avg = Math.round(p.reduce((a, b) => a + b, 0) / p.length);
		return `${avg}% full`;
	}
</script>

{#if route && rows.length}
	<div class="strip" style:--line={route.color} style:--rows={rows.length}>
		<!-- Which lane is which: left of the line runs down the page, right of it runs up. -->
		<ul class="heads">
			{#each [0, 1] as d (d)}
				<li>
					<svg class="arrow" viewBox="0 0 12 16" aria-hidden="true"><path d={d === 0 ? 'M6 1v12M1.5 8.5 6 13l4.5-4.5' : 'M6 15V3M1.5 7.5 6 3l4.5 4.5'} /></svg>
					<span class="dest">To {route.directionDestinations[d]}</span>
					{#if live.fresh && !live.silent.includes(routeId)}<span class="n">{counts[d as 0 | 1]} {noun(counts[d as 0 | 1])}, {d === 0 ? 'left of the line' : 'right of the line'}</span>{/if}
				</li>
			{/each}
		</ul>
		<div class="body" style:height="{rows.length * ROW}px">
			<div class="rail"></div>
			{#each rows as r, i (i)}
				<div class="row" style:top="{i * ROW}px">
					{#if r.kind === 'station'}
						<span class="tick" class:closed={closed.has(r.id)}></span>
						<a class="name" href="#/station/{r.id}">{net?.stations[r.id]?.name}</a>
						{#if lifts.has(r.id)}<span class="flag" title="Elevator out of service">lift out</span>{/if}
						{#if closed.has(r.id)}<span class="flag bad" title="Affected by a suspension or closure">closed</span>{/if}
					{:else}
						<span class="branch">{r.label}</span>
					{/if}
				</div>
			{/each}
			{#each placed as p (p.v.id)}
				<a
					class="train d{p.v.direction}"
					class:bunched={p.bunched}
					class:cargo={cargoVehicles.has(p.v.id)}
					class:timetable={p.v.source === 'timetable'}
					href="#/train/{p.v.id}"
					style:top="{p.pos * ROW + ROW / 2}px"
					title="{cap(trainOn(route.name, p.v.label))}{p.v.source === 'timetable' ? ', placed by the timetable,' : ''} to {p.v.headsign || route.directionDestinations[p.v.direction]}{crowd(p.v) ? ', ' + crowd(p.v) : ''}"
				>
					<span class="lamp"></span>
					<svg class="dir" viewBox="0 0 8 10" aria-hidden="true"><path d={p.v.direction === 0 ? 'M0 2h8L4 9z' : 'M0 8h8L4 1z'} /></svg>
					{#if !p.quiet}<span class="label num">{p.v.label.split('-')[0]}</span>{/if}
					{#if cargoVehicles.has(p.v.id)}<span class="crate" aria-label="Carrying your cargo"></span>{/if}
				</a>
			{/each}
		</div>
		<!-- What the marks mean: a key under the strip, naming only what is on it now. -->
		<ul class="key small muted">
			<li><span class="lamp" aria-hidden="true"></span>{route.mode === 'ferry' ? 'A boat' : route.mode === 'bus' ? 'A bus' : 'A train'}; the triangle points the way it's going</li>
			{#if counts.bunched}
				<li class="bunched"><span class="lamp" aria-hidden="true"></span>{counts.bunched} bunched, within a station of the one ahead</li>
			{/if}
			{#if placed.some((p) => p.v.source === 'timetable')}
				<li class="timetable"><span class="lamp" aria-hidden="true"></span>Placed by the timetable, not reported live</li>
			{/if}
			{#if placed.some((p) => cargoVehicles.has(p.v.id))}
				<li><span class="crate" aria-hidden="true"></span>Carrying your cargo</li>
			{/if}
		</ul>
	</div>
{:else if net}
	<p class="muted">No stations found for this line.</p>
{/if}

<style>
	.strip {
		--lane: 74px;
		position: relative;
	}
	.heads {
		list-style: none;
		margin: 0 0 10px;
		padding: 0;
		display: grid;
		gap: 4px;
	}
	.heads li {
		display: grid;
		grid-template-columns: 16px minmax(0, 1fr);
		column-gap: 8px;
		align-items: baseline;
	}
	.arrow {
		width: 12px;
		height: 16px;
		align-self: center;
		fill: none;
		stroke: var(--line);
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.dest {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		overflow-wrap: anywhere;
	}
	.n {
		grid-column: 2;
		font-size: 0.8rem;
		color: var(--ink-2);
	}
	.body {
		position: relative;
	}
	.rail {
		position: absolute;
		left: calc(var(--lane) + 6px);
		top: 10px;
		bottom: 10px;
		width: 6px;
		background: var(--line);
		border-radius: 3px;
	}
	.row {
		position: absolute;
		left: 0;
		right: 0;
		height: 34px;
		display: flex;
		align-items: center;
		gap: 8px;
		padding-left: calc(var(--lane) * 2 + 34px);
	}
	.tick {
		position: absolute;
		left: calc(var(--lane) + 2px);
		width: 14px;
		height: 14px;
		border-radius: 50%;
		background: var(--paper);
		border: 3px solid var(--line);
	}
	.tick.closed {
		background: var(--oxblood);
		border-color: var(--oxblood);
	}
	.name {
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.name:hover {
		text-decoration: underline;
	}
	.branch {
		font-family: var(--display);
		font-weight: 700;
		color: var(--ink-2);
		margin-left: calc(-1 * var(--lane) - 8px);
		background: var(--paper);
		padding-right: 6px;
	}
	.flag {
		font-size: 0.75rem;
		border: 1px solid var(--caution);
		color: var(--caution);
		border-radius: 2px;
		padding: 0 4px;
		white-space: nowrap;
	}
	.flag.bad {
		border-color: var(--oxblood);
		color: var(--oxblood);
	}
	.train {
		position: absolute;
		display: flex;
		align-items: center;
		gap: 4px;
		transform: translateY(-50%);
		transition: top 6s linear;
		text-decoration: none;
		font-size: 0.78rem;
		color: var(--ink);
	}
	.train.d0 {
		left: 0;
		width: var(--lane);
		justify-content: flex-end;
		flex-direction: row-reverse;
	}
	.train.d0 {
		flex-direction: row;
	}
	.train.d1 {
		left: calc(var(--lane) + 26px);
		width: var(--lane);
	}
	.dir {
		width: 8px;
		height: 10px;
		fill: var(--line);
		flex: none;
	}
	.train.d0 .dir {
		order: 3;
	}
	.label {
		white-space: nowrap;
		overflow: hidden;
	}
	.lamp {
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: var(--lamp);
		border: 2px solid var(--slate);
		box-shadow: 0 0 0 2px var(--line);
		flex: none;
	}
	.train.d0 .lamp {
		order: 2;
	}
	.train.d0 .crate {
		order: 0;
	}
	/* A boat placed from the timetable: an open lamp, since nobody reported it. */
	.timetable .lamp {
		background: var(--paper);
	}
	.bunched .lamp {
		background: var(--caution);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--caution) 45%, transparent);
	}
	.crate {
		width: 10px;
		height: 10px;
		background: var(--brass);
		border: 1.5px solid var(--slate);
		flex: none;
	}
	.cargo .label {
		font-weight: 600;
	}
	/* Zoomed in, the station names need the room: narrower lanes, and the car numbers (listed under the strip,
	   and on each train's own page) give way to the lamps and their arrows. */
	@media (max-width: 340px) {
		.strip {
			--lane: 30px;
		}
		.label {
			display: none;
		}
		.name {
			flex: 0 1 auto;
			min-width: 3.5em;
		}
		.flag {
			min-width: 0;
			overflow: hidden;
			text-overflow: ellipsis;
		}
	}
	.key {
		list-style: none;
		margin: 10px 0 0;
		padding: 0;
		display: grid;
		gap: 6px;
	}
	.key li {
		display: flex;
		align-items: center;
		gap: 10px;
	}
</style>
