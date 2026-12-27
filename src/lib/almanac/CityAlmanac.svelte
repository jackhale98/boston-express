<script lang="ts">
	// The Almanac for a city whose transit agency publishes its own monthly records (New York's MTA):
	// timekeeping and waits line by line, riders at every station, elevators out of service, and end-to-end trip
	// times. Files come from scripts/etl/nyc_history.py, refreshed every night. The Plan part (CityPlan.svelte) works
	// from the timetable on the phone and the live departures instead.
	import HBars, { type BarRow } from '#lib/components/HBars.svelte';
	import HourBars from '#lib/components/HourBars.svelte';
	import RangeChart, { type RangeRow } from '#lib/components/RangeChart.svelte';
	import TimeSeries, { type SeriesPoint } from '#lib/components/TimeSeries.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { readable } from '#lib/lettering.ts';
	import { nearestStation, network, routeById } from '#lib/network.svelte.ts';
	import { monthName, monthShort } from '#lib/history.ts';
	import { revealSection } from '#lib/tabs.ts';
	import CityPlan from './CityPlan.svelte';

	interface Month {
		month: string;
		onTime?: number;
		trips?: number;
		platform?: number;
		train?: number;
		late5?: number;
		/** Worked out from the delay counts, where the on-time file is thin (2020 to 2022). */
		derived?: boolean;
	}
	type LinesFile = Record<string, { routes: string[]; months: Month[] }>;
	interface Period {
		p25: number | null;
		p50: number | null;
		p75: number | null;
		scheduled: number | null;
		trains: number;
	}
	interface Direction {
		from: string;
		to: string;
		fromId: string;
		toId: string;
		stops: number;
		miles: number | null;
		periods: Record<string, Period>;
	}
	interface RuntimesFile {
		month: string | null;
		lines: Record<string, { routes: string[]; directions: Record<string, Direction> }>;
	}
	interface Complex {
		id: string;
		name: string;
		borough: string;
		lat: number | null;
		lon: number | null;
		riders: number;
		hours: number[];
	}
	interface RidersFile {
		from: string | null;
		to: string | null;
		days: number;
		weekdays: number;
		system: [string, number][];
		stations: Complex[];
	}

	interface WaitsFile {
		month: string | null;
		/** [month, minutes on the platform beyond the timetable, share of gaps no more than a quarter over the timetable's] */
		lines: Record<string, { routes: string[]; months: [string, number | null, number | null][] }>;
	}
	interface ElevatorsFile {
		months: string[];
		/** Hours in each month. */
		hours: number[];
		/** Hours out, hours shut for rebuilding (which the agency leaves out of the first) and outages, month by month. */
		elevators: { id: string; station: string; what: string; out: (number | null)[]; works: number[]; outages: number[] }[];
	}

	let { cityId, cityName, agency }: { cityId: string; cityName: string; agency: string } = $props();

	const load = <T,>(file: string): Promise<T | null> =>
		fetch(new URL(`data/cities/${cityId}/history/${file}`, document.baseURI))
			.then((r) => (r.ok ? (r.json() as Promise<T>) : null))
			.catch(() => null);

	let lines = $state<LinesFile | null | undefined>(undefined);
	let runtimes = $state<RuntimesFile | null>(null);
	let riders = $state<RidersFile | null>(null);
	let waits = $state<WaitsFile | null>(null);
	let elevators = $state<ElevatorsFile | null>(null);
	$effect(() => {
		const id = cityId;
		lines = undefined;
		Promise.all([load<LinesFile>('lines.json'), load<RuntimesFile>('runtimes.json'), load<RidersFile>('riders.json')]).then(([l, t, r]) => {
			if (id !== cityId) return;
			lines = l;
			runtimes = t;
			riders = r;
		});
		load<WaitsFile>('waits.json').then((w) => id === cityId && (waits = w));
		load<ElevatorsFile>('elevators.json').then((e) => id === cityId && (elevators = e));
	});

	// ------------------------------------------------------------- words and numbers
	const pct = (v: number) => `${Math.round(v * 100)}%`;
	const mins = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)} min`;
	const thousands = (v: number) => Math.round(v).toLocaleString('en-US');
	const millions = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)} million` : thousands(v));
	const dayWords = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
	const dayYear = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

	const net = $derived(network.net?.city === cityId ? network.net : null);
	/** Lines the records name that the game's network carries (the Staten Island Railway isn't on it). */
	const onNetwork = (id: string) => !net || !!routeById(net, id);
	const colourOf = (id: string) => (net ? routeById(net, id)?.color : undefined);
	const shortOf = (id: string) => (net ? routeById(net, id)?.short : undefined) ?? id.replace(/^[a-z]+:/, '');
	const lineWords = (routes: string[], label: string) => {
		// The three shuttles all carry an S: call them by name.
		const one = routes.length === 1 && net ? routeById(net, routes[0]) : undefined;
		if (one && one.short === 'S') return `The ${one.name}`;
		const s = routes.map(shortOf);
		return s.length ? (s.length === 1 ? `The ${s[0]}` : `The ${s.slice(0, -1).join(', ')} and ${s.at(-1)}`) : label;
	};
	const stationName = (id: string, fallback: string) => net?.stations[id]?.name ?? fallback;

	// ------------------------------------------------------------- sections
	type Part = 'lines' | 'stations' | 'trips' | 'plan';
	const SECTIONS: [Part, string][] = [
		['lines', 'The lines'],
		['stations', 'Stations'],
		['trips', 'Trip times'],
		['plan', 'Plan']
	];
	let part = $state<Part>(
		(() => {
			try {
				const s = sessionStorage.getItem(`bx.almanac.${cityId}`);
				return s === 'stations' || s === 'trips' || s === 'plan' ? s : 'lines';
			} catch {
				return 'lines';
			}
		})()
	);
	let sectionsAnchor = $state<HTMLElement>();
	let sectionBody = $state<HTMLElement>();
	function pick(id: Part) {
		part = id;
		try {
			sessionStorage.setItem(`bx.almanac.${cityId}`, id);
		} catch {
			/* storage blocked */
		}
		revealSection(sectionsAnchor, sectionBody);
	}

	// ------------------------------------------------------------- the lines
	const lineKeys = $derived(
		lines ? Object.keys(lines).filter((k) => lines![k].routes.some(onNetwork) && lines![k].months.some((m) => m.onTime !== undefined)) : []
	);
	/** Every month from the first on record to the last, so a month missing from the records shows as a gap. */
	const months = $derived.by(() => {
		const have = [...new Set(lineKeys.flatMap((k) => lines![k].months.map((m) => m.month)))].sort();
		if (!have.length) return [];
		const out: string[] = [];
		for (let [y, m] = have[0].split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= have.at(-1)!; m === 12 ? (y++, (m = 1)) : m++)
			out.push(`${y}-${String(m).padStart(2, '0')}`);
		return out;
	});
	/** The whole system's weekday on-time share in a month, weighted by scheduled trips. */
	function systemShare(month: string): number | null {
		let on = 0,
			all = 0;
		for (const k of lineKeys) {
			const m = lines![k].months.find((x) => x.month === month);
			if (m?.onTime === undefined || !m.trips) continue;
			on += m.onTime * m.trips;
			all += m.trips;
		}
		return all ? on / all : null;
	}
	const latest = $derived(months.at(-1));
	const yearBefore = $derived(latest ? `${Number(latest.slice(0, 4)) - 1}${latest.slice(4)}` : undefined);
	const nowShare = $derived(latest ? systemShare(latest) : null);
	const thenShare = $derived(yearBefore && months.includes(yearBefore) ? systemShare(yearBefore) : null);

	const point = (month: string, value: number | null): SeriesPoint => ({
		key: month,
		label: monthShort(month),
		long: monthName(month),
		value,
		group: month.slice(0, 4),
		groupLabel: month.slice(0, 4)
	});
	// Which stretch of the record the month-by-month charts show: all of it, one year, or the past twelve months.
	let span = $state('all');
	const spanYears = $derived([...new Set(months.map((m) => m.slice(0, 4)))]);
	const inSpan = (month: string) => span === 'all' || (span === '12m' ? months.indexOf(month) >= months.length - 12 : month.startsWith(span));
	const systemByMonth = $derived(months.filter(inSpan).map((m) => point(m, systemShare(m))));

	const lineRows = $derived.by((): BarRow[] => {
		if (!latest) return [];
		const rows: BarRow[] = [];
		for (const k of lineKeys) {
			const m = lines![k].months.find((x) => x.month === latest);
			if (m?.onTime === undefined) continue;
			const wait = m.platform !== undefined ? m.platform + (m.train ?? 0) : undefined;
			rows.push({
				key: k,
				label: lineWords(lines![k].routes, k),
				href: `#/line/${lines![k].routes[0]}`,
				marks: [...new Set(lines![k].routes.map(colourOf).filter((c): c is string => !!c))],
				value: m.onTime,
				text: pct(m.onTime),
				sub: wait !== undefined ? `${mins(wait)} longer than planned, on average` : undefined,
				cells: [wait !== undefined ? mins(wait) : '']
			});
		}
		return rows.sort((a, b) => b.value - a.value);
	});

	/** The lines whose riders wait longest beyond the timetable, longest first, against the same month a year before. */
	const waitRows = $derived.by((): BarRow[] => {
		const last = waits?.month;
		if (!waits || !last) return [];
		const before = `${Number(last.slice(0, 4)) - 1}${last.slice(4)}`;
		return Object.entries(waits.lines)
			.filter(([, l]) => l.routes.some(onNetwork))
			.flatMap(([k, l]): BarRow[] => {
				const [, wait, share] = l.months.find(([m]) => m === last) ?? [];
				if (wait === undefined || wait === null) return [];
				const then = l.months.find(([m]) => m === before)?.[1] ?? null;
				return [
					{
						key: k,
						label: lineWords(l.routes, k),
						href: `#/line/${l.routes[0]}`,
						marks: [...new Set(l.routes.map(colourOf).filter((c): c is string => !!c))],
						value: wait,
						text: mins(wait),
						sub: [share != null ? `${pct(share)} of gaps close to plan` : '', then !== null ? `${mins(then)} a year before` : ''].filter(Boolean).join('; ') || undefined,
						cells: [share != null ? pct(share) : '', then !== null ? mins(then) : '']
					}
				];
			})
			.sort((a, b) => b.value - a.value)
			.slice(0, 10);
	});

	let pickedLine = $state<string>('');
	const shownLine = $derived(lineKeys.includes(pickedLine) ? pickedLine : (lineRows[0]?.key ?? ''));
	const filled = $derived(!!lines && Object.values(lines).some((l) => l.months.some((m) => m.derived)));
	const lineHistory = $derived.by(() => {
		const got = new Map((shownLine && lines ? lines[shownLine].months : []).map((m) => [m.month, m]));
		return months.map((month) => got.get(month) ?? { month });
	});
	const lineShare = $derived(lineHistory.filter((m) => inSpan(m.month)).map((m) => point(m.month, m.onTime ?? null)));
	const lineWait = $derived.by(() => {
		const first = lineHistory.findIndex((m) => m.platform !== undefined);
		return first < 0
			? []
			: lineHistory
					.slice(first)
					.filter((m) => inSpan(m.month))
					.map((m) => point(m.month, m.platform !== undefined ? m.platform + (m.train ?? 0) : null));
	});

	// ------------------------------------------------------------- stations
	const weekdayOf = (d: string) => new Date(`${d}T12:00:00`).getDay();
	const ridesWeekday = $derived.by(() => {
		const w = riders?.system.filter(([d]) => weekdayOf(d) % 6 !== 0) ?? [];
		return w.length ? w.reduce((a, [, n]) => a + n, 0) / w.length : 0;
	});
	const ridesWeekend = $derived.by(() => {
		const w = riders?.system.filter(([d]) => weekdayOf(d) % 6 === 0) ?? [];
		return w.length ? w.reduce((a, [, n]) => a + n, 0) / w.length : 0;
	});
	/** Rides a day, averaged over each week (Monday to Sunday) of the window. */
	const byWeek = $derived.by((): SeriesPoint[] => {
		const weeks = new Map<string, number[]>();
		for (const [d, n] of riders?.system ?? []) {
			const day = new Date(`${d}T12:00:00`);
			day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
			const k = day.toISOString().slice(0, 10);
			weeks.set(k, [...(weeks.get(k) ?? []), n]);
		}
		return [...weeks]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([k, ns]) => ({
				key: k,
				label: new Date(`${k}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
				long: `Week of ${dayYear(k)}`,
				value: ns.reduce((a, b) => a + b, 0) / ns.length,
				partial: ns.length < 7,
				note: ns.length < 7 ? `${ns.length} of 7 days` : undefined
			}));
	});

	/** "Grand Central-42 St (4,5,6,7,S)" -> the name, and the lines in brackets as the network's route ids. */
	function complexParts(c: Complex): { name: string; routes: string[] } {
		const m = c.name.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
		const name = (m ? m[1] : c.name).replace(/\s*\/\s*/g, ' / ');
		const routes = (m?.[2].split(',') ?? []).map((s) => `${cityId}:${s.trim()}`).filter((id) => !!(net && routeById(net, id)));
		return { name, routes };
	}
	const days = $derived(Math.max(1, riders?.days ?? 1));
	const busiest = $derived(
		(riders?.stations ?? []).slice(0, 15).map((c): BarRow => {
			const { name, routes } = complexParts(c);
			const near = net && c.lat !== null && c.lon !== null ? nearestStation(net, c.lat, c.lon, routes[0]) : null;
			return {
				key: c.id,
				label: name,
				href: near ? `#/station/${near}` : undefined,
				marks: [...new Set(routes.map(colourOf).filter((x): x is string => !!x))],
				value: c.riders / days,
				text: thousands(c.riders / days),
				sub: c.borough,
				cells: [c.borough]
			};
		})
	);
	const boroughs = $derived(
		[...new Set((riders?.stations ?? []).map((s) => s.borough))].filter(Boolean).sort().map((b) => ({
			b,
			list: riders!.stations.filter((s) => s.borough === b).sort((x, y) => complexParts(x).name.localeCompare(complexParts(y).name))
		}))
	);
	let pickedComplex = $state('');
	const complex = $derived(riders?.stations.find((s) => s.id === pickedComplex) ?? riders?.stations[0]);
	const peak = $derived.by(() => {
		if (!complex) return null;
		let h = 0;
		complex.hours.forEach((n, i) => (n > complex.hours[h] ? (h = i) : 0));
		return complex.hours[h] ? h : null;
	});
	const hourWords = (h: number) => (h === 0 ? 'midnight' : h < 12 ? `${h} am` : h === 12 ? 'noon' : `${h - 12} pm`);

	// ------------------------------------------------------------- elevators
	/** The elevators out of service this minute, by number, with their stations. */
	const outNow = $derived(new Map(live.alerts.filter((a) => a.facility && (a.effect === 'ELEVATOR_CLOSURE' || a.effect === 'ACCESS_ISSUE') && a.lifecycle !== 'UPCOMING').map((a) => [a.id.split(':').at(-1)!, a])));
	const outStations = $derived([...new Set([...outNow.values()].flatMap((a) => a.stops.slice(0, 1)))].filter((id) => net?.stations[id]).sort((a, b) => stationName(a, '').localeCompare(stationName(b, ''), 'en', { numeric: true })));
	let liftSpan = $state('all');
	const daysOut = (h: number) => `${h < 240 ? +(h / 24).toFixed(1) : Math.round(h / 24)} days`;
	const liftRows = $derived.by((): BarRow[] => {
		if (!elevators) return [];
		const from = liftSpan === 'all' ? 0 : elevators.months.length - 1;
		const sum = (xs: (number | null)[]) => xs.slice(from).reduce((a: number, x) => a + (x ?? 0), 0);
		return elevators.elevators
			.map((e): BarRow => {
				const out = sum(e.out),
					works = sum(e.works),
					n = sum(e.outages);
				const now = live.alertsFresh && outNow.has(e.id);
				return {
					key: e.id,
					label: stationName(e.station, e.id),
					href: net?.stations[e.station] ? `#/station/${e.station}` : undefined,
					value: out,
					text: daysOut(out),
					sub: [now ? 'Out now' : '', e.what, n ? `${n} outage${n === 1 ? '' : 's'}` : '', works >= 24 ? `also ${daysOut(works)} being rebuilt` : ''].filter(Boolean).join('; '),
					cells: [e.what, n ? String(n) : '', works >= 24 ? daysOut(works) : '']
				};
			})
			.filter((r) => r.value > 0)
			.sort((a, b) => b.value - a.value)
			.slice(0, 12);
	});

	// ------------------------------------------------------------- trip times
	const PERIODS: [string, string][] = [
		['AM peak', 'Morning rush'],
		['midday', 'Midday'],
		['PM peak', 'Evening rush'],
		['evening', 'Evening'],
		['overnight', 'Overnight']
	];
	const WHEN: Record<string, string> = {
		'Morning rush': 'in the morning rush',
		Midday: 'at midday',
		'Evening rush': 'in the evening rush',
		Evening: 'in the evening',
		Overnight: 'overnight'
	};
	const tripKeys = $derived(runtimes ? Object.keys(runtimes.lines).filter((k) => runtimes!.lines[k].routes.some(onNetwork)) : []);
	let pickedTrip = $state('');
	const tripLine = $derived(tripKeys.includes(pickedTrip) ? pickedTrip : (tripKeys.find((k) => k === shownLine) ?? tripKeys[0] ?? ''));
	const directions = $derived(
		tripLine && runtimes
			? Object.values(runtimes.lines[tripLine].directions).map((d) => ({
					d,
					from: stationName(d.fromId, d.from),
					to: stationName(d.toId, d.to),
					rows: PERIODS.map(([k, label]): RangeRow | null => {
						const p = d.periods[k];
						return p?.p50 != null ? { label, lo: p.p25 ?? undefined, mid: p.p50, hi: p.p75 ?? p.p50 } : null;
					})
				}))
			: []
	);
	const lineOrder = (a: string, b: string) => {
		const ra = lines?.[a]?.routes[0] ?? runtimes?.lines[a]?.routes[0] ?? a,
			rb = lines?.[b]?.routes[0] ?? runtimes?.lines[b]?.routes[0] ?? b;
		const sa = (net && routeById(net, ra)?.sort) ?? 0,
			sb = (net && routeById(net, rb)?.sort) ?? 0;
		return sa - sb || a.localeCompare(b);
	};
</script>

{#snippet spanChips()}
	<!-- A list, not a row of buttons: with a button for every year the row would wrap. -->
	<select class="period" aria-label="Period" bind:value={span}>
		<option value="all">All years</option>
		{#each spanYears as y (y)}<option value={y}>{y}</option>{/each}
		<option value="12m">Past 12 months</option>
	</select>
{/snippet}

{#snippet lineChips(keys: string[], value: string, set: (k: string) => void, routesOf: (k: string) => string[], label: string)}
	<div class="chips" role="radiogroup" aria-label={label}>
		{#each [...keys].sort(lineOrder) as k (k)}
			{@const rs = routesOf(k)}
			<button role="radio" aria-checked={value === k} onclick={() => set(k)} aria-label={lineWords(rs, k)}>
				{#each rs as r (r)}
					{@const route = net ? routeById(net, r) : undefined}
					{@const badge = route ? readable(route.color, route.textColor) : { bg: 'var(--ink)', ink: 'var(--paper)' }}
					<span class="bullet" style:background={badge.bg} style:color={badge.ink}>{shortOf(r)}</span>
				{/each}
			</button>
		{/each}
	</div>
{/snippet}

<section class="pad">
	<h1>The Almanac</h1>
	{#if lines === undefined}
		<p class="muted">Opening the records…</p>
	{:else if !lines && !riders}
		<p>
			{cityName}’s records are compiled every night from the {agency}’s own published figures. The first edition hasn’t been
			printed yet; it appears after the next nightly run.
		</p>
	{:else}
		<p>
			From the {agency}’s own published records{months.length ? `: timekeeping month by month since ${monthName(months[0])}` : ''}{riders?.from && riders.to
				? `${months.length ? ', and' : ':'} riders from ${dayWords(riders.from)} to ${dayYear(riders.to)}`
				: ''}. Updated every night.
		</p>
	{/if}

	{#if lines !== undefined && (lines || riders)}
		<div bind:this={sectionsAnchor} aria-hidden="true"></div>
		<div class="sections" role="tablist" aria-label="Almanac sections">
			{#each SECTIONS as [id, label] (id)}
				<button role="tab" aria-selected={part === id} onclick={() => pick(id)}>{label}</button>
			{/each}
		</div>

		<div bind:this={sectionBody}>
			{#if part === 'lines'}
				<h2>Trains that reach the end of the line on time</h2>
				{#if !latest}
					<p class="muted">No timekeeping records in this edition.</p>
				{:else}
					{#if nowShare !== null}
						<p class="lead">
							In {monthName(latest)}, {pct(nowShare)} of weekday trains reached their last stop on time{thenShare !== null
								? `, against ${pct(thenShare)} a year before`
								: ''}.
						</p>
					{/if}
					{@render spanChips()}
					<TimeSeries points={systemByMonth} label="Share of weekday subway trains reaching the last stop on time, month by month" format={pct} valueName="on time" />
					<p class="small muted">
						Every line together, weekdays. The {agency} counts a train on time when it reaches the end of its run no more than five minutes
						late. {#if filled}For 2020 to 2022 the {agency}’s on-time file holds only one day a month, so those months are worked out from its
							counts of trains delayed at the end of their runs against the trains scheduled, which match the published figures in the years
							both exist.{:else}The gap is 2020 to 2022: for those years the {agency}’s published file has no figures or only one a month, about a
							single day’s worth of trains, so those months are left out.{/if}
					</p>

					<h2>The lines, side by side</h2>
					<p class="small muted">{monthName(latest)}, weekdays. Underneath each, how much longer riders spent waiting and riding than the timetable promised.</p>
					<HBars rows={lineRows} max={1} label="Share of weekday trains on time by line, {monthName(latest)}" columns={['Line', 'On time', 'Longer than planned']} />

					{#if waitRows.length && waits?.month}
						<h2>The longest waits</h2>
						<p class="small muted">Extra minutes on the platform, beyond the timetable. {monthName(waits.month)}.</p>
						<HBars rows={waitRows} label="Lines by extra minutes waiting on the platform, {monthName(waits.month)}" columns={['Line', 'Extra wait', 'Gaps close to plan', 'A year before']} />
					{/if}

					<h2>One line over the years</h2>
					{@render lineChips(lineKeys, shownLine, (k) => (pickedLine = k), (k) => lines![k].routes, 'Line')}
					{#if shownLine}
						<h3>{lineWords(lines![shownLine].routes, shownLine)}, on time</h3>
						<TimeSeries points={lineShare} label="{lineWords(lines![shownLine].routes, shownLine)}: share of weekday trains on time, month by month" format={pct} valueName="on time" />
						{#if lineWait.length >= 2}
							<h3>Minutes longer than planned</h3>
							<TimeSeries points={lineWait} label="{lineWords(lines![shownLine].routes, shownLine)}: extra minutes waiting and riding beyond the timetable, month by month" format={mins} valueName="longer than planned" zero />
							<p class="small muted">The extra wait on the platform and time on board beyond the timetable, averaged over every rider of the month, rush hours and off-peak alike.</p>
						{/if}
					{/if}
				{/if}
			{:else if part === 'stations'}
				{#if !riders?.stations.length}
					<p class="muted">No rider counts in this edition.</p>
				{:else}
					<h2>Riders</h2>
					<p class="lead">
						About {millions(ridesWeekday)} subway rides on an average weekday, and {millions(ridesWeekend)} on a weekend day, counted at the
						turnstiles from {dayWords(riders.from!)} to {dayYear(riders.to!)}.
					</p>
					{#if byWeek.length >= 2}
						<TimeSeries points={byWeek} kind="bar" label="Subway rides a day, averaged week by week" format={(v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : thousands(v))} valueName="rides a day" />
						<p class="small muted">Rides a day, averaged over each week. A paler bar is a week only partly in the window.</p>
					{/if}

					<h2>The busiest stations</h2>
					<p class="small muted">Rides a day, on average, at each station and its connected platforms.</p>
					<HBars rows={busiest} label="Busiest subway stations by rides a day" columns={['Station', 'Rides a day', 'Borough']} />

					<h2>A weekday, hour by hour</h2>
					<label class="pick">
						<span class="small muted">Station</span>
						<select value={complex?.id} onchange={(e) => (pickedComplex = e.currentTarget.value)}>
							{#each boroughs as g (g.b)}
								<optgroup label={g.b}>
									{#each g.list as s (s.id)}<option value={s.id}>{complexParts(s).name}</option>{/each}
								</optgroup>
							{/each}
						</select>
					</label>
					{#if complex}
						{#if peak !== null}
							<p>Busiest around {hourWords(peak)}, with about {thousands(complex.hours[peak])} people coming through the turnstiles in that hour.</p>
						{/if}
						<HourBars counts={complex.hours} unit="rides" label="{complexParts(complex).name}: average weekday rides by hour" />
						<p class="small muted">Average weekday entries in each hour, from {dayWords(riders.from!)} to {dayYear(riders.to!)}.</p>
					{/if}
				{/if}

				{#if liftRows.length && elevators}
					<h2>Elevators out the longest</h2>
					{#if live.alertsFresh && outStations.length}
						<details class="outnow">
							<summary><b class="num">{outNow.size}</b> out right now</summary>
							<ul>
								{#each outStations as id (id)}<li><a href="#/station/{id}">{stationName(id, id)}</a></li>{/each}
							</ul>
						</details>
					{/if}
					<select class="period" aria-label="Period" bind:value={liftSpan}>
						<option value="all">Past 12 months</option>
						<option value="last">{monthName(elevators.months.at(-1)!)}</option>
					</select>
					<p class="small muted">Days out of service, to {monthName(elevators.months.at(-1)!)}. Rebuilding is counted apart.</p>
					<HBars rows={liftRows} max={elevators.hours.slice(liftSpan === 'all' ? 0 : -1).reduce((a, b) => a + b, 0)} label="Elevators by days out of service" columns={['Station', 'Out', 'Elevator', 'Outages', 'Being rebuilt']} />
				{/if}
			{:else if part === 'plan'}
				{#if net}
					<CityPlan {net} {cityId} />
				{:else}
					<p class="muted">Loading the timetable…</p>
				{/if}
			{:else}
				<h2>How long a trip end to end takes</h2>
				{#if !runtimes?.month || !tripKeys.length}
					<p class="muted">No trip times in this edition.</p>
				{:else}
					<p class="small muted">
						Weekdays in {monthName(runtimes.month)}, every train on the line’s main run. The dot is the typical trip; the line runs from a
						quick one (a quarter of trips were faster) to a slow one (a quarter were slower).
					</p>
					{@render lineChips(tripKeys, tripLine, (k) => (pickedTrip = k), (k) => runtimes!.lines[k].routes, 'Line')}
					{#each directions as t (t.d.fromId + t.d.toId)}
						<h3>{t.from} to {t.to}</h3>
						<p class="small muted">{t.d.stops} stops{t.d.miles ? `, ${t.d.miles} miles` : ''}</p>
						{@const shown = t.rows.filter((r): r is RangeRow => r !== null)}
						{#if shown.length >= 2}
							{@const quick = shown.reduce((a, b) => (b.mid < a.mid ? b : a))}
							{@const slow = shown.reduce((a, b) => (b.mid > a.mid ? b : a))}
							<p>
								{slow.mid - quick.mid < 1.5
									? `About ${Math.round(quick.mid)} minutes whatever the time of day.`
									: `Quickest ${WHEN[quick.label]}, about ${Math.round(quick.mid)} minutes; slowest ${WHEN[slow.label]}, about ${Math.round(slow.mid)}.`}
							</p>
						{/if}
						<RangeChart rows={t.rows} every={1} label="Trip time from {t.from} to {t.to} by time of day, weekdays" />
					{/each}
				{/if}
			{/if}
		</div>
	{/if}
</section>

<style>
	.pad {
		padding: 16px;
	}
	.lead {
		font-size: 1.05rem;
	}
	h3 {
		margin-top: 18px;
	}
	.sections {
		position: sticky;
		top: 0;
		z-index: 10;
		display: grid;
		grid-template-columns: repeat(4, auto);
		margin: 12px -16px 8px;
		background: var(--paper);
		border-top: 2px solid var(--ink);
		border-bottom: 2px solid var(--ink);
	}
	.sections button {
		padding: 12px 2px 10px;
		border: 0;
		border-bottom: 4px solid transparent;
		background: transparent;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		line-height: 1.1;
		color: var(--ink-2);
		cursor: pointer;
	}
	.sections button[aria-selected='true'] {
		color: var(--ink);
		border-bottom-color: var(--brass);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 4px 0 8px;
	}
	.chips button {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		border: 2px solid var(--rule);
		background: var(--paper);
		border-radius: 999px;
		padding: 3px;
		cursor: pointer;
	}
	.chips button[aria-checked='true'] {
		border-color: var(--ink);
		box-shadow: 0 0 0 1px var(--ink);
	}
	.bullet {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 28px;
		height: 28px;
		padding: 0 4px;
		border-radius: 999px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.95rem;
		line-height: 1;
	}
	.pick {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-bottom: 8px;
	}
	.pick select {
		height: 44px;
		max-width: 100%;
	}
	.outnow summary {
		padding: 9px 0;
		cursor: pointer;
	}
	.outnow summary b {
		font-family: var(--display);
		font-size: 1.3rem;
	}
	.outnow ul {
		columns: 2;
		margin: 0 0 12px;
		padding: 0;
		list-style: none;
	}
	.outnow li a {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
	}
	.period {
		min-height: 44px;
		margin: 4px 0 10px;
		max-width: 100%;
	}
</style>
