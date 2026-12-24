<script lang="ts">
	import { followId } from '#lib/goto.ts';
	import { page } from '$app/state';
	import { onDestroy } from 'svelte';
	import { get, indexIncluded, relId, type Doc } from '#lib/api.svelte.ts';
	import Chip from '#lib/components/Chip.svelte';
	import LineHours from '#lib/components/LineHours.svelte';
	import { elevatorOutages, live, serviceAlerts, spareElevatorOut } from '#lib/live.svelte.ts';
	import { clockWords } from '#lib/feed.ts';
	import { hoursOf, localHour, routeSchedule, serviceByHour, type ServiceHours, timetableAt, useSchedule, zoneOfCity } from '#lib/schedule.ts';
	import { network, routeById } from '#lib/network.svelte.ts';
	import { passport } from '#lib/passport.svelte.ts';
	import { stampStations } from '#lib/netbuild.ts';
	import { serviceDay } from '#lib/game/contracts.ts';
	import { bostonClock } from '#lib/game/meta.ts';
	import { city } from '#lib/city.svelte.ts';
	import { SERVER_URL } from '#lib/dispatcher.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { tierIn, unlocked } from '#lib/game/meta.ts';
	import { jump } from '#lib/jump.svelte.ts';
	import BackLink from '#lib/hq/BackLink.svelte';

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
	/** Live departures couldn't be had (offline, or the MBTA not answering): the timetable on the phone stands in. */
	let depError = $state('');
	/** The station whose departures are on screen: until the first answer comes, the list says it's looking. */
	let depsFor = $state('');
	/** Scheduled departures per hour today, by line, both directions. */
	let hoursByRoute = $state<Map<string, ServiceHours[]> | null>(null);
	/** The day's timetable by hour couldn't be fetched. */
	let hoursFailed = $state(false);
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

	/**
	 * The stops to ask the MBTA about for a station: bus stops at the kerb outside and ferry piers nearby
	 * (Long Wharf at Aquarium) are folded into it, so they're asked about too.
	 */
	function stopsOf(stop: string): string {
		const kerb = Object.entries(net.childToParent)
			.filter(([c, p]) => p === stop && c !== stop && !c.startsWith('place-'))
			.map(([c]) => c)
			.slice(0, 40);
		return [stop, ...kerb].join(',');
	}

	async function loadDeps(stop: string) {
		if (!city.mbta) return loadServerDeps(stop);
		try {
			// Only lines we follow, and only departures: a bus ending its run here arrives but doesn't leave.
			const stops = stopsOf(stop);
			const routes = net.stations[stop].routes.join(',');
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
	/** Departures by hour from the timetable kept on the phone. */
	function hoursKept(stop: string): Map<string, ServiceHours[]> {
		keepSchedule();
		const by = new Map<string, ServiceHours[]>();
		for (const r of net.stations[stop].routes) {
			const day = serviceByHour(r, stop, Date.now());
			if (day) by.set(r, day);
		}
		return by;
	}
	async function loadSchedule(stop: string) {
		hoursByRoute = null;
		hoursFailed = false;
		// The MBTA gives the day's timetable by hour; other cities' is counted from the timetable on the phone.
		if (!city.mbta) {
			hoursByRoute = hoursKept(stop);
			return;
		}
		try {
			// Every stop folded into the station (ferry piers too), both directions, and only the lines we follow:
			// a terminus counts the trains leaving it, and Braintree doesn't count buses the app doesn't show.
			const followed = new Set(net.stations[stop].routes);
			const doc = await get('/schedules', {
				'filter[stop]': stopsOf(stop),
				'filter[route]': [...followed].join(','),
				'filter[date]': serviceDay(Date.now()),
				'fields[schedule]': 'departure_time,direction_id'
			});
			const by = new Map<string, [number, number][]>();
			const trips = new Set<string>();
			for (const s of doc.data) {
				const t = s.attributes.departure_time as string | null;
				const r = relId(s, 'route');
				if (!t || !r || !followed.has(r)) continue;
				// A trip calling at two of the station's stops leaves it once.
				const trip = relId(s, 'trip');
				if (trip && trips.has(trip)) continue;
				if (trip) trips.add(trip);
				// After midnight it's still this service day.
				const m = Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16));
				(by.get(r) ?? by.set(r, []).get(r)!).push([s.attributes.direction_id as number, m < 240 ? m + 1440 : m]);
			}
			if (stop === id) hoursByRoute = new Map([...by].map(([r, deps]) => [r, hoursOf(deps)]));
		} catch {
			if (stop !== id) return;
			hoursByRoute = hoursKept(stop);
			hoursFailed = !hoursByRoute.size;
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

	/** Each line's day here, each way it goes, in the order the station lists them; null while it's being fetched. */
	const lineDays = $derived.by(() => {
		if (!hoursByRoute || !station) return null;
		const by = hoursByRoute;
		const here = station.name;
		return [...new Set(station.routes)].flatMap((id) => {
			const r = routeById(net, id);
			if (!r || (only && id !== only)) return [];
			const ways = (by.get(id) ?? []).flatMap((day, way) => {
				if (day.first < 0) return [];
				const [name, end] = [r.directionNames?.[way] || (way ? 'Inbound' : 'Outbound'), r.directionDestinations?.[way]];
				return [{ to: end && end !== here ? `${name} to ${end}` : name, day }];
			});
			return ways.length ? [{ id, name: r.name, ways }] : [];
		});
	});
	const hourNow = $derived(Math.floor(localHour(live.clock, zoneOfCity(city.id))));
	/** The station's lines, for the filter: only worth showing when there's more than one. */
	const lineChoices = $derived(station ? [...new Set(station.routes)].map((r) => routeById(net, r)).filter((r) => !!r) : []);
	let scheduleReady = false;
	/** The phone's timetable, put to use if the game hasn't already. */
	function keepSchedule() {
		if (!scheduleReady && net.schedule && !station?.routes.some((r) => routeSchedule(r))) useSchedule(net.schedule, net.childToParent);
		scheduleReady = true;
	}
	const dayOf = (t: number) => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York' });
	/**
	 * With no live departures to be had, the timetable kept on the phone: railroads and boats train by train,
	 * the lines that come every few minutes as how often.
	 */
	const fallback = $derived.by(() => (depError && station ? byTimetable(station.routes) : null));
	/** New York's buses send positions but no arrivals here, and a line can have no live data for a while: how often they come is the timetable's, beside the other lines' live times. */
	const buses = $derived.by(() => (city.mbta || fallback || !station ? null : byTimetable(station.routes.filter((r) => routeById(net, r)?.mode === 'bus' || live.silent.includes(r)))));
	function byTimetable(routes: string[]) {
		if (!routes.length) return { timed: [], every: [] };
		keepSchedule();
		const timed: Dep[] = [];
		const every: { key: string; routeId: string; headsign: string; text: string }[] = [];
		for (const r of routes) {
			if (only && r !== only) continue;
			for (const row of timetableAt(r, id, now - 60_000, now + 3 * 3600_000)) {
				const headsign = net.stations[row.to]?.name ?? row.to;
				if (row.every === null) {
					for (const at of row.deps) timed.push({ trip: `${r}|${row.dir}|${at}`, routeId: r, direction: row.dir, headsign, at, status: null, scheduled: true });
				} else if (row.every) {
					const lastSoon = row.last && row.last - now < 90 * 60_000 ? `, last at ${clockWords(row.last)}` : '';
					every.push({ key: `${r}|${row.dir}|${row.to}`, routeId: r, headsign, text: `every ${row.every} min${lastSoon}` });
				} else if (row.resumes) {
					const soon = row.resumes - now < 24 * 3600_000;
					const tomorrow = soon && dayOf(row.resumes) !== dayOf(now) ? ' tomorrow' : '';
					every.push({ key: `${r}|${row.dir}|${row.to}`, routeId: r, headsign, text: soon ? `first at ${clockWords(row.resumes)}${tomorrow}` : 'not running today' });
				}
			}
		}
		// Each line, way and destination once, however many rows the timetable gives it.
		return { timed: timed.sort((a, b) => a.at - b.at), every: [...new Map(every.map((e) => [e.key, e])).values()] };
	}
	const everyRow = $derived([...(fallback?.every ?? []), ...(buses?.every ?? [])]);
	const groups = $derived.by(() => {
		const m = new Map<string, Dep[]>();
		for (const d of fallback ? fallback.timed : [...deps, ...(buses?.timed ?? [])]) {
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
	/** Effects about one station (a closed stop, a staircase out): on another station's page they're noise. */
	const ELSEWHERE = new Set(['STATION_CLOSURE', 'STOP_CLOSURE', 'STATION_ISSUE']);
	/**
	 * The station's own alerts first, then those for the lines that call here (a Red Line delay belongs at Park
	 * Street too). A closure or a staircase out at another station on the line is that station's business, not this one's.
	 */
	const alerts = $derived.by(() => {
		// The MBTA sometimes repeats an alert word for word under two ids: once is enough.
		const heads = new Set<string>();
		const own = live.alerts.filter((a) => {
			if (!a.stops.includes(id) || a.effect === 'ELEVATOR_CLOSURE' || spareElevatorOut(a) || heads.has(a.header)) return false;
			heads.add(a.header);
			return true;
		});
		const ids = new Set(own.map((a) => a.id));
		const lines = (only ? [only] : (station?.routes ?? []))
			.flatMap((r) => serviceAlerts(live.alerts, r))
			.filter((a) => !(ELSEWHERE.has(a.effect) && a.stops.length && !a.stops.includes(id)));
		for (const a of lines) {
			if (ids.has(a.id) || heads.has(a.header)) continue;
			ids.add(a.id);
			heads.add(a.header);
			own.push(a);
		}
		return own;
	});
	/** Alerts and elevators are only as good as the last word from the Dispatcher. */
	const alertsFresh = $derived(live.alertsFresh);
	const alertsAsOf = $derived(live.alertsAt ? clockWords(live.alertsAt) : '');
	/** Nothing has come at all since the app opened, and the Dispatcher has been asked: they can't be checked. */
	const alertsUnknown = $derived(!live.alertsAt && live.checked);
	const lifts = $derived(elevatorOutages(live.alerts, id));
	const stamp = $derived(passport.stamps[id]);
	// Bus terminals take no stamp.
	const stampable = $derived(stampStations(net).has(id));
	let now = $state(Date.now());
	const tick = setInterval(() => (now = Date.now()), 15_000);
	onDestroy(() => clearInterval(tick));
	const mins = (t: number) => Math.max(0, Math.round((t - now) / 60_000));
	const clock = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }).replace(' AM', ' am').replace(' PM', ' pm');
	/**
	 * Soon ones in minutes, later ones by the clock. Always the time: what the MBTA says about a train ("Stopped
	 * 6 stops away", "Delayed") goes underneath, never in its place.
	 */
	const when = (d: Dep) => (mins(d.at) === 0 ? 'now' : mins(d.at) <= 45 ? `${mins(d.at)} min` : clock(d.at));
	/** The first word from the MBTA about a row's trains, said of the train it's about. */
	function statusOf(list: Dep[]): string {
		const d = list.find((x) => x.status);
		if (!d) return '';
		return d === list[0] ? d.status! : `${when(d)}: ${d.status}`;
	}
	const anySched = $derived(groups.some((g) => g.list.some((d) => d.scheduled)));
</script>

{#if !station}
	<section class="pad"><BackLink /><h1>Unknown station</h1><p><a href="#/timetable">Back to the timetable</a></p></section>
{:else}
	<section class="pad">
		<BackLink />
		<p class="lines">{#each [...new Set(station.routes)] as r (r)}<Chip id={r} />{/each}</p>
		<h1>{station.name}</h1>
		{#if station.area}<p class="where muted">{station.area}{station.borough && station.borough !== station.area ? `, ${station.borough}` : ''}</p>{/if}
		{#if stamp}
			<p class="stamped">Stamped, {stamp.visits} visit{stamp.visits === 1 ? '' : 's'}</p>
		{:else if stampable}
			<p class="small muted">Not in your passport yet. <a href="#/passport">Check in here</a> when you visit.</p>
		{/if}

		{#if branchHere === 'open'}
			<p class="small"><a href="#/?room=maproom" onclick={() => (jump.branch = id)}>Your branch office here</a></p>
		{:else if branchHere === 'can'}
			<p class="small"><a href="#/?room=maproom" onclick={() => (jump.branch = id)}>Open a branch office here</a></p>
		{/if}

		{#if lineChoices.length > 1}
			<p class="pick">
				<select aria-label="Show one line" value={only ?? ''} onchange={(e) => (only = (e.currentTarget as HTMLSelectElement).value || null)}>
					<option value="">All lines</option>
					{#each lineChoices as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
				</select>
			</p>
		{/if}

		<h2>Departures</h2>
		{#if fallback}
			<p class="nodata" role="status" title={depError}>
				<b>Timetable only.</b>
				{typeof navigator !== 'undefined' && !navigator.onLine ? 'You’re offline, so' : 'Live departures can’t be had right now, so'} these are the timetable’s times, kept on this phone.
			</p>
		{/if}
		{#if depsFor !== id && !fallback}
			<p class="muted">Looking up departures…</p>
		{:else if groups.length === 0 && !everyRow.length}
			<p class="muted">{only ? `No ${routeById(net, only)?.name ?? 'trains'} leave from here in the next three hours` : 'Nothing leaves from here in the next three hours'}{fallback ? ' by the timetable on this phone.' : '.'}</p>
		{:else}
			<table class="deps">
				<tbody>
					{#each fallback?.every ?? [] as g (g.key)}
						<tr>
							<td><Chip id={g.routeId} /></td>
							<td>{g.headsign}</td>
							<td class="times sched">{g.text}</td>
						</tr>
					{/each}
					{#each groups as g (g.key)}
						{@const note = statusOf(g.list)}
						<tr>
							<td><Chip id={g.routeId} /></td>
							<td>{g.headsign}</td>
							<td class="num times">
								{#each g.list as d, i (i)}{i ? ', ' : ''}<span class:sched={d.scheduled} title={d.scheduled ? 'From the timetable' : 'Live prediction'}>{when(d)}</span>{/each}
								{#if note}<span class="status">{note}</span>{/if}
							</td>
						</tr>
					{/each}
					{#each buses?.every ?? [] as g (g.key)}
						<tr>
							<td><Chip id={g.routeId} /></td>
							<td>{g.headsign}</td>
							<td class="times sched">{g.text}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if fallback}<p class="small muted">Every time here is the timetable’s; trains may be running late or not at all.</p>
			{:else if anySched}<p class="small muted">Times in italics are from the timetable; the rest are live.</p>{/if}
		{/if}

		<h2>Accessibility</h2>
		{#if !alertsFresh && alertsUnknown}
			<p class="muted">Elevator outages can’t be checked without live data.</p>
		{:else if lifts.length}
			<ul>{#each lifts as a (a.id)}<li>{a.header}</li>{/each}</ul>
			{#if !alertsFresh && alertsAsOf}<p class="small muted">As reported at {alertsAsOf}; there’s been no word since.</p>{/if}
		{:else if !alertsFresh && alertsAsOf}
			<p class="muted">No elevator outages were reported here as of {alertsAsOf}; there’s been no word since.</p>
		{:else if alertsFresh}
			<p class="muted">No elevator outages reported here.</p>
		{:else}
			<p class="muted">Checking the elevators…</p>
		{/if}

		{#if alerts.length || (!alertsFresh && alertsUnknown)}
			<h2>Alerts</h2>
			{#if !alertsFresh && alertsUnknown}
				<p class="muted">Alerts can’t be checked without live data.</p>
			{:else}
				<ul class="alerts">
					{#each alerts as a (a.id)}
						<li>
							{#if !a.stops.includes(id)}<span class="chips">{#each [...new Set(a.routes.filter((r) => station.routes.includes(r)))].slice(0, 3) as r (r)}<Chip id={r} />{/each}</span>{/if}
							<span>{a.header}</span>
						</li>
					{/each}
				</ul>
				{#if !alertsFresh && alertsAsOf}<p class="small muted">As they stood at {alertsAsOf}; there’s been no word since.</p>{/if}
			{/if}
		{/if}

		<h2>How often they run today</h2>
		{#if lineDays === null}
			<p class="muted">Loading the schedule…</p>
		{:else if hoursFailed}
			<p class="muted">The day’s timetable needs a connection.</p>
		{:else if !lineDays.length}
			<p class="muted">No scheduled departures today.</p>
		{:else}
			{#key id}<LineHours lines={lineDays} hour={hourNow} />{/key}
		{/if}
	</section>
{/if}

<style>
	.pad {
		padding: 16px;
	}
	.lines {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-bottom: 6px;
	}
	.pick {
		margin: 14px 0 0;
	}
	.pick select {
		width: 100%;
		max-width: 22rem;
		min-height: 40px;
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
		table-layout: fixed;
	}
	.deps td:nth-child(2) {
		overflow-wrap: anywhere;
	}
	.deps td:nth-child(3) {
		width: 45%;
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
	/* Zoomed in, the times go under the destination instead of squeezing it to a letter a line. */
	@media (max-width: 340px) {
		.deps tr {
			display: grid;
			grid-template-columns: 2.6em minmax(0, 1fr);
			border-bottom: 1px solid var(--rule);
		}
		.deps td {
			border-bottom: 0;
		}
		.deps td:nth-child(3) {
			width: auto;
			grid-column: 2;
			padding-top: 0;
			text-align: left;
		}
	}
	/* What the MBTA says about the next train, under its time: secondary, never in its place. */
	.status {
		display: block;
		font-family: var(--body);
		font-weight: 400;
		font-size: 0.85rem;
		line-height: 1.25;
		color: var(--ink-2);
	}
	.nodata {
		margin: 0 0 10px;
		padding: 10px 12px;
		border: 2px solid var(--ink);
		border-radius: 3px;
		background: var(--paper-2);
	}
	.alerts {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.alerts li {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 10px;
		align-items: baseline;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
	}
	.alerts li > span:last-child {
		flex: 1 1 10em;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.alerts .chips {
		display: inline-flex;
		gap: 3px;
		flex: none;
	}
</style>
