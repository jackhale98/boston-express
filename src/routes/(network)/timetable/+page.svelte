<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import { network } from '#lib/network.svelte.ts';
	import { passport } from '#lib/passport.svelte.ts';
	import { cityPack } from '#lib/game/meta.ts';
	import { pageTopOf, scrollPageTo } from '#lib/scroller.ts';
	import { stationMatch } from '#lib/stationNames.ts';

	const net = $derived(network.net!);
	let q = $state('');
	// 'all', a group ('city', 'commuter', 'ferry', 'bus'), or one route id.
	let mode = $state('all');
	const GROUPS = ['all', 'city', 'commuter', 'ferry', 'bus'];
	const cityRoutes = $derived(net.routes.filter((r) => r.mode === 'subway' || r.mode === 'light'));
	const crName = $derived(cityPack(net.city).commuterName ?? 'Commuter Rail');
	const crRoutes = $derived(net.routes.filter((r) => r.mode === 'commuter'));
	const boatRoutes = $derived(net.routes.filter((r) => r.mode === 'ferry'));
	const busRoutes = $derived(net.routes.filter((r) => r.mode === 'bus'));
	const modeOf = $derived(new Map(net.routes.map((r) => [r.id, r.mode])));
	const order = $derived(new Map(net.routes.map((r, i) => [r.id, i])));
	const has = (s: { routes: string[] }, ...modes: string[]) => s.routes.some((r) => modes.includes(modeOf.get(r) ?? ''));
	// A search finds a station by its own name or one riders know it by (Long Wharf is filed under Aquarium).
	const list = $derived(
		Object.values(net.stations)
			.filter((s) => {
				if (mode === 'city' && !has(s, 'subway', 'light')) return false;
				if (mode === 'commuter' && !has(s, 'commuter')) return false;
				if (mode === 'ferry' && !has(s, 'ferry')) return false;
				if (mode === 'bus' && !has(s, 'bus')) return false;
				if (!GROUPS.includes(mode) && !s.routes.includes(mode)) return false;
				return true;
			})
			.map((s) => ({ ...s, hit: stationMatch(s.id, s.name, q) }))
			.filter((s) => s.hit)
			.sort((a, b) => a.name.localeCompare(b.name))
	);
	/** Rail first, then boats, then buses: a busy terminal's chips lead with its trains. */
	const picked = $derived(net.routes.find((r) => r.id === mode));
	let linesHead = $state<HTMLElement>();
	const chipsFor = (routes: string[]) => [...routes].sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999)).slice(0, 5);
</script>

<section class="pad">
	<h1>The Timetable</h1>
	<p class="muted">{boatRoutes.length || busRoutes.length ? 'Every station, ferry landing and bus terminal we follow' : 'Every station we follow'}: departures, elevators{crRoutes.length ? ', service by hour' : ''} and your passport stamps.</p>
	<div class="controls">
		<input type="search" placeholder="Find a station" bind:value={q} aria-label="Find a station" />
		<select bind:value={mode} aria-label="Which stations">
			<option value="all">All lines</option>
			<option value="city">Subway and light rail</option>
			{#if crRoutes.length}<option value="commuter">{crName}</option>{/if}
			<optgroup label="Subway and light rail">
				{#each cityRoutes as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
			</optgroup>
			{#if boatRoutes.length}<option value="ferry">Ferries</option>{/if}
			{#if busRoutes.length}<option value="bus">Silver Line and frequent buses</option>{/if}
			{#if crRoutes.length}
				<optgroup label={crName}>
					{#each crRoutes as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
				</optgroup>
			{/if}
			{#if boatRoutes.length}
				<optgroup label="Ferries">
					{#each boatRoutes as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
				</optgroup>
			{/if}
			{#if busRoutes.length}
				<optgroup label="Silver Line and frequent buses">
					{#each busRoutes as r (r.id)}<option value={r.id}>{r.desc ? `${r.name}, ${r.desc}` : r.name}</option>{/each}
				</optgroup>
			{/if}
		</select>
	</div>
	<p class="small muted count">
		<span>{list.length} {list.length === 1 ? 'station' : 'stations'}</span>
		{#if picked}
			<a href="#/line/{picked.id}">The {picked.name} page</a>
		{:else}
			<button class="linkish" onclick={() => linesHead && scrollPageTo(pageTopOf(linesHead))}>Every line</button>
		{/if}
	</p>
	<ul>
		{#each list as s (s.id)}
			<li>
				<a href="#/station/{s.id}">{s.name}</a>{#if s.hit !== s.name}<span class="area small muted aka">for {s.hit}</span>{/if}{#if s.area}<span class="area small muted">{s.area}</span>{/if}
				{#if passport.stamps[s.id]}<span class="stamp" title="In your passport">stamped</span>{/if}
				<span class="chips">{#each chipsFor(s.routes) as r (r)}<Chip id={r} link={false} />{/each}</span>
			</li>
		{/each}
	</ul>

	<h2 bind:this={linesHead}>Lines</h2>
	<ul>
		{#each net.routes as r (r.id)}
			<li><a href="#/line/{r.id}">{r.desc ? `${r.name}, ${r.desc}` : r.name}</a> <span class="chips"><Chip id={r.id} link={false} /></span></li>
		{/each}
	</ul>
</section>

<style>
	.pad {
		padding: 16px;
	}
	.controls {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	input,
	select {
		padding: 8px 10px;
		border: 2px solid var(--ink);
		background: var(--paper);
		border-radius: 3px;
		flex: 1 1 180px;
		/* A long line name in the list mustn't widen the page. */
		min-width: 0;
		max-width: 100%;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	li {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
	}
	li a {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.chips {
		display: flex;
		flex-shrink: 0;
		gap: 3px;
	}
	.stamp {
		font-family: var(--display);
		font-weight: 700;
		letter-spacing: 0.04em;
		font-size: 0.75rem;
		color: var(--oxblood);
		border: 1.5px solid var(--oxblood);
		padding: 0 4px;
	}
	.count {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	.linkish {
		background: none;
		border: 0;
		padding: 0;
		font: inherit;
		color: inherit;
		text-decoration: underline;
		text-decoration-color: var(--brass);
		cursor: pointer;
	}
	.area {
		margin-left: 8px;
	}
	.aka {
		font-style: italic;
	}
</style>
