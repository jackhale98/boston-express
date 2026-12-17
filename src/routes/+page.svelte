<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import LiveMap from '#lib/components/LiveMap.svelte';
	import Strip from '#lib/components/Strip.svelte';
	import { elevatorOutages, live, routeHealth } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';

	const net = $derived(network.net!);
	const city = $derived(net.routes.filter((r) => r.mode !== 'commuter'));
	const commuter = $derived(net.routes.filter((r) => r.mode === 'commuter'));
	let selected = $state('Red');

	const counts = $derived.by(() => {
		const m: Record<string, number> = {};
		for (const v of Object.values(live.vehicles)) m[v.routeId] = (m[v.routeId] ?? 0) + 1;
		return m;
	});
	const serviceAlerts = $derived(live.alerts.filter((a) => a.routes.length && a.effect !== 'ELEVATOR_CLOSURE' && a.effect !== 'ESCALATOR_CLOSURE' && a.lifecycle !== 'UPCOMING'));
	const lifts = $derived(elevatorOutages(live.alerts));
	const healthWord = { normal: 'Running normally', delays: 'Delays', disrupted: 'Disrupted' };
</script>

<LiveMap />

<section class="pad">
	<h1>The Dispatcher’s Board</h1>
	<p class="muted small">
		{Object.keys(live.vehicles).length} trains are reporting their positions. {serviceAlerts.length || 'No'} service alert{serviceAlerts.length === 1 ? '' : 's'}, {lifts.length || 'no'} elevator{lifts.length === 1 ? '' : 's'} out.
	</p>

	<table class="health">
		<tbody>
			{#each city as r (r.id)}
				{@const h = routeHealth(live.alerts, r.id)}
				<tr>
					<td><Chip id={r.id} /></td>
					<td><a href="#/line/{r.id}">{r.name}</a></td>
					<td class="num">{counts[r.id] ?? 0} <span class="muted small">{counts[r.id] === 1 ? 'train' : 'trains'}</span></td>
					<td class="health-{h}">{healthWord[h]}</td>
				</tr>
			{/each}
		</tbody>
	</table>

	<h2>On the line</h2>
	<div class="picker" role="tablist" aria-label="Choose a line">
		{#each city as r (r.id)}
			<button role="tab" aria-selected={selected === r.id} onclick={() => (selected = r.id)} style:--c={r.color}>{r.short}</button>
		{/each}
	</div>
	{#key selected}
		<Strip routeId={selected} />
	{/key}

	<h2>Service alerts</h2>
	{#if serviceAlerts.length === 0}
		<p class="muted">No service alerts on the rail lines right now.</p>
	{:else}
		<ul class="alerts">
			{#each serviceAlerts.slice(0, 12) as a (a.id)}
				<li>
					<span class="chips">{#each a.routes.slice(0, 4) as r (r)}<Chip id={r} />{/each}</span>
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
				<li>
					{#each a.stops.slice(0, 1) as s (s)}<a href="#/station/{s}"><b>{net.stations[s]?.name}</b></a>{/each}
					<span class="small">{a.short}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<h2>Commuter Rail</h2>
	<table class="health">
		<tbody>
			{#each commuter as r (r.id)}
				{@const h = routeHealth(live.alerts, r.id)}
				<tr>
					<td><Chip id={r.id} /></td>
					<td><a href="#/line/{r.id}">{r.name}</a></td>
					<td class="num">{counts[r.id] ?? 0} <span class="muted small">{counts[r.id] === 1 ? 'train' : 'trains'}</span></td>
					<td class="health-{h}">{healthWord[h]}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</section>

<style>
	.pad {
		padding: 16px;
	}
	.health {
		width: 100%;
		border-collapse: collapse;
	}
	.health td {
		padding: 7px 6px;
		border-bottom: 1px solid var(--rule);
	}
	.health td:first-child {
		width: 2.6em;
	}
	.health td:last-child {
		text-align: right;
		font-family: var(--display);
		font-weight: 700;
		white-space: nowrap;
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
	.chips {
		display: inline-flex;
		gap: 3px;
		flex: none;
	}
</style>
