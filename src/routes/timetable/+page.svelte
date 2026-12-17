<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import { network } from '#lib/network.svelte.ts';
	import { passport } from '#lib/passport.svelte.ts';

	const net = $derived(network.net!);
	let q = $state('');
	// 'all', 'city', 'commuter', or one route id.
	let mode = $state('all');
	const cityRoutes = $derived(net.routes.filter((r) => r.mode !== 'commuter'));
	const crRoutes = $derived(net.routes.filter((r) => r.mode === 'commuter'));
	const list = $derived(
		Object.values(net.stations)
			.filter((s) => {
				const cr = s.routes.every((r) => r.startsWith('CR-'));
				if (mode === 'city' && cr) return false;
				if (mode === 'commuter' && !s.routes.some((r) => r.startsWith('CR-'))) return false;
				if (mode !== 'all' && mode !== 'city' && mode !== 'commuter' && !s.routes.includes(mode)) return false;
				return !q || s.name.toLowerCase().includes(q.toLowerCase());
			})
			.sort((a, b) => a.name.localeCompare(b.name))
	);
</script>

<section class="pad">
	<h1>The Timetable</h1>
	<p class="muted">Every rail station: departures, elevators, service by hour and your passport stamps.</p>
	<div class="controls">
		<input type="search" placeholder="Find a station" bind:value={q} aria-label="Find a station" />
		<select bind:value={mode} aria-label="Which stations">
			<option value="all">All lines</option>
			<option value="city">Subway and light rail</option>
			<option value="commuter">Commuter Rail</option>
			<optgroup label="Subway and light rail">
				{#each cityRoutes as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
			</optgroup>
			<optgroup label="Commuter Rail">
				{#each crRoutes as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
			</optgroup>
		</select>
	</div>
	<p class="small muted">{list.length} stations</p>
	<ul>
		{#each list as s (s.id)}
			<li>
				<a href="#/station/{s.id}">{s.name}</a>
				{#if passport.stamps[s.id]}<span class="stamp" title="In your passport">stamped</span>{/if}
				<span class="chips">{#each s.routes.slice(0, 5) as r (r)}<Chip id={r} link={false} />{/each}</span>
			</li>
		{/each}
	</ul>

	<h2>Lines</h2>
	<ul>
		{#each net.routes as r (r.id)}
			<li><a href="#/line/{r.id}">{r.name}</a> <span class="chips"><Chip id={r.id} link={false} /></span></li>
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
	}
	.chips {
		display: flex;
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
</style>
