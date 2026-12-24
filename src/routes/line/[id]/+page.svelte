<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { WIDE } from '#lib/wide.ts';
	import { followId } from '#lib/goto.ts';
	import { page } from '$app/state';
	import Chip from '#lib/components/Chip.svelte';
	import RailMap from '#lib/components/RailMap.svelte';
	import Strip from '#lib/components/Strip.svelte';
	import { live, routeHealth, serviceAlerts } from '#lib/live.svelte.ts';
	import { network, routeById } from '#lib/network.svelte.ts';
	import BackLink from '#lib/hq/BackLink.svelte';
	import { back } from '#lib/back.svelte.ts';

	const id = $derived(page.params.id ?? '');
	const net = $derived(network.net!);
	const wide = new MediaQuery(WIDE, false);
	const route = $derived(routeById(net, id));
	$effect(() => followId(id, !!route));
	const alerts = $derived(serviceAlerts(live.alerts, id));
	const trains = $derived(Object.values(live.vehicles).filter((v) => v.routeId === id));
	const mode = $derived(net.routes.find((r) => r.id === id)?.mode);
	const what = $derived(mode === 'bus' ? 'buses' : mode === 'ferry' ? 'boats' : 'trains');
	const cap = $derived(what[0].toUpperCase() + what.slice(1));
	const stations = $derived(Object.values(net.stations).filter((s) => s.routes.includes(id)).map((s) => s.id));
	const health = $derived(routeHealth(live.alerts, id));
	/** Without its trains or their alerts, nothing here says how the line is running. */
	const heard = $derived(live.fresh && live.alertsFresh && !live.silent.includes(id));
	const words = { normal: 'Running normally', delays: 'Delays reported', disrupted: 'Service disrupted' };
</script>

{#if !route}
	<section class="pad"><BackLink /><h1>Unknown line</h1></section>
{:else}
	{#if back.to}<div class="pad-back"><BackLink /></div>{/if}
	{#if !wide.current}{#key id}<RailMap height="34vh" focus={stations} line={id} />{/key}{/if}
	<div class:split={wide.current}>
	<section class="pad">
		<p><Chip id={route.id} link={false} /></p>
		<h1>{route.name}</h1>
		{#if heard}
			<p class="health-{health}"><b>{words[health]}</b>, with <span class="num">{trains.length}</span> {what} reporting</p>
		{:else if live.checked}
			<p><b>No live data</b></p>
		{/if}

		{#if alerts.length}
			<ul class="alerts">{#each alerts as a (a.id)}<li>{a.header}</li>{/each}</ul>
		{/if}

		<h2>On the line</h2>
		<Strip routeId={route.id} />

		<h2>{cap}</h2>
		{#if trains.length === 0}
			<p class="muted">{heard ? `No ${what} reporting on this line right now.` : 'No live data.'}</p>
		{:else}
			<ul class="trains">
				{#each trains as v (v.id)}
					<li>
						<a href="#/train/{v.id}"><b class="num">{v.label}</b></a>
						to {v.headsign || route.directionDestinations[v.direction]}
						<span class="muted small">
							{v.status === 'STOPPED_AT' ? 'at' : 'approaching'} {v.stop ? net.stations[v.stop]?.name : 'unknown'}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
	{#if wide.current}
		<div class="side-map">{#key id}<RailMap height="calc(100dvh - var(--mast-h, 60px) - var(--nav-h) - 66px)" focus={stations} line={id} />{/key}</div>
	{/if}
	</div>
{/if}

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
	.pad-back {
		padding: 12px 16px 0;
	}
	.alerts li {
		margin-bottom: 6px;
	}
	.trains {
		list-style: none;
		padding: 0;
	}
	.trains li {
		padding: 6px 0;
		border-bottom: 1px solid var(--rule);
	}
</style>
