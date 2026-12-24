<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { WIDE } from '#lib/wide.ts';
	import Chip from '#lib/components/Chip.svelte';
	import RailMap from '#lib/components/RailMap.svelte';
	import { elevatorOutages, live, routeHealth, serviceAlerts as service } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { bostonClock, cityPack } from '#lib/game/meta.ts';
	import { clockWords } from '#lib/feed.ts';
	import { revealSection } from '#lib/tabs.ts';

	const net = $derived(network.net!);
	const wide = new MediaQuery(WIDE, false);
	const city = $derived(net.routes.filter((r) => r.mode === 'subway' || r.mode === 'light'));
	const crName = $derived(cityPack(net.city).commuterName ?? 'Commuter Rail');
	const commuter = $derived(net.routes.filter((r) => r.mode === 'commuter' && r.id !== 'CR-Foxboro'));
	const boats = $derived(net.routes.filter((r) => r.mode === 'ferry'));
	const busName = $derived(cityPack(net.city).busName ?? 'Buses');
	const buses = $derived(net.routes.filter((r) => r.mode === 'bus'));
	// The Red Line in Boston; elsewhere the city's first line.

	type Section = 'lines' | 'commuter' | 'street' | 'alerts';
	let section = $state<Section>(((): Section => {
		try {
			return (sessionStorage.getItem('bx.board') as Section) || 'lines';
		} catch {
			return 'lines';
		}
	})());
	// A section this city doesn't have falls back to the subway.
	$effect(() => {
		if ((section === 'commuter' && !commuter.length) || (section === 'street' && !boats.length && !buses.length)) section = 'lines';
	});
	let sectionsAnchor = $state<HTMLElement>();
	let sectionBody = $state<HTMLElement>();
	function show(s: Section) {
		section = s;
		revealSection(sectionsAnchor, sectionBody);
		try {
			sessionStorage.setItem('bx.board', s);
		} catch {
			/* ignore */
		}
	}

	const counts = $derived.by(() => {
		const m: Record<string, number> = {};
		for (const v of Object.values(live.vehicles)) m[v.routeId] = (m[v.routeId] ?? 0) + 1;
		return m;
	});
	/** Routes whose boats are placed from the timetable, not reported live. */
	const timetabled = $derived(new Set(Object.values(live.vehicles).filter((v) => v.source === 'timetable').map((v) => v.routeId)));
	const unit = (n: number | undefined, one: string, many = one + 's') => `${n ?? 0} ${n === 1 ? one : many}`;
	/** How a ferry is doing today, in words, from the day's timetable when we have it. */
	function sailing(id: string, seasonal?: boolean): string {
		const f = live.ferries;
		if (!f) return seasonal ? 'Seasonal' : '';
		const first = f.first[id],
			last = f.last[id];
		if (!first) return 'Not sailing today';
		const now = live.updatedAt || Date.now();
		if (now < first) return `First boat ${clockWords(first)}`;
		if (now > last) return 'Done for the day';
		return `Last boat ${clockWords(last)}`;
	}
	const serviceAlerts = $derived(service(live.alerts).filter((a) => a.routes.length));
	const lifts = $derived(elevatorOutages(live.alerts));
	const healthWord = { normal: 'Running normally', delays: 'Delays', disrupted: 'Disrupted' };
	const crTrouble = $derived(commuter.filter((r) => routeHealth(live.alerts, r.id) !== 'normal').length);
	const trains = (n: number | undefined) => unit(n, 'train');
	// Between the last trains and the first, an empty line is closed for the night, not running normally.
	const overnight = $derived.by(() => {
		const c = bostonClock(live.updatedAt || Date.now());
		const m = c.hour * 60 + c.minute;
		return m >= 15 && m < 330;
	});
	const word = (h: keyof typeof healthWord, n: number | undefined) => (h === 'normal' && !n && overnight ? 'Closed for the night' : healthWord[h]);

	// Missing data is never good news: without recent trains and alerts the lines don't say "Running normally",
	// the counts don't say "0 trains", and the alerts don't say there are none.
	const fresh = $derived(live.fresh && live.alertsFresh);
	const offline = $derived(!!(live.error || network.error));
	/** Still waiting for the first answer: say nothing yet rather than flash a warning on every start. */
	const waiting = $derived(!live.updatedAt && !live.checked);
	const since = $derived(live.updatedAt ? clockWords(live.updatedAt) : '');
</script>

{#snippet state(id: string, h: keyof typeof healthWord, n: number | undefined, count: (n: number | undefined) => string)}
	<span class="state">
		{#if fresh && !live.silent.includes(id)}
			<b class="health-{h}" class:night={h === 'normal' && !n && overnight}>{word(h, n)}</b>
			<span class="muted small num">{count(n)}</span>
		{:else if !waiting}
			<b class="unknown">No live data</b>
		{/if}
	</span>
{/snippet}

{#if !wide.current}<RailMap />{/if}
<div class:split={wide.current}>
<div>
<div bind:this={sectionsAnchor} aria-hidden="true"></div>
<div class="sections" role="tablist" aria-label="Board sections">
	<button role="tab" aria-selected={section === 'lines'} onclick={() => show('lines')}>Subway</button>
	{#if commuter.length}
		<button role="tab" aria-selected={section === 'commuter'} onclick={() => show('commuter')}>
			{crName}{#if crTrouble && fresh}<span class="badge" title="{crTrouble} {crTrouble === 1 ? 'line' : 'lines'} with delays or disruptions" aria-label="{crTrouble} {crTrouble === 1 ? 'line' : 'lines'} with delays or disruptions">{crTrouble}</span>{/if}
		</button>
	{/if}
	{#if boats.length || buses.length}
		<button role="tab" aria-selected={section === 'street'} onclick={() => show('street')}>Boats and buses</button>
	{/if}
	<button role="tab" aria-selected={section === 'alerts'} onclick={() => show('alerts')}>
		Alerts{#if fresh}<span class="badge quiet">{serviceAlerts.length + lifts.length}</span>{/if}
	</button>
</div>

<section class="pad" bind:this={sectionBody}>
	{#if !fresh && !waiting}
		<p class="nodata" role="status">
			<b>No live data.</b>
			{#if offline && !navigator.onLine}
				You’re offline{since ? `; the last trains came in at ${since}` : ''}, so the Board can’t say how the lines are running.
			{:else if offline}
				The live feed isn’t answering{since ? `; the last trains came in at ${since}` : ''}, so the Board can’t say how the lines are running.
			{:else if live.fresh && live.alertsAt}
				No alerts have come through since {clockWords(live.alertsAt)}, so the Board can’t say how the lines are running.
			{:else if since}
				Nothing new from the trains since {since}, so the Board can’t say how the lines are running.
			{:else}
				The live feed has no trains to give, so the Board can’t say how the lines are running.
			{/if}
			{#if boats.length && live.ferries}Ferry times come from the timetable.{/if}
		</p>
	{/if}
	{#if section === 'lines'}
		<ul class="health">
			{#each city as r (r.id)}
				{@const h = routeHealth(live.alerts, r.id)}
				<li>
					<Chip id={r.id} />
					<a href="#/line/{r.id}">{r.name}</a>
					{@render state(r.id, h, counts[r.id], trains)}
				</li>
			{/each}
		</ul>

	{:else if section === 'commuter'}
		<ul class="health">
			{#each commuter as r (r.id)}
				{@const h = routeHealth(live.alerts, r.id)}
				<li>
					<Chip id={r.id} />
					<a href="#/line/{r.id}">{r.name}</a>
					{@render state(r.id, h, counts[r.id], trains)}
				</li>
			{/each}
		</ul>
	{:else if section === 'street'}
		{#if boats.length}
			<h2 class="first">Ferries</h2>
			<ul class="health">
				{#each boats as r (r.id)}
					{@const h = routeHealth(live.alerts, r.id)}
					{@const when = sailing(r.id, r.seasonal)}
					<li>
						<Chip id={r.id} />
						<a href="#/line/{r.id}">{r.name}</a>
						<span class="state">
							{#if !fresh}
								<!-- The day's sailings are the timetable's, so they still hold; whether boats are out doesn't. -->
								{@const day = live.ferries ? when : ''}
								<b class="unknown">{day || (waiting ? '' : 'No live data')}</b>
								{#if day}<span class="muted small">by the timetable</span>{/if}
							{:else}
								<b class="health-{h}" class:night={when === 'Not sailing today' || when === 'Done for the day'}>{h === 'normal' && when ? when : healthWord[h]}</b>
								<span class="muted small num">{unit(counts[r.id], 'boat')}{timetabled.has(r.id) ? ', by the timetable' : counts[r.id] ? ', live' : ''}</span>
							{/if}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if buses.length}
			<h2 class:first={!boats.length}>{busName}</h2>
			<ul class="health">
				{#each buses as r (r.id)}
					{@const h = routeHealth(live.alerts, r.id)}
					<li>
						<Chip id={r.id} />
						<a href="#/line/{r.id}">{r.desc ?? r.name}</a>
						{@render state(r.id, h, counts[r.id], (n) => unit(n, 'bus', 'buses'))}
					</li>
				{/each}
			</ul>
		{/if}

	{:else}
		<h2 class="first">Service alerts</h2>
		{#if !fresh && live.alertsAt}
			<p class="small muted">As they stood at {clockWords(live.alertsAt)}; they may have changed since.</p>
		{/if}
		{#if !fresh && !live.alertsAt}
			<p class="muted">{waiting ? 'Checking for alerts…' : 'Alerts can’t be checked without live data.'}</p>
		{:else if serviceAlerts.length === 0}
			<p class="muted">{fresh ? 'No service alerts on the lines, boats or buses we follow right now.' : 'There were no service alerts then.'}</p>
		{:else}
			<ul class="alerts">
				{#each serviceAlerts as a (a.id)}
					<li>
						<span class="chips">{#each a.routes.slice(0, 3) as r (r)}<Chip id={r} />{/each}</span>
						<span>{a.short}</span>
					</li>
				{/each}
			</ul>
		{/if}

		<h2>Elevators out of service</h2>
		{#if !fresh && !live.alertsAt}
			<p class="muted">{waiting ? 'Checking the elevators…' : 'Elevators can’t be checked without live data.'}</p>
		{:else if lifts.length === 0}
			<p class="muted">{fresh ? 'Every elevator on the rail lines is reported working.' : 'Every elevator on the rail lines was reported working then.'}</p>
		{:else}
			<ul class="alerts">
				{#each lifts as a (a.id)}
					<li class="stack">
						{#each a.stops.slice(0, 1) as s (s)}<a href="#/station/{s}"><b>{net.stations[s]?.name}</b></a>{/each}
						<span class="small">{a.short}</span>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</section>
</div>
{#if wide.current}
	<div class="side-map"><RailMap height="calc(100dvh - var(--mast-h, 60px) - var(--nav-h) - 130px)" /></div>
{/if}
</div>

<style>
	/* On a wide screen the list is on the left and the map stays put on the right, as on the Jobs page. */
	.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		align-items: start;
	}
	.side-map {
		position: sticky;
		top: 12px;
		margin: 12px 16px 0 0;
		border: 2px solid var(--ink);
	}
	.pad {
		padding: 16px;
	}
	/* One row of tabs across a phone; zoomed in, they wrap onto a second row rather than run off the side. */
	.sections {
		position: sticky;
		top: 0;
		z-index: 10;
		display: flex;
		flex-wrap: wrap;
		background: var(--paper);
		border-bottom: 2px solid var(--ink);
	}
	.sections button {
		flex: 1 1 0;
		min-width: max-content;
		padding: 12px 6px 10px;
		border: 0;
		border-bottom: 4px solid transparent;
		background: transparent;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		line-height: 1.1;
		text-align: center;
		color: var(--ink-2);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
	}
	.sections button[aria-selected='true'] {
		color: var(--ink);
		border-bottom-color: var(--brass);
	}
	.badge {
		min-width: 1.4em;
		padding: 0 5px;
		border-radius: 10px;
		background: var(--oxblood);
		color: var(--paper);
		font-size: 0.8rem;
		line-height: 1.4;
	}
	.badge.quiet {
		background: var(--ink-2);
	}
	.health {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.health li {
		display: grid;
		grid-template-columns: 2.8em minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		padding: 9px 0;
		border-bottom: 1px solid var(--rule);
	}
	.health a {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.state {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		line-height: 1.2;
		text-align: right;
	}
	.state b {
		font-family: var(--display);
		font-weight: 700;
	}
	/* Zoomed in, how a line is running goes under its name instead of squeezing it to a letter a line. */
	@media (max-width: 340px) {
		.health li {
			grid-template-columns: 2.8em minmax(0, 1fr);
			row-gap: 2px;
		}
		.state {
			grid-column: 2;
			flex-flow: row wrap;
			align-items: baseline;
			column-gap: 8px;
			text-align: left;
		}
	}
	h2.first {
		margin-top: 0.2em;
	}
	.alerts {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.alerts li {
		display: flex;
		gap: 10px;
		align-items: baseline;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
	}
	.alerts li > span:last-child {
		flex: 1 1 10em;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.alerts li {
		flex-wrap: wrap;
	}
	.alerts li.stack {
		flex-direction: column;
		gap: 2px;
	}
	.chips {
		display: inline-flex;
		gap: 3px;
		flex: none;
	}
	.health b.night,
	.health b.unknown {
		color: var(--ink-2);
	}
	.nodata {
		margin: 0 0 12px;
		padding: 10px 12px;
		border: 2px solid var(--ink);
		border-radius: 3px;
		background: var(--paper-2);
	}
</style>
