<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { legMinutes, network, stripFor } from '#lib/network.svelte.ts';
	import { haversineKm } from '#lib/geo.ts';

	const net = $derived(network.net!);
	// Gap between trains right now: one end-to-end run divided by the trains in that direction.
	const rows = $derived(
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
				const d0 = vs.filter((v) => v.direction === 0).length;
				const d1 = vs.filter((v) => v.direction === 1).length;
				const n = Math.max(1, (d0 + d1) / 2);
				return { r, run: Math.round(run), trains: d0 + d1, gap: vs.length ? Math.round(run / n) : null };
			})
	);
	const ledgerMax = $derived(Math.max(1, ...rows.map((x) => x.gap ?? 0)));
</script>

<section class="pad">
	<h1>The Almanac</h1>
	<p>How the railway is running, measured. The long view, with travel-time and wait-time records back to 2016, is being typeset next from the MBTA’s published performance data.</p>

	<h2>Spacing between trains, right now</h2>
	<p class="small muted">Estimated from the trains reporting this minute and a typical end-to-end run. Shorter is better.</p>
	<table>
		<thead>
			<tr><th></th><th>Line</th><th>Trains</th><th>About every</th></tr>
		</thead>
		<tbody>
			{#each rows as x (x.r.id)}
				<tr>
					<td><Chip id={x.r.id} /></td>
					<td>{x.r.name}</td>
					<td class="num">{x.trains}</td>
					<td class="num">
						{#if x.gap}
							<span class="bar"><span style:width="{(x.gap / ledgerMax) * 100}%" style:background={x.r.color}></span></span>
							{x.gap} min
						{:else}<span class="muted">No trains</span>{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>

	<h2>Coming to the Almanac</h2>
	<ul>
		<li>Trip-time explorer: the range of travel times between any two stations, by hour and weekday.</li>
		<li>Wait-time explorer: how often “every 6 minutes” really means 4 to 9.</li>
		<li>Elevator league table: stations ranked by hours out of service.</li>
		<li>On this day: today’s service against the same day last year.</li>
	</ul>
	<p class="small muted">Station pages already show scheduled service by hour.</p>
</section>

<style>
	.pad {
		padding: 16px;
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
	td:first-child {
		width: 2.6em;
	}
	.bar {
		display: inline-block;
		width: 70px;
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
	}
</style>
