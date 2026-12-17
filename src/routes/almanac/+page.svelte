<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import RangeChart, { type RangeRow } from '#lib/components/RangeChart.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { legMinutes, network, routeById, stripFor } from '#lib/network.svelte.ts';
	import { haversineKm } from '#lib/geo.ts';
	import {
		hourLabel,
		lineSummary,
		loadHistory,
		minutes,
		pathBetween,
		routesOf,
		stationsOf,
		TRUNKS,
		tripByHour,
		type Elevators,
		type Lines,
		type Manifest,
		type Segments,
		type Waits
	} from '#lib/history.ts';

	const net = $derived(network.net!);
	const name = (id: string) => net.stations[id]?.name ?? id;
	const trunks = $derived(TRUNKS.filter((t) => routesOf(net, t).length));
	const trunkName = (t: string) => (t === 'Green' ? 'Green Line' : (routeById(net, routesOf(net, t)[0])?.name ?? t));
	const firstRoute = (t: string) => routesOf(net, t)[0];

	// ---------- files ----------
	let manifest = $state<Manifest | null | undefined>(undefined);
	let lines = $state<Lines | null>(null);
	let elevators = $state<Elevators | null>(null);
	$effect(() => {
		loadHistory<Manifest>('manifest.json').then((m) => (manifest = m));
		loadHistory<Lines>('lines.json').then((l) => (lines = l));
		loadHistory<Elevators>('elevators.json').then((e) => (elevators = e));
	});
	const ready = $derived(manifest !== undefined && manifest !== null);
	const fmtDate = (d: string | null | undefined) =>
		d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

	// Service-day order of hours: 5 am through 1 am.
	const HOURS = [...Array.from({ length: 19 }, (_, i) => i + 5), 0, 1];
	const nowHour = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })).getHours();

	// ---------- trip-time explorer ----------
	let tripLine = $state('Red');
	let from = $state('');
	let to = $state('');
	let segments = $state<Segments | null>(null);
	const lineStations = $derived(stationsOf(net, tripLine));
	$effect(() => {
		// Default to the line's two ends whenever the line changes.
		const s = stationsOf(net, tripLine);
		const main = stripFor(net, firstRoute(tripLine)).main;
		from = main[0] ?? s[0] ?? '';
		to = main.at(-1) ?? s.at(-1) ?? '';
	});
	$effect(() => {
		segments = null;
		const t = tripLine;
		loadHistory<Segments>(`segments/${t}.json`).then((s) => {
			if (tripLine === t) segments = s;
		});
	});
	const path = $derived(from && to && from !== to ? pathBetween(net, tripLine, from, to) : null);
	const tripRows = $derived.by((): (RangeRow | null)[] => {
		if (!segments || !path) return [];
		const byHour = tripByHour(segments, path.dir, path.stops);
		return HOURS.map((h) => {
			const r = byHour[h];
			return r ? { label: hourLabel(h), lo: r.lo / 60, mid: r.mid / 60, hi: r.hi / 60 } : null;
		});
	});
	const tripNow = $derived(tripRows[HOURS.indexOf(nowHour)] ?? tripRows.find(Boolean) ?? null);
	function swap() {
		[from, to] = [to, from];
	}

	// ---------- waits ----------
	let waitLine = $state('Red');
	let waitStation = $state('place-pktrm');
	let weekend = $state(new Date().getDay() % 6 === 0);
	let waits = $state<Waits | null>(null);
	$effect(() => {
		const st = stationsOf(net, waitLine);
		if (!st.includes(waitStation)) waitStation = st[Math.floor(st.length / 2)] ?? '';
	});
	$effect(() => {
		waits = null;
		const t = waitLine;
		loadHistory<Waits>(`waits/${t}.json`).then((w) => {
			if (waitLine === t) waits = w;
		});
	});
	const waitDirs = $derived.by(() => {
		const entry = waits?.[waitStation];
		if (!entry) return [];
		const r = routeById(net, firstRoute(waitLine));
		return Object.entries(entry).map(([dir, v]) => {
			const hours = (weekend ? v.we : v.wd) ?? [];
			const rows: (RangeRow | null)[] = HOURS.map((h) => {
				const p = hours[h];
				return p ? { label: hourLabel(h), mid: p[0] / 60, hi: p[1] / 60 } : null;
			});
			return { dir, toward: r?.directionDestinations[Number(dir)] ?? '', rows, now: hours[nowHour] };
		});
	});

	// ---------- lines ----------
	const ranking = $derived(
		lines
			? Object.entries(lines)
					.map(([t, l]) => ({ t, s: lineSummary(l) }))
					.filter((x) => x.s && routesOf(net, x.t).length)
					.sort((a, b) => (b.s!.regularity ?? 0) - (a.s!.regularity ?? 0))
			: []
	);
	let trendLine = $state('Red');
	const trend = $derived.by((): (RangeRow | null)[] => {
		const l = lines?.[trendLine];
		const d = l?.dirs['0'] ?? (l ? Object.values(l.dirs)[0] : undefined);
		if (!d) return [];
		return d.days.slice(-60).map(([date, p50, p90]) => ({
			label: new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
			mid: p50 / 60,
			hi: p90 / 60
		}));
	});
	const trendEnds = $derived.by(() => {
		const d = lines?.[trendLine]?.dirs['0'];
		return d ? `${name(d.from)} to ${name(d.to)}` : '';
	});

	// ---------- elevators ----------
	const lifts = $derived(elevators?.stations.slice(0, 15) ?? []);
	const liftMax = $derived(Math.max(1, ...lifts.map((x) => x.hours)));

	// ---------- spacing right now ----------
	const spacing = $derived(
		net.routes
			.filter((r) => r.mode !== 'commuter')
			.map((r) => {
				const main = stripFor(net, r.id).main;
				let run = 0;
				for (let i = 0; i < main.length - 1; i++) {
					const a = net.stations[main[i]],
						b = net.stations[main[i + 1]];
					if (a && b) run += legMinutes(haversineKm(a.lat, a.lon, b.lat, b.lon), r.mode);
				}
				const vs = Object.values(live.vehicles).filter((v) => v.routeId === r.id);
				const n = Math.max(1, vs.length / 2);
				return { r, trains: vs.length, gap: vs.length ? Math.round(run / n) : null };
			})
	);
	const spacingMax = $derived(Math.max(1, ...spacing.map((x) => x.gap ?? 0)));
</script>

<section class="pad">
	<h1>The Almanac</h1>
	{#if manifest === undefined}
		<p class="muted">Opening the records…</p>
	{:else if ready && manifest?.coverage?.days}
		<p>
			Measured from {manifest.coverage.days} days of the MBTA’s own train records, {fmtDate(manifest.coverage.first)} to
			{fmtDate(manifest.coverage.last)}. Updated every night.
		</p>
	{:else}
		<p>
			The records are compiled every night from the MBTA’s published train data. The first edition hasn’t been printed
			yet, so the history below will appear after the next nightly run. Spacing right now, at the bottom, is live.
		</p>
	{/if}

	<h2>How long a trip takes</h2>
	<div class="controls">
		<label>
			<span class="small muted">Line</span>
			<select bind:value={tripLine}>{#each trunks as t (t)}<option value={t}>{trunkName(t)}</option>{/each}</select>
		</label>
		<label>
			<span class="small muted">From</span>
			<select bind:value={from}>{#each lineStations as s (s)}<option value={s}>{name(s)}</option>{/each}</select>
		</label>
		<button class="btn small swap" onclick={swap} aria-label="Swap from and to">Swap</button>
		<label>
			<span class="small muted">To</span>
			<select bind:value={to}>{#each lineStations as s (s)}<option value={s}>{name(s)}</option>{/each}</select>
		</label>
	</div>
	{#if from === to}
		<p class="muted">Pick two different stations.</p>
	{:else if !path}
		<p class="muted">No single train runs from {name(from)} to {name(to)}. Try a station on the same branch.</p>
	{:else if !segments}
		<p class="muted">{ready ? 'Loading this line’s records…' : 'No records yet for this line.'}</p>
	{:else if !tripRows.some(Boolean)}
		<p class="muted">Not enough recorded trips between these stations yet.</p>
	{:else}
		{#if tripNow}
			<p class="lead">
				Around {tripNow.label}, a typical ride takes <b class="num">{Math.round(tripNow.mid)} min</b>. A fast one takes
				{Math.round(tripNow.lo ?? tripNow.mid)} min; a slow one, {Math.round(tripNow.hi)} min.
			</p>
		{/if}
		<RangeChart rows={tripRows} label="Riding time from {name(from)} to {name(to)} by hour of day" />
		<p class="small muted">
			Riding time from arriving at {name(from)} to arriving at {name(to)}, {path.stops.length - 1} stops. Dot: typical ride.
			Line: fastest one in ten to slowest one in ten. Waiting for the train is not included.
		</p>
	{/if}

	<h2>How long you’ll wait</h2>
	<div class="controls">
		<label>
			<span class="small muted">Line</span>
			<select bind:value={waitLine}>{#each trunks as t (t)}<option value={t}>{trunkName(t)}</option>{/each}</select>
		</label>
		<label>
			<span class="small muted">Station</span>
			<select bind:value={waitStation}>
				{#each stationsOf(net, waitLine) as s (s)}<option value={s}>{name(s)}</option>{/each}
			</select>
		</label>
		<div class="seg" role="radiogroup" aria-label="Day of the week">
			<button role="radio" aria-checked={!weekend} onclick={() => (weekend = false)}>Weekdays</button>
			<button role="radio" aria-checked={weekend} onclick={() => (weekend = true)}>Weekends</button>
		</div>
	</div>
	{#if !waits}
		<p class="muted">{ready ? 'Loading this line’s records…' : 'No records yet for this line.'}</p>
	{:else if !waitDirs.length}
		<p class="muted">No recorded departures from {name(waitStation)} on this line yet.</p>
	{:else}
		{#each waitDirs as w (w.dir)}
			<h3>Toward {w.toward}</h3>
			{#if w.now}
				<p class="lead">
					At this hour trains leave about every <b class="num">{minutes(w.now[0])} min</b>. One time in ten the gap
					stretches to {minutes(w.now[1])} min, so expect to wait up to about {Math.ceil(minutes(w.now[1]) / 2)} min on a bad day.
				</p>
			{/if}
			<RangeChart
				rows={w.rows}
				label="Gap between trains toward {w.toward} at {name(waitStation)} by hour"
				midName="typical gap"
				hiName="long gap"
			/>
		{/each}
		<p class="small muted">Dot: typical gap between departures. Line up to the longest one in ten. Your wait is on average about half the gap.</p>
	{/if}

	<h2>Which lines run most evenly</h2>
	{#if !ranking.length}
		<p class="muted">{ready ? 'No line records yet.' : 'The ranking appears after the first nightly run.'}</p>
	{:else}
		<p class="small muted">Last 30 days. “On schedule” is the share of departures that came no later than one and a half times the planned gap.</p>
		<table>
			<thead>
				<tr><th></th><th>Line</th><th>On schedule</th><th>End to end</th><th>A slow trip</th></tr>
			</thead>
			<tbody>
				{#each ranking as x (x.t)}
					<tr>
						<td><Chip id={firstRoute(x.t)} /></td>
						<td><button class="linkish" onclick={() => (trendLine = x.t)}>{trunkName(x.t)}</button></td>
						<td class="num">
							{#if x.s!.regularity !== null}
								<span class="bar"><span style:width="{x.s!.regularity * 100}%"></span></span>
								{Math.round(x.s!.regularity * 100)}%
							{:else}<span class="muted">No data</span>{/if}
						</td>
						<td class="num">{minutes(x.s!.trip)} min</td>
						<td class="num">{x.s!.spread.toFixed(1)}× as long</td>
					</tr>
				{/each}
			</tbody>
		</table>
		{#if trend.length}
			<h3>{trunkName(trendLine)}, day by day</h3>
			<p class="small muted">End-to-end trip from {trendEnds}. Dot: typical trip that day. Line up to the slowest one in ten. Tap a line name above to switch.</p>
			<RangeChart rows={trend} label="{trunkName(trendLine)} end-to-end trip time by day" midName="typical" hiName="slow" every={7} />
		{/if}
	{/if}

	<h2>Elevators out the longest</h2>
	{#if !elevators}
		<p class="muted">{ready ? 'No elevator records in this edition.' : 'The league table appears after the first nightly run.'}</p>
	{:else if !lifts.length}
		<p class="muted">No elevator outages recorded in the last {elevators.days} days.</p>
	{:else}
		<p class="small muted">Hours with at least one elevator out of service, last {elevators.days} days.</p>
		<table>
			<thead>
				<tr><th>Station</th><th>Hours out</th><th>Outages</th></tr>
			</thead>
			<tbody>
				{#each lifts as l (l.station)}
					<tr>
						<td>{#if net.stations[l.station]}<a href="#/station/{l.station}">{name(l.station)}</a>{:else}{l.station}{/if}</td>
						<td class="num">
							<span class="bar"><span style:width="{(l.hours / liftMax) * 100}%"></span></span>
							{Math.round(l.hours)}
						</td>
						<td class="num">{l.outages}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}

	<h2>Spacing between trains, right now</h2>
	<p class="small muted">Estimated from the trains reporting this minute and a typical end-to-end run. Shorter is better.</p>
	<table>
		<thead>
			<tr><th></th><th>Line</th><th>Trains</th><th>About every</th></tr>
		</thead>
		<tbody>
			{#each spacing as x (x.r.id)}
				<tr>
					<td><Chip id={x.r.id} /></td>
					<td>{x.r.name}</td>
					<td class="num">{x.trains}</td>
					<td class="num">
						{#if x.gap}
							<span class="bar"><span style:width="{(x.gap / spacingMax) * 100}%" style:background={x.r.color}></span></span>
							{x.gap} min
						{:else}<span class="muted">No trains</span>{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</section>

<style>
	.pad {
		padding: 16px;
	}
	.lead {
		font-size: 1.05rem;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 10px;
		margin-bottom: 10px;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1 1 140px;
	}
	select {
		padding: 8px;
		border: 2px solid var(--ink);
		background: var(--paper);
		border-radius: 3px;
		min-width: 0;
	}
	.swap {
		flex: none;
		height: 40px;
	}
	.seg {
		display: inline-flex;
		border: 2px solid var(--ink);
		border-radius: 3px;
		overflow: hidden;
		height: 40px;
	}
	.seg button {
		border: 0;
		background: transparent;
		padding: 0 12px;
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
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th {
		text-align: left;
		font-family: var(--display);
		font-weight: 700;
		color: var(--ink-2);
		padding: 4px 6px;
		border-bottom: 2px solid var(--ink);
	}
	td {
		padding: 7px 6px;
		border-bottom: 1px solid var(--rule);
	}
	td:first-child:has(:global(.chip)) {
		width: 2.6em;
	}
	.bar {
		display: inline-block;
		width: 64px;
		height: 8px;
		background: var(--paper-2);
		border-radius: 4px;
		overflow: hidden;
		vertical-align: middle;
		margin-right: 6px;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--brass);
		border-radius: 4px;
	}
	.linkish {
		border: 0;
		background: none;
		padding: 0;
		font: inherit;
		color: inherit;
		text-decoration: underline;
		text-decoration-color: var(--brass);
		text-underline-offset: 3px;
		cursor: pointer;
	}
</style>
