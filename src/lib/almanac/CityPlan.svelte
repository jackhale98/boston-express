<script lang="ts">
	// The Almanac's Plan part for a city read through our server (New York): how long a trip takes hour by hour, by
	// the timetable kept on the phone (trip.ts), and how evenly a line's next trains are spaced, from the live
	// departures the station pages list, or the timetable when those can't be had.
	import Chip from '#lib/components/Chip.svelte';
	import RangeChart, { type RangeRow } from '#lib/components/RangeChart.svelte';
	import StationPicker, { type PickerLine } from '#lib/components/StationPicker.svelte';
	import { SERVER_URL } from '#lib/dispatcher.svelte.ts';
	import { clockWords } from '#lib/feed.ts';
	import { bandAt, headway, timetableAt, useSchedule, zoneOfCity } from '#lib/schedule.ts';
	import { hourWords } from '#lib/servicehours.ts';
	import { routeById, type Network, type Route } from '#lib/network.svelte.ts';
	import { dayKind, dayStart, gapsOf, hourTrip, nextDay, tripGraph, type DayKind, type HourTrip } from './trip.ts';

	let { net, cityId }: { net: Network; cityId: string } = $props();
	const zone = $derived(zoneOfCity(cityId));
	const MIN = 60_000;
	const HOUR = 3600_000;

	// ---------- stations ----------
	/** Lines grouped as riders know them: by colour on the subway, each railroad whole, the boats together. */
	function groupOf(r: Route): string {
		return r.mode === 'commuter' ? r.name.split(' ')[0] : r.mode === 'ferry' ? 'Ferry' : r.color;
	}
	const groups = $derived.by(() => {
		const m = new Map<string, Route[]>();
		for (const r of net.routes) if (r.mode !== 'bus') m.set(groupOf(r), [...(m.get(groupOf(r)) ?? []), r]);
		return m;
	});
	/** A line's own letters; an express running as "6X" goes by its line's. */
	const letters = (rs: Route[]) => [...new Set(rs.map((r) => r.short.replace(/^(.)X$/, '$1')))].join(' ');
	const pickerLines = $derived(
		[...groups].map(([id, rs]): PickerLine => {
			const whole = rs[0].mode === 'commuter' || rs[0].mode === 'ferry';
			return { id, short: whole ? id : letters(rs), name: whole ? id : rs.map((r) => r.name).join(', '), color: rs[0].color };
		})
	);
	const routesAt = (id: string) => [...new Set(net.stations[id]?.routes ?? [])].map((r) => routeById(net, r)).filter((r): r is Route => !!r && r.mode !== 'bus');
	const linesOf = (id: string) => [...new Set(routesAt(id).map(groupOf))];
	/** New York has four stations called 23 St: the lines tell them apart. */
	const names = $derived.by(() => {
		const count = new Map<string, number>();
		for (const s of Object.values(net.stations)) count.set(s.name, (count.get(s.name) ?? 0) + 1);
		return new Map(
			Object.values(net.stations).map((s) => {
				if (count.get(s.name) === 1) return [s.id, s.name];
				const rs = routesAt(s.id);
				const own = rs.filter((r) => r.mode !== 'commuter' && r.mode !== 'ferry');
				const whole = [...new Set(rs.filter((r) => !own.includes(r)).map(groupOf))];
				return [s.id, `${s.name} (${[letters(own), ...whole].filter(Boolean).join(' ')})`];
			})
		);
	});
	const name = (id: string) => names.get(id) ?? id;
	const plain = (id: string) => net.stations[id]?.name ?? id;
	const stations = $derived(
		Object.keys(net.stations)
			.filter((id) => routesAt(id).length)
			.sort((a, b) => name(a).localeCompare(name(b), 'en', { numeric: true }))
	);
	/** Where each city's page opens: a long ride with a change, and a busy platform. */
	const OPEN: Record<string, { from: string; to: string; at: string }> = { nyc: { from: 'nyc:631', to: 'nyc:H11', at: 'nyc:635' } };
	const first = (id: string | undefined, i: number) => (id && net.stations[id] ? id : (stations[i] ?? ''));

	// ---------- plan a trip ----------
	const g = $derived(tripGraph(net));
	// svelte-ignore state_referenced_locally
	let from = $state(first(OPEN[cityId]?.from, 0));
	// svelte-ignore state_referenced_locally
	let to = $state(first(OPEN[cityId]?.to, 1));
	const DAYS: [DayKind, string][] = [
		['weekday', 'Weekday'],
		['saturday', 'Saturday'],
		['sunday', 'Sunday']
	];
	const opened = Date.now();
	const today = $derived(dayKind(opened, zone));
	let kind = $state<DayKind | null>(null);
	const day = $derived(kind ?? today);
	/** The service day's hours, 4 am round to 3 am. */
	const HOURS = Array.from({ length: 24 }, (_, i) => (4 + i) % 24);
	const nowAt = $derived(Math.floor((opened - dayStart(opened, zone)) / HOUR) - 4);
	let pickedAt = $state<number | null>(null);
	const at = $derived(pickedAt ?? nowAt);
	const midnight = $derived(nextDay(day, opened, zone));
	const hourSpan = (i: number) => `${hourWords(HOURS[i])} to ${hourWords(HOURS[(i + 1) % 24])}`;
	const tripOf = (i: number) => (from && to && from !== to ? hourTrip(net, g, from, to, midnight + (4 + i) * HOUR) : null);
	// The whole day is two dozen searches: worked out an hour at a time between frames, once the hour asked for shows.
	let byHour = $state.raw<(HourTrip | null)[] | null>(null);
	$effect(() => {
		byHour = null;
		if (!from || !to || from === to) return;
		const [f, t, m, graph] = [from, to, midnight, g];
		const out: (HourTrip | null)[] = [];
		let timer: ReturnType<typeof setTimeout>;
		const next = () => {
			out.push(hourTrip(net, graph, f, t, m + (4 + out.length) * HOUR));
			if (out.length < 24) timer = setTimeout(next);
			else byHour = out;
		};
		timer = setTimeout(next, 60);
		return () => clearTimeout(timer);
	});
	const shown = $derived(byHour ? byHour[at] : tripOf(at));
	const rows = $derived((byHour ?? []).map((h, i): RangeRow | null => (h ? { label: hourWords(HOURS[i]), lo: h.lo, mid: h.mid, hi: h.hi } : null)));
	const mins = (v: number) => Math.max(1, Math.round(v));
	/** The trip as it's read down the page: a station once, however many of its platforms the way goes through. */
	const steps = $derived.by(() => {
		let last = '';
		return (shown?.trip.parts ?? []).map((p) => {
			const here = plain(p.from) === last ? '' : plain(p.from);
			last = plain(p.from);
			return { p, here, inside: last === plain(p.to) };
		});
	});
	function swap() {
		[from, to] = [to, from];
	}

	// ---------- spacing right now ----------
	interface Dep {
		routeId: string;
		direction: number;
		headsign: string;
		at: number;
	}
	// svelte-ignore state_referenced_locally
	let place = $state(first(OPEN[cityId]?.at, 0));
	let pickedLine = $state('');
	let pickedWay = $state<number | null>(null);
	let now = $state(Date.now());
	let deps = $state.raw<Dep[]>([]);
	/** The station the last answer was about, and whether there was one. */
	let depsFor = $state('');
	let reached = $state(true);
	const lines = $derived(routesAt(place));
	const line = $derived(lines.find((r) => r.id === pickedLine) ?? lines[0]);
	$effect(() => {
		const stop = place;
		const ask = async () => {
			now = Date.now();
			let got: Dep[] | null = null;
			try {
				if (!SERVER_URL) throw new Error('no Dispatcher is set up');
				const res = await fetch(`${SERVER_URL}/departures?city=${encodeURIComponent(cityId)}&stop=${encodeURIComponent(stop)}`, { signal: AbortSignal.timeout(12_000) });
				if (!res.ok) throw new Error(`the Dispatcher answered ${res.status}`);
				got = ((await res.json()) as { departures: Dep[] }).departures;
			} catch {
				got = null;
			}
			if (stop !== place) return;
			now = Date.now();
			reached = !!got;
			deps = got ?? [];
			depsFor = stop;
		};
		void ask();
		const timer = setInterval(() => !document.hidden && void ask(), 30_000);
		return () => clearInterval(timer);
	});
	const listed = $derived.by(() => {
		if (!line) return [];
		useSchedule(net.schedule, net.childToParent);
		return timetableAt(line.id, place, now - MIN / 2, now + 3 * HOUR);
	});
	const liveHere = $derived(depsFor === place ? deps.filter((d) => d.routeId === line?.id && d.at > now - MIN / 2) : []);
	const ways = $derived([...new Set([...liveHere.map((d) => d.direction), ...listed.filter((r) => r.deps.length || r.every).map((r) => r.dir)])].sort());
	const way = $derived(pickedWay !== null && ways.includes(pickedWay) ? pickedWay : (ways[0] ?? 0));
	const wayName = (d: number) => line?.directionNames?.[d] || (d ? 'Inbound' : 'Outbound');
	const board = $derived.by(() => {
		const live = liveHere.filter((d) => d.direction === way);
		const rows = listed.filter((r) => r.dir === way);
		const isLive = live.length > 0;
		const all = (isLive ? live.map((d) => ({ at: d.at, to: d.headsign })) : rows.flatMap((r) => r.deps.map((t) => ({ at: t, to: plain(r.to) })))).sort((a, b) => a.at - b.at);
		// As far ahead as it takes to see half a dozen trains.
		const span = [20, 30, 60, 120, 180].find((m) => all.filter((x) => x.at <= now + m * MIN).length >= 6) ?? ([20, 30, 60, 120, 180].find((m) => !all.length || all.at(-1)!.at <= now + m * MIN) ?? 180);
		const trains = all.filter((x) => x.at <= now + span * MIN);
		const next = line && rows.length ? Math.min(...rows.map((r) => headway(line.id, place, r.to, bandAt(now, zone), now) || Infinity)) : Infinity;
		const every = rows.find((r) => r.every)?.every ?? (Number.isFinite(next) ? next : null);
		const resumes = Math.min(...rows.map((r) => r.resumes ?? Infinity));
		return { isLive, span, trains, g: gapsOf(trains.map((x) => x.at)), every, resumes: Number.isFinite(resumes) ? resumes : null, to: [...new Set(all.slice(0, 12).map((x) => x.to))].slice(0, 2) };
	});
	const towards = $derived(board.to.length ? board.to : [...new Set(listed.filter((r) => r.dir === way).map((r) => plain(r.to)))].slice(0, 2));
	// The strip, drawn at the width it's given.
	let W = $state(340);
	const PAD = 14;
	const x = (t: number) => PAD + (Math.max(0, t - now) / (board.span * MIN)) * (W - 2 * PAD);
	const ticks = $derived([0, 0.5, 1].map((k) => k * board.span));
	/** A gap in minutes, a half shown where trains come that close. */
	const gapWords = (v: number) => (v < 1 ? '<1' : String(Math.round(v)));
</script>

<h2>Plan a trip</h2>
<div class="controls">
	<StationPicker label="From" bind:value={from} {stations} lines={pickerLines} {linesOf} {name} />
	<button class="btn small swap" onclick={swap} aria-label="Swap from and to">Swap</button>
	<StationPicker label="To" bind:value={to} {stations} lines={pickerLines} {linesOf} {name} />
</div>
{#if from === to}
	<p class="muted">Pick two different stations.</p>
{:else}
	<div class="seg" role="radiogroup" aria-label="Day of the week">
		{#each DAYS as [id, label] (id)}
			<button role="radio" aria-checked={day === id} onclick={() => (kind = id)}>{label}</button>
		{/each}
	</div>
	<label class="hour">
		<span class="when">{hourSpan(at)}{#if at === nowAt && day === today}<span class="tag">now</span>{/if}</span>
		<input type="range" min="0" max="23" step="1" value={at} aria-label="Hour of the day" aria-valuetext={hourSpan(at)} oninput={(e) => (pickedAt = +e.currentTarget.value)} />
	</label>
	{#if byHour && rows.some(Boolean)}
		<RangeChart {rows} on={at} loName="quick" label="Minutes from {name(from)} to {name(to)} by the hour it sets out" />
	{:else if !byHour}
		<div class="hold muted small" role="status">Timing the day…</div>
	{/if}
	{#if shown}
		<p class="total" aria-live="polite">
			<b class="num">{mins(shown.mid)} min</b>
			<span>
				{shown.trip.changes ? `${shown.trip.changes} change${shown.trip.changes > 1 ? 's' : ''}` : 'Direct'}{#if mins(shown.hi) > mins(shown.lo)}, {mins(shown.lo)} to {mins(shown.hi)} min{/if}
			</span>
		</p>
		<ol class="trip" aria-label="The way there">
			{#each steps as { p, here, inside }, i (i)}
				<li class:walk={!p.routeIds.length}>
					{#if here}<div class="stop">{here}</div>{/if}
					<div class="leg">
						{#if p.routeIds.length}
							<span class="lines">{#each p.routeIds as r (r)}<Chip id={r} link={false} />{/each}</span>
							<span class="how">
								{p.toward}
								<span class="small muted">
									{p.stops} stop{p.stops === 1 ? '' : 's'}{#if p.leaves}, leaves {clockWords(p.leaves)}{:else if p.every}, every {mins(p.every)} min{/if}{#if p.wait}, {mins(p.wait)} min wait{/if}
								</span>
							</span>
						{:else}
							<span class="how muted">{inside ? 'Change platforms' : 'Walk'}</span>
						{/if}
						<span class="num long">{mins(p.minutes)} min</span>
					</div>
				</li>
			{/each}
			<li class="end"><div class="stop">{plain(to)}</div></li>
		</ol>
		<p class="small muted by">By the timetable; the first wait isn’t counted.</p>
	{:else}
		<p class="muted">No trip to take in this hour.</p>
	{/if}
{/if}

<h2>Spacing between trains, right now</h2>
<div class="controls">
	<StationPicker label="Station" bind:value={place} {stations} lines={pickerLines} {linesOf} {name} />
</div>
{#if lines.length > 1}
	<div class="chips" role="radiogroup" aria-label="Line">
		{#each lines as r (r.id)}
			<button role="radio" aria-checked={line?.id === r.id} aria-label={r.name} onclick={() => (pickedLine = r.id)}><Chip id={r.id} link={false} /></button>
		{/each}
	</div>
{/if}
{#if line}
	{#if ways.length > 1}
		<div class="seg" role="radiogroup" aria-label="Direction">
			{#each ways as d (d)}<button role="radio" aria-checked={way === d} onclick={() => (pickedWay = d)}>{wayName(d)}</button>{/each}
		</div>
	{/if}
	{#if towards.length}<h3>{line.name} to {towards.join(' and ')}</h3>{/if}
	{#if depsFor !== place}
		<div class="hold muted" role="status">Looking up departures…</div>
	{:else}
		{#if !reached}<p class="off small" role="status"><b>Timetable only.</b> Live departures can’t be had.</p>{/if}
		{#if board.g}
			<p class="total">
				<b class="num">Every {gapWords(board.g.average)} min</b>
				<span>longest gap {gapWords(board.g.longest)} min</span>
			</p>
			<figure bind:clientWidth={W}>
				<svg width={W} height="92" viewBox="0 0 {W} 92" role="img" aria-label="The next {board.trains.length} trains over {board.span} minutes: gaps of {board.g.gaps.map(gapWords).join(', ')} minutes">
					<line x1={PAD} x2={W - PAD} y1="46" y2="46" class="track" />
					{#each board.g.gaps as gap, i (i)}
						{@const a = x(board.trains[i].at)}
						{@const b = x(board.trains[i + 1].at)}
						<line x1={a} x2={b} y1="46" y2="46" class="gap" class:long={gap === board.g.longest && gap > board.g.average} />
						{#if b - a >= 22}<text x={(a + b) / 2} y="30" text-anchor="middle" class="n" class:long={gap === board.g.longest}>{gapWords(gap)}</text>{/if}
					{/each}
					{#each board.trains as t, i (i)}
						<rect x={x(t.at) - 5} y="37" width="10" height="18" rx="3" class="train" style:fill={line.color} />
					{/each}
					{#each ticks as t, i (i)}
						<text x={PAD + (t / board.span) * (W - 2 * PAD)} y="80" text-anchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'} class="ax" dx={i === 0 ? -PAD : i === 2 ? PAD : 0}>{t ? `${t} min` : 'now'}</text>
					{/each}
				</svg>
				<p class="small muted">{board.isLive ? 'Live' : 'From the timetable'}{#if board.isLive && board.every}; the timetable has one every {mins(board.every)} min{/if}</p>
				<details>
					<summary class="small muted">Show as a table</summary>
					<table class="small">
						<thead><tr><th>Leaves</th><th>To</th><th>Gap</th></tr></thead>
						<tbody>
							{#each board.trains as t, i (i)}
								<tr><td class="num">{clockWords(t.at)}</td><td>{t.to}</td><td class="num">{i ? `${gapWords(board.g.gaps[i - 1])} min` : ''}</td></tr>
							{/each}
						</tbody>
					</table>
				</details>
			</figure>
		{:else if board.trains.length}
			<p class="total"><b class="num">{clockWords(board.trains[0].at)}</b> <span>the only one in the next {board.span / 60} hours</span></p>
		{:else if board.every}
			<p class="total"><b class="num">Every {mins(board.every)} min</b> <span>by the timetable</span></p>
		{:else if board.resumes}
			<p class="total"><b class="num">{clockWords(board.resumes)}</b> <span>first train</span></p>
		{:else}
			<p class="muted">Nothing leaves in the next three hours.</p>
		{/if}
	{/if}
{/if}

<style>
	h3 {
		margin: 14px 0 0;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 10px;
		margin-bottom: 12px;
	}
	.controls > :global(.picker) {
		flex: 1 1 150px;
	}
	.swap {
		flex: none;
		height: 44px;
	}
	.seg {
		display: inline-flex;
		border: 2px solid var(--ink);
		border-radius: 3px;
		overflow: hidden;
		max-width: 100%;
	}
	.seg button {
		min-height: 44px;
		border: 0;
		background: transparent;
		color: var(--ink);
		padding: 0 14px;
		cursor: pointer;
		font-family: var(--display);
		font-weight: 700;
	}
	.seg button + button {
		border-left: 1px solid var(--ink);
	}
	.seg button[aria-checked='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	/* The slider runs over the chart's own columns: its thumb stands above the hour it picks. */
	.hour {
		display: block;
		margin-top: 12px;
	}
	.when {
		display: flex;
		align-items: baseline;
		gap: 8px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.15rem;
	}
	.tag {
		font-family: var(--body);
		font-weight: 400;
		font-size: 0.8rem;
		color: var(--ink-2);
	}
	input[type='range'] {
		display: block;
		width: calc(100% - 34px);
		margin: 0 0 0 34px;
		height: 44px;
		accent-color: var(--brass);
		cursor: pointer;
	}
	.hold {
		min-height: 192px;
		display: grid;
		place-items: center;
	}
	.total {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 12px;
		margin: 12px 0 4px;
	}
	.total b {
		font-family: var(--display);
		font-size: 1.7rem;
		line-height: 1.1;
	}
	.trip {
		list-style: none;
		margin: 10px 0 0;
		padding: 0;
	}
	/* A line down the side from stop to stop: solid aboard, dotted on foot. */
	.trip li {
		position: relative;
		padding-left: 24px;
	}
	.trip li::before {
		content: '';
		position: absolute;
		left: 6px;
		top: 12px;
		bottom: -12px;
		border-left: 4px solid var(--ink);
	}
	.trip li.walk::before {
		border-left-style: dotted;
		border-left-color: var(--ink-2);
	}
	.trip li.end::before {
		display: none;
	}
	.stop {
		position: relative;
		font-weight: 700;
		line-height: 24px;
	}
	.stop::before {
		content: '';
		position: absolute;
		left: -24px;
		top: 4px;
		width: 10px;
		height: 10px;
		border: 3px solid var(--ink);
		border-radius: 50%;
		background: var(--paper);
	}
	.by {
		margin-top: 12px;
	}
	.leg {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 6px 0 12px;
	}
	.lines {
		display: flex;
		flex-wrap: wrap;
		gap: 3px;
		flex: none;
		max-width: 5.5em;
	}
	.how {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		line-height: 1.35;
	}
	.how .small {
		display: block;
	}
	.long {
		flex: none;
		font-family: var(--display);
		font-weight: 700;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 0 0 10px;
	}
	.chips button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 44px;
		min-height: 44px;
		border: 2px solid var(--rule);
		background: var(--paper);
		border-radius: 999px;
		padding: 3px 6px;
		cursor: pointer;
	}
	.chips button[aria-checked='true'] {
		border-color: var(--ink);
		box-shadow: 0 0 0 1px var(--ink);
	}
	.off {
		margin: 8px 0 0;
		padding: 6px 10px;
		border-left: 4px solid var(--brass);
	}
	figure {
		margin: 0;
	}
	svg {
		display: block;
	}
	.track {
		stroke: var(--rule);
		stroke-width: 2;
	}
	.gap {
		stroke: var(--brass);
		stroke-width: 4;
	}
	.gap.long {
		stroke: var(--ink);
	}
	.train {
		stroke: var(--paper);
		stroke-width: 2;
	}
	.n,
	.ax {
		font-family: var(--body);
		font-size: 13px;
		fill: var(--ink-2);
	}
	.n.long {
		fill: var(--ink);
		font-weight: 700;
	}
	summary {
		padding: 11px 0;
		cursor: pointer;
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
