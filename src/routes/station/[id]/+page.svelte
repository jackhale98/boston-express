<script lang="ts">
	import { followId } from '#lib/goto.ts';
	import { page } from '$app/state';
	import { onDestroy } from 'svelte';
	import { get, indexIncluded, relId, type Doc } from '#lib/api.svelte.ts';
	import Chip from '#lib/components/Chip.svelte';
	import HourBars from '#lib/components/HourBars.svelte';
	import { elevatorOutages, live } from '#lib/live.svelte.ts';
	import { network, routeById } from '#lib/network.svelte.ts';
	import { passport } from '#lib/passport.svelte.ts';
	import { serviceDay } from '#lib/game/contracts.ts';
	import { bostonClock } from '#lib/game/meta.ts';
	import { city } from '#lib/city.svelte.ts';
	import { SERVER_URL } from '#lib/dispatcher.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { tierIn, unlocked } from '#lib/game/meta.ts';
	import { jump } from '#lib/jump.svelte.ts';

	const id = $derived(page.params.id ?? '');
	const net = $derived(network.net!);
	// Whether the company could open a branch at this station: it holds a charter in this city that brings them.
	const branchHere = $derived.by(() => {
		const s = game.state;
		if (!s) return null;
		if (s.branches.some((b) => b.station === id)) return 'open';
		const tier = tierIn(s, city.pack);
		return tier >= 0 && unlocked(city.pack, tier, 'branches') ? 'can' : null;
	});
	const station = $derived(net.stations[id]);
	$effect(() => followId(id, !!station));

	interface Dep {
		/** The trip: a live prediction and the timetable entry for the same trip are one departure. */
		trip: string;
		routeId: string;
		direction: number;
		headsign: string;
		at: number;
		status: string | null;
		/** From the timetable: no live prediction for this trip yet. */
		scheduled: boolean;
	}
	let deps = $state<Dep[]>([]);
	let depError = $state('');
	/** The station whose departures are on screen: until the first answer comes, the list says it's looking. */
	let depsFor = $state('');
	/** Scheduled departures per hour today, by line (one direction each). */
	let hoursByRoute = $state<Map<string, number[]> | null>(null);
	/** The line the page is narrowed to; every line when null. Busy stations list a lot. */
	let only = $state<string | null>(null);
	$effect(() => {
		void id;
		only = null;
	});
	let timer: ReturnType<typeof setInterval> | null = null;

	/** "13:05", or "25:05" after midnight: the MBTA's service-day clock for schedule filters. */
	function serviceClock(t: number): string {
		const { hour, minute } = bostonClock(t);
		const h = hour < 3 ? hour + 24 : hour;
		return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
	}

	/** Cities read through the Dispatcher: departures come from the trip updates it already reads. */
	async function loadServerDeps(stop: string) {
		try {
			if (!SERVER_URL) throw new Error('no Dispatcher is set up');
			const res = await fetch(`${SERVER_URL}/departures?city=${encodeURIComponent(city.id)}&stop=${encodeURIComponent(stop)}`);
			if (!res.ok) throw new Error(`the Dispatcher answered ${res.status}`);
			const body = (await res.json()) as { departures: Omit<Dep, 'status' | 'scheduled'>[] };
			const now = Date.now();
			deps = body.departures.filter((d) => d.at > now - 60_000).map((d) => ({ ...d, status: null, scheduled: false }));
			depError = '';
		} catch (e) {
			depError = (e as Error).message;
		}
		depsFor = stop;
	}

	async function loadDeps(stop: string) {
		if (!city.mbta) return loadServerDeps(stop);
		try {
			// Bus stops at the kerb outside are folded into the station: ask about them too. Only lines we
			// follow, and only departures: a bus ending its run here arrives but doesn't leave.
			const kerb = Object.entries(net.childToParent)
				.filter(([c, p]) => p === stop && c !== stop && !c.startsWith('place-'))
				.map(([c]) => c)
				.slice(0, 40);
			const stops = [stop, ...kerb].join(',');
			const routes = station.routes.join(',');
			const now = Date.now();
			// Live predictions show as soon as they come; the timetable fills in behind them.
			const predP = get('/predictions', {
				'filter[stop]': stops,
				'filter[route]': routes,
				include: 'trip',
				'fields[prediction]': 'departure_time,direction_id,status',
				'fields[trip]': 'headsign',
				'page[limit]': '150'
			});
			const schedP = get('/schedules', {
				'filter[stop]': stops,
				'filter[route]': routes,
				'filter[date]': serviceDay(now),
				'filter[min_time]': serviceClock(now - 60_000),
				'filter[max_time]': serviceClock(now + 3 * 3600_000),
				include: 'trip',
				'fields[schedule]': 'departure_time,direction_id',
				sort: 'departure_time',
				'fields[trip]': 'headsign',
				'page[limit]': '200'
			}).catch(() => null);
			const pred = await predP;
			// Nothing live (a railroad station between trains): wait for the timetable rather than say nothing leaves.
			if (pred.data.length) show(pred, null, now);
			if (stop !== id) return;
			const sched = await schedP;
			if (stop === id) show(pred, sched, now);
		} catch (e) {
			depError = (e as Error).message;
			depsFor = stop;
		}
	}
	function show(pred: Doc, sched: Doc | null, now: number) {
		const byTrip = new Map<string, Dep>();
		// Trips with a live prediction, even one that no longer leaves (skipped or cancelled): their
		// timetable entry doesn't count.
		const predicted = new Set<string>();
		const add = (doc: typeof pred, scheduled: boolean) => {
			const inc = indexIncluded(doc);
			for (const p of doc.data) {
				const t = p.attributes.departure_time as string | null;
				const trip = relId(p, 'trip') ?? p.id;
				if (!scheduled) predicted.add(trip);
				else if (predicted.has(trip)) continue;
				// The API repeats a prediction once per stop asked about; the first is enough.
				if (!t || (scheduled && byTrip.has(trip)) || (!scheduled && byTrip.get(trip)?.scheduled === false)) continue;
				byTrip.set(trip, {
					trip,
					routeId: relId(p, 'route') ?? '',
					direction: p.attributes.direction_id,
					headsign: inc.get(`trip:${trip}`)?.attributes.headsign ?? '',
					at: Date.parse(t),
					status: scheduled ? null : p.attributes.status,
					scheduled
				});
			}
		};
		add(pred, false);
		if (sched) add(sched, true);
		deps = [...byTrip.values()]
			.filter((d) => d.at > now - 60_000 && net.routes.some((r) => r.id === d.routeId))
			.sort((x, y) => x.at - y.at);
		depError = '';
		depsFor = id;
	}
	async function loadSchedule(stop: string) {
		hoursByRoute = null;
		// The day's timetable by hour comes from the MBTA; other cities don't have it here yet.
		if (!city.mbta) return;
		try {
			const doc = await get('/schedules', {
				'filter[stop]': stop,
				'filter[date]': serviceDay(Date.now()),
				'filter[direction_id]': '0',
				'fields[schedule]': 'departure_time'
			});
			const by = new Map<string, number[]>();
			for (const s of doc.data) {
				const t = s.attributes.departure_time as string | null;
				const r = relId(s, 'route');
				if (!t || !r) continue;
				const counts = by.get(r) ?? by.set(r, new Array(24).fill(0)).get(r)!;
				counts[Number(t.slice(11, 13))]++;
			}
			hoursByRoute = by;
		} catch {
			hoursByRoute = new Map();
		}
	}

	$effect(() => {
		if (!station) return;
		// The day's hour-by-hour timetable is the heavy ask; it waits until the departures are in.
		const at = id;
		loadDeps(at).finally(() => at === id && loadSchedule(at));
		if (timer) clearInterval(timer);
		timer = setInterval(() => !document.hidden && loadDeps(id), 30_000);
	});
	onDestroy(() => timer && clearInterval(timer));

	const perHour = $derived.by(() => {
		if (!hoursByRoute) return null;
		const rows = only ? [hoursByRoute.get(only) ?? []] : [...hoursByRoute.values()];
		return rows.length ? new Array(24).fill(0).map((_, h) => rows.reduce((a, r) => a + (r[h] ?? 0), 0)) : [];
	});
	/** The station's lines, for the filter: only worth showing when there's more than one. */
	const lineChoices = $derived(station ? station.routes.map((r) => routeById(net, r)).filter((r) => !!r) : []);
	const groups = $derived.by(() => {
		const m = new Map<string, Dep[]>();
		for (const d of deps) {
			if (only && d.routeId !== only) continue;
			const k = `${d.routeId}|${d.direction}|${d.headsign}`;
			if (!m.has(k)) m.set(k, []);
			m.get(k)!.push(d);
		}
		// Soonest first; rail, then boats, then buses, as the lines are ordered.
		return [...m.entries()]
			.map(([k, all]) => {
				// Where trains are predicted, the timetable only fills in after the last prediction: a
				// scheduled train between two live ones has most likely been dropped.
				const lastLive = Math.max(0, ...all.filter((d) => !d.scheduled).map((d) => d.at));
				const list = all.filter((d) => !d.scheduled || d.at > lastLive).slice(0, 3);
				return { key: k, routeId: list[0].routeId, headsign: list[0].headsign, list };
			})
			.sort((a, b) => a.list[0].at - b.list[0].at);
	});
	const alerts = $derived(live.alerts.filter((a) => a.stops.includes(id) && a.effect !== 'ELEVATOR_CLOSURE'));
	const lifts = $derived(elevatorOutages(live.alerts, id));
	const stamp = $derived(passport.stamps[id]);
	const dir0 = $derived(station ? routeById(net, station.routes[0])?.directionDestinations[0] : '');
	let now = $state(Date.now());
	const tick = setInterval(() => (now = Date.now()), 15_000);
	onDestroy(() => clearInterval(tick));
	const mins = (t: number) => Math.max(0, Math.round((t - now) / 60_000));
	const clock = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }).replace(' AM', ' am').replace(' PM', ' pm');
	/** Live: minutes away. From the timetable: soon ones in minutes, later ones by the clock. */
	const when = (d: Dep) => (d.status ? d.status : mins(d.at) === 0 ? 'now' : mins(d.at) <= 45 ? `${mins(d.at)} min` : clock(d.at));
	const anySched = $derived(groups.some((g) => g.list.some((d) => d.scheduled)));
</script>

{#if !station}
	<section class="pad"><h1>Unknown station</h1><p><a href="#/timetable">Back to the timetable</a></p></section>
{:else}
	<section class="pad">
		<p class="lines">{#each station.routes as r (r)}<Chip id={r} />{/each}</p>
		<h1>{station.name}</h1>
		{#if station.area}<p class="where muted">{station.area}{station.borough && station.borough !== station.area ? `, ${station.borough}` : ''}</p>{/if}
		{#if stamp}
			<p class="stamped">Stamped, {stamp.visits} visit{stamp.visits === 1 ? '' : 's'}</p>
		{:else}
			<p class="small muted">Not in your passport yet. <a href="#/passport">Check in here</a> when you visit.</p>
		{/if}

		{#if branchHere === 'open'}
			<p class="small">Your company has a branch office here.</p>
		{:else if branchHere === 'can'}
			<p class="small"><a href="#/" onclick={() => (jump.branch = id)}>Open a branch office here</a></p>
		{/if}

		{#if lineChoices.length > 1}
			<div class="chips" role="radiogroup" aria-label="Show one line">
				<button role="radio" aria-checked={only === null} onclick={() => (only = null)}>All lines</button>
				{#each lineChoices as r (r.id)}
					<button role="radio" aria-checked={only === r.id} onclick={() => (only = only === r.id ? null : r.id)} title={r.name}>
						<span class="mark" style:background={r.color}></span>{r.short || r.name}
					</button>
				{/each}
			</div>
		{/if}

		<h2>Departures</h2>
		{#if depError}
			<p class="muted">Departures are unavailable right now ({depError}).</p>
		{:else if depsFor !== id}
			<p class="muted">Looking up departures…</p>
		{:else if groups.length === 0}
			<p class="muted">{only ? `No ${routeById(net, only)?.name ?? 'trains'} leave from here in the next three hours.` : 'Nothing leaves from here in the next three hours.'}</p>
		{:else}
			<table class="deps">
				<tbody>
					{#each groups as g (g.key)}
						<tr>
							<td><Chip id={g.routeId} /></td>
							<td>{g.headsign}</td>
							<td class="num times">
								{#each g.list as d, i (d.trip)}{i ? ', ' : ''}<span class:sched={d.scheduled} title={d.scheduled ? 'From the timetable' : 'Live prediction'}>{when(d)}</span>{/each}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if anySched}<p class="small muted">Times in italics are from the timetable; the rest are live.</p>{/if}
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

		{#if city.mbta}
		<h2>Service by hour</h2>
		<p class="small muted">Scheduled departures per hour today, counting one direction of {only ? `the ${routeById(net, only)?.name ?? 'line'}` : 'every line here'}{station.routes.length === 1 ? ` (toward ${dir0})` : ''}. Measured waits from history come with the Almanac.</p>
		{#if perHour === null}
			<p class="muted">Loading the schedule…</p>
		{:else if perHour.length === 0 || perHour.every((n) => n === 0)}
			<p class="muted">No scheduled departures found for today.</p>
		{:else}
			<HourBars counts={perHour} label="Scheduled {only ? `${routeById(net, only)?.name ?? ''} ` : ''}departures per hour at {station.name}" />
		{/if}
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
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 14px 0 0;
	}
	.chips button {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 36px;
		padding: 2px 12px;
		border: 1px solid var(--ink);
		border-radius: 18px;
		background: transparent;
		color: var(--ink);
		font-family: var(--display);
		font-weight: 700;
		cursor: pointer;
	}
	.chips button[aria-checked='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.mark {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		border: 1px solid var(--paper);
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
	.sched {
		font-style: italic;
		font-weight: 500;
		color: var(--ink-2);
	}
	.times {
		text-align: right;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.1rem;
	}
	.where {
		margin: -6px 0 10px;
	}
</style>
