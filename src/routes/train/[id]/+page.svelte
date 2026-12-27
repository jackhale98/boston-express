<script lang="ts">
	import { trainPlace } from '#lib/trainplace.ts';
	import { page } from '$app/state';
	import Chip from '#lib/components/Chip.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { network, routeById } from '#lib/network.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { byClock } from '#lib/game/engine.ts';
	import { jump } from '#lib/jump.svelte.ts';
	import BackLink from '#lib/hq/BackLink.svelte';

	const id = $derived(page.params.id ?? '');
	const net = $derived(network.net!);
	const v = $derived(live.vehicles[id]);
	const route = $derived(v ? routeById(net, v.routeId) : undefined);
	// Where it most likely is now, allowing for the report's age (trainplace.ts); live.clock ticks every few seconds.
	const place = $derived(v ? trainPlace(net, v, live.clock) : null);
	// The station named after "stopped at", "arriving at" or "heading for": with predictions, maybe past the reported one.
	const stn = $derived(place ? (place.kind === 'between' ? place.to : place.kind === 'leaving' ? place.next : place.station) : (v?.stop ?? null));
	// One line per job aboard, however many lots of it caught this train.
	const cargo = $derived(
		(game.state?.shipments ?? [])
			.filter((s) => s.status === 'active')
			.map((s) => ({ s, crates: s.lots.filter((l) => l.vehicleId === id && l.state === 'riding').reduce((n, l) => n + l.crates, 0) }))
			.filter((c) => c.crates > 0)
	);
	const words: Record<string, string> = {
		EMPTY: 'Empty',
		MANY_SEATS_AVAILABLE: 'Plenty of room',
		FEW_SEATS_AVAILABLE: 'Some crowding',
		STANDING_ROOM_ONLY: 'Standing room only',
		CRUSHED_STANDING_ROOM_ONLY: 'Very crowded',
		FULL: 'Full',
		NOT_ACCEPTING_PASSENGERS: 'Not in service'
	};
</script>

<section class="pad">
	<BackLink />
	{#if !v || !route}
		<h1>Not reporting</h1>
		<p>This train, boat or bus has finished its trip or stopped sending its position. <a href="#/board">Back to the board</a></p>
	{:else}
		<p class="line"><Chip id={route.id} /> <a href="#/line/{route.id}">{route.name}</a></p>
		{#if byClock(v.label)}
			<h1>The <span class="num">{v.label}</span> {route.mode === 'ferry' ? 'boat' : route.mode === 'bus' ? 'bus' : 'train'}</h1>
		{:else}
			<h1>{route.mode === 'commuter' ? 'Train' : route.mode === 'ferry' ? 'Boat' : route.mode === 'bus' ? 'Bus' : 'Car'} <span class="num">{v.label}</span></h1>
		{/if}
		<p>
			To <b>{v.headsign || route.directionDestinations[v.direction]}</b>,
			{#if place?.kind === 'leaving'}leaving <a href="#/station/{place.station}">{net.stations[place.station]?.name}</a> for
				<a href="#/station/{place.next}">{net.stations[place.next]?.name}</a>{:else}{place?.kind === 'at' ? 'stopped at' : place?.kind === 'arriving' ? 'arriving at' : 'heading for'}
				{#if stn}<a href="#/station/{stn}">{net.stations[stn]?.name}</a>{:else}an unknown stop{/if}{/if}.
		</p>
		{#if v.source === 'timetable'}
			<p class="small muted">Placed from the published timetable: this route isn't reporting live positions.</p>
		{:else}
			<p class="small muted">Position updated {Math.round((Date.now() - v.updatedAt) / 1000)}s ago.</p>
		{/if}

		{#if cargo.length}
			<div class="waybill">
				{#each cargo as c (c.s.id)}
					<p>
						Carrying your {c.crates} crates of {c.s.contract.goods}, bound for {net.stations[c.s.contract.to]?.name}.
						<a href="#/on-the-way" onclick={() => (jump.job = c.s.id)}>See the job</a>
					</p>
				{/each}
			</div>
		{/if}

		{#if v.carriages[0]?.occupancy === 'ESTIMATE'}
			{@const pct = v.carriages[0].pct ?? 0}
			<h2>Crowding</h2>
			<p>
				<span class="meter"><span style:width="{Math.min(100, pct)}%"></span></span>
				<span class="num small">about {pct}%</span>
			</p>
			<p class="small muted">The MTA doesn’t report how full its trains are. This is how full this line usually is at this hour, from its turnstile counts.</p>
		{:else if v.carriages.length}
			<h2>Cars</h2>
			<table>
				<thead><tr><th>Car</th><th>Crowding</th></tr></thead>
				<tbody>
					{#each v.carriages as c, i (i)}
						<tr>
							<td class="num">{c.label}</td>
							<td>
								{#if c.pct !== null}
									<span class="meter"><span style:width="{Math.min(100, c.pct)}%"></span></span>
									<span class="num small">{c.pct}%</span>
								{:else}
									<span class="muted">{c.occupancy ? (words[c.occupancy] ?? 'Reported') : ''}</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	{/if}
</section>

<style>
	.pad {
		padding: 16px;
	}
	.line {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.waybill {
		border: 2px dashed var(--brass);
		padding: 8px 12px;
		margin: 12px 0;
	}
	table {
		border-collapse: collapse;
		width: 100%;
	}
	th,
	td {
		text-align: left;
		padding: 6px 8px 6px 0;
		border-bottom: 1px solid var(--rule);
	}
	.meter {
		display: inline-block;
		width: 120px;
		height: 8px;
		background: var(--paper-2);
		border-radius: 4px;
		vertical-align: middle;
		overflow: hidden;
	}
	.meter span {
		display: block;
		height: 100%;
		background: var(--ink-2);
		border-radius: 4px;
	}
</style>
