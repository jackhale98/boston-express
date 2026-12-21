<script lang="ts">
	// The leased line: the improvement's level, and the line the company leases in this city. Moved from the
	// Office's old Company tab.
	import { game } from '#lib/game/store.svelte.ts';
	import { lineIn } from '#lib/game/engine.ts';
	import { lineModesFor } from '#lib/game/meta.ts';
	import { network } from '#lib/network.svelte.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import { desk } from '../desk.svelte.ts';
	import UpgradeRow from './UpgradeRow.svelte';

	const s = $derived(desk.s!);
	const city = $derived(desk.city);
	const cities = $derived(Object.keys(s.offices).length > 0 || view.id !== desk.home.id);
	// Lines the company can charter: in Boston, Commuter Rail, buses and boats come with their charters.
	const lines = $derived(network.net!.routes.filter((r) => (lineModesFor(city, desk.tier) as string[]).includes(r.mode)));
</script>

<UpgradeRow key="charters" open />
{#if desk.here.charters}
	<label class="row small" for="charter">Leased line{cities ? ` in ${city.name}` : ''}</label>
	<select id="charter" value={lineIn(s, city) ?? ''} onchange={(e) => game.dispatch({ type: 'charter', routeId: (e.currentTarget as HTMLSelectElement).value })}>
		<option value="" disabled>Choose a line</option>
		{#each lines as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
	</select>
{/if}

<style>
	select {
		padding: 6px;
		border: 2px solid var(--ink);
		background: var(--paper);
	}
	.row {
		display: block;
		margin-top: 10px;
	}
</style>
