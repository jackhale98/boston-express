<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import RailMap from '#lib/components/RailMap.svelte';
	import Strip from '#lib/components/Strip.svelte';
	import { elevatorOutages, live, routeHealth, serviceAlerts as service } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { bostonClock, cityPack } from '#lib/game/meta.ts';
	import { clockWords } from '#lib/feed.ts';
	import { revealSection } from '#lib/tabs.ts';

	const net = $derived(network.net!);
	const city = $derived(net.routes.filter((r) => r.mode === 'subway' || r.mode === 'light'));
	const crName = $derived(cityPack(net.city).commuterName ?? 'Commuter Rail');
	const commuter = $derived(net.routes.filter((r) => r.mode === 'commuter' && r.id !== 'CR-Foxboro'));
	const boats = $derived(net.routes.filter((r) => r.mode === 'ferry'));
	const buses = $derived(net.routes.filter((r) => r.mode === 'bus'));
	let picked = $state('');
	// The Red Line in Boston; elsewhere the city's first line.
	const selected = $derived(city.some((r) => r.id === picked) ? picked : (city.find((r) => r.id === 'Red') ?? city[0])?.id ?? '');
	let selectedStreet = $state('');
	const street = $derived(selectedStreet || buses[0]?.id || boats[0]?.id || '');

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
</script>

<RailMap />

<div bind:this={sectionsAnchor} aria-hidden="true"></div>
<div class="sections" role="tablist" aria-label="Board sections">
	<button role="tab" aria-selected={section === 'lines'} onclick={() => show('lines')}>Subway</button>
	{#if commuter.length}
		<button role="tab" aria-selected={section === 'commuter'} onclick={() => show('commuter')}>
			{crName}{#if crTrouble}<span class="badge" title="{crTrouble} {crTrouble === 1 ? 'line' : 'lines'} with delays or disruptions" aria-label="{crTrouble} {crTrouble === 1 ? 'line' : 'lines'} with delays or disruptions">{crTrouble}</span>{/if}
		</button>
	{/if}
	{#if boats.length || buses.length}
		<button role="tab" aria-selected={section === 'street'} onclick={() => show('street')}>Boats and buses</button>
	{/if}
	<button role="tab" aria-selected={section === 'alerts'} onclick={() => show('alerts')}>
		Alerts<span class="badge quiet">{serviceAlerts.length + lifts.length}</span>
	</button>
</div>

<section class="pad" bind:this={sectionBody}>
	{#if section === 'lines'}
		<ul class="health">
			{#each city as r (r.id)}
				{@const h = routeHealth(live.alerts, r.id)}
				<li>
					<Chip id={r.id} />
					<a href="#/line/{r.id}">{r.name}</a>
					<span class="state">
						<b class="health-{h}" class:night={h === 'normal' && !counts[r.id] && overnight}>{word(h, counts[r.id])}</b>
						<span class="muted small num">{trains(counts[r.id])}</span>
					</span>
				</li>
			{/each}
		</ul>

		<h2>On the line</h2>
		<div class="picker" role="tablist" aria-label="Choose a line">
			{#each city as r (r.id)}
				<button role="tab" aria-selected={selected === r.id} onclick={() => (picked = r.id)} style:--c={r.color} aria-label={r.name}>{r.short}</button>
			{/each}
		</div>
		{#key selected}
			<Strip routeId={selected} />
		{/key}
	{:else if section === 'commuter'}
		<ul class="health">
			{#each commuter as r (r.id)}
				{@const h = routeHealth(live.alerts, r.id)}
				<li>
					<Chip id={r.id} />
					<a href="#/line/{r.id}">{r.name}</a>
					<span class="state">
						<b class="health-{h}" class:night={h === 'normal' && !counts[r.id] && overnight}>{word(h, counts[r.id])}</b>
						<span class="muted small num">{trains(counts[r.id])}</span>
					</span>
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
							<b class="health-{h}" class:night={when === 'Not sailing today' || when === 'Done for the day'}>{h === 'normal' && when ? when : healthWord[h]}</b>
							<span class="muted small num">{unit(counts[r.id], 'boat')}{timetabled.has(r.id) ? ', by the timetable' : counts[r.id] ? ', live' : ''}</span>
						</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if buses.length}
			<h2 class:first={!boats.length}>Silver Line and frequent buses</h2>
			<ul class="health">
				{#each buses as r (r.id)}
					{@const h = routeHealth(live.alerts, r.id)}
					<li>
						<Chip id={r.id} />
						<a href="#/line/{r.id}">{r.desc ?? r.name}</a>
						<span class="state">
							<b class="health-{h}" class:night={h === 'normal' && !counts[r.id] && overnight}>{word(h, counts[r.id])}</b>
							<span class="muted small num">{unit(counts[r.id], 'bus', 'buses')}</span>
						</span>
					</li>
				{/each}
			</ul>
		{/if}

		<h2>On the route</h2>
		<p class="muted small">Buses are shown at stations and the big terminals only, not every kerbside stop.</p>
		<div class="picker" role="tablist" aria-label="Choose a boat or bus route">
			{#each [...boats, ...buses] as r (r.id)}
				<button role="tab" aria-selected={street === r.id} onclick={() => (selectedStreet = r.id)} style:--c={r.color} aria-label={r.name}>{r.short}</button>
			{/each}
		</div>
		{#key street}
			<Strip routeId={street} />
		{/key}
	{:else}
		<h2 class="first">Service alerts</h2>
		{#if serviceAlerts.length === 0}
			<p class="muted">No service alerts on the lines, boats or buses we follow right now.</p>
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
		{#if lifts.length === 0}
			<p class="muted">Every elevator on the rail lines is reported working.</p>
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

<style>
	.pad {
		padding: 16px;
	}
	.sections {
		position: sticky;
		top: calc(env(safe-area-inset-top) + 56px);
		z-index: 10;
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		background: var(--paper);
		border-bottom: 2px solid var(--ink);
	}
	.sections button {
		padding: 12px 4px 10px;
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
	h2.first {
		margin-top: 0.2em;
	}
	.picker {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 14px;
	}
	.picker button {
		min-width: 44px;
		height: 36px;
		border: 2px solid var(--c);
		background: transparent;
		border-radius: 18px;
		font-family: var(--display);
		font-weight: 800;
		cursor: pointer;
	}
	.picker button[aria-selected='true'] {
		background: var(--c);
		color: #fff;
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
	.alerts li.stack {
		flex-direction: column;
		gap: 2px;
	}
	.chips {
		display: inline-flex;
		gap: 3px;
		flex: none;
	}
	.health b.night {
		color: var(--ink-2);
	}
</style>
