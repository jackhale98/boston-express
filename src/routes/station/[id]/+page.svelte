<script lang="ts">
	import { page } from '$app/state';
	import { onDestroy } from 'svelte';
	import { get, indexIncluded, relId } from '#lib/api.svelte.ts';
	import Chip from '#lib/components/Chip.svelte';
	import HourBars from '#lib/components/HourBars.svelte';
	import { elevatorOutages, live } from '#lib/live.svelte.ts';
	import { network, routeById } from '#lib/network.svelte.ts';
	import { passport } from '#lib/passport.svelte.ts';
	import { serviceDay } from '#lib/game/contracts.ts';

	const id = $derived(page.params.id ?? '');
	const net = $derived(network.net!);
	const station = $derived(net.stations[id]);

	interface Dep {
		id: string;
		routeId: string;
		direction: number;
		headsign: string;
		at: number;
		status: string | null;
	}
	let deps = $state<Dep[]>([]);
	let depError = $state('');
	let perHour = $state<number[] | null>(null);
	let timer: ReturnType<typeof setInterval> | null = null;

	async function loadDeps(stop: string) {
		try {
			// Bus stops at the kerb outside are folded into the station: ask about them too.
			const kerb = Object.entries(net.childToParent)
				.filter(([c, p]) => p === stop && c !== stop && !c.startsWith('place-'))
				.map(([c]) => c)
				.slice(0, 40);
			const doc = await get('/predictions', {
				'filter[stop]': [stop, ...kerb].join(','),
				include: 'trip',
				sort: 'departure_time',
				'fields[prediction]': 'departure_time,arrival_time,direction_id,status',
				'fields[trip]': 'headsign',
				'page[limit]': '30'
			});
			const inc = indexIncluded(doc);
			deps = doc.data
				.map((p) => {
					const t = p.attributes.departure_time ?? p.attributes.arrival_time;
					return {
						id: p.id,
						routeId: relId(p, 'route') ?? '',
						direction: p.attributes.direction_id,
						headsign: inc.get(`trip:${relId(p, 'trip')}`)?.attributes.headsign ?? '',
						at: t ? Date.parse(t) : 0,
						status: p.attributes.status
					};
				})
				.filter((d) => d.at && d.at > Date.now() - 60_000 && net.routes.some((r) => r.id === d.routeId));
			depError = '';
		} catch (e) {
			depError = (e as Error).message;
		}
	}
	async function loadSchedule(stop: string) {
		perHour = null;
		try {
			const doc = await get('/schedules', {
				'filter[stop]': stop,
				'filter[date]': serviceDay(Date.now()),
				'filter[direction_id]': '0',
				'fields[schedule]': 'departure_time'
			});
			const counts = new Array(24).fill(0);
			for (const s of doc.data) {
				const t = s.attributes.departure_time as string | null;
				if (!t) continue;
				counts[Number(t.slice(11, 13))]++;
			}
			perHour = counts;
		} catch {
			perHour = [];
		}
	}

	$effect(() => {
		if (!station) return;
		loadDeps(id);
		loadSchedule(id);
		if (timer) clearInterval(timer);
		timer = setInterval(() => !document.hidden && loadDeps(id), 30_000);
	});
	onDestroy(() => timer && clearInterval(timer));

	const groups = $derived.by(() => {
		const m = new Map<string, Dep[]>();
		for (const d of deps) {
			const k = `${d.routeId}|${d.direction}|${d.headsign}`;
			if (!m.has(k)) m.set(k, []);
			m.get(k)!.push(d);
		}
		return [...m.entries()].map(([k, list]) => ({ key: k, routeId: list[0].routeId, headsign: list[0].headsign, list: list.slice(0, 3) }));
	});
	const alerts = $derived(live.alerts.filter((a) => a.stops.includes(id) && a.effect !== 'ELEVATOR_CLOSURE'));
	const lifts = $derived(elevatorOutages(live.alerts, id));
	const stamp = $derived(passport.stamps[id]);
	const dir0 = $derived(station ? routeById(net, station.routes[0])?.directionDestinations[0] : '');
	let now = $state(Date.now());
	const tick = setInterval(() => (now = Date.now()), 15_000);
	onDestroy(() => clearInterval(tick));
	const mins = (t: number) => Math.max(0, Math.round((t - now) / 60_000));
</script>

{#if !station}
	<section class="pad"><h1>Unknown station</h1><p><a href="#/timetable">Back to the timetable</a></p></section>
{:else}
	<section class="pad">
		<p class="lines">{#each station.routes as r (r)}<Chip id={r} />{/each}</p>
		<h1>{station.name}</h1>
		{#if stamp}
			<p class="stamped">Stamped, {stamp.visits} visit{stamp.visits === 1 ? '' : 's'}</p>
		{:else}
			<p class="small muted">Not in your passport yet. <a href="#/passport">Check in here</a> when you visit.</p>
		{/if}

		<h2>Departures</h2>
		{#if depError}
			<p class="muted">Departures are unavailable right now ({depError}).</p>
		{:else if groups.length === 0}
			<p class="muted">No trains predicted from here right now.</p>
		{:else}
			<table class="deps">
				<tbody>
					{#each groups as g (g.key)}
						<tr>
							<td><Chip id={g.routeId} /></td>
							<td>{g.headsign}</td>
							<td class="num times">
								{#each g.list as d, i (d.id)}{i ? ', ' : ''}{d.status ?? (mins(d.at) === 0 ? 'now' : `${mins(d.at)} min`)}{/each}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}

		<h2>Accessibility</h2>
		{#if lifts.length}
			<ul>{#each lifts as a (a.id)}<li>{a.header}</li>{/each}</ul>
		{:else}
			<p class="muted">No elevator outages reported here.</p>
		{/if}

		{#if alerts.length}
			<h2>Alerts</h2>
			<ul>{#each alerts as a (a.id)}<li>{a.header}</li>{/each}</ul>
		{/if}

		<h2>Service by hour</h2>
		<p class="small muted">Scheduled departures per hour today, counting one direction of every line here{station.routes.length === 1 ? ` (toward ${dir0})` : ''}. Measured waits from history come with the Almanac.</p>
		{#if perHour === null}
			<p class="muted">Loading the schedule…</p>
		{:else if perHour.length === 0 || perHour.every((n) => n === 0)}
			<p class="muted">No scheduled departures found for today.</p>
		{:else}
			<HourBars counts={perHour} label="Scheduled trains per hour at {station.name}" />
		{/if}
	</section>
{/if}

<style>
	.pad {
		padding: 16px;
	}
	.lines {
		display: flex;
		gap: 4px;
		margin-bottom: 6px;
	}
	.stamped {
		display: inline-block;
		font-family: var(--display);
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--oxblood);
		border: 2px solid var(--oxblood);
		padding: 2px 8px;
		transform: rotate(-2deg);
	}
	.deps {
		width: 100%;
		border-collapse: collapse;
	}
	.deps td {
		padding: 8px 6px;
		border-bottom: 1px solid var(--rule);
	}
	.deps td:first-child {
		width: 2.6em;
	}
	.times {
		text-align: right;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.1rem;
	}
</style>
