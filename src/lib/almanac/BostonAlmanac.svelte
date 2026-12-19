<script lang="ts">
	import DotPlot from '#lib/components/DotPlot.svelte';
	import HBars, { type BarRow } from '#lib/components/HBars.svelte';
	import RangeChart, { type RangeRow } from '#lib/components/RangeChart.svelte';
	import Sparkline from '#lib/components/Sparkline.svelte';
	import StationPicker, { type PickerLine } from '#lib/components/StationPicker.svelte';
	import TimeSeries, { type SeriesPoint } from '#lib/components/TimeSeries.svelte';
	import WeekGrid from '#lib/components/WeekGrid.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { isCityRail, legMinutes, network, routeById, stripFor } from '#lib/network.svelte.ts';
	import { buildGraph, passageBetween, PASSAGES, plan, WALK } from '#lib/game/routing.ts';
	import { revealSection } from '#lib/tabs.ts';
	import { serviceDay } from '#lib/game/contracts.ts';
	import { haversineKm } from '#lib/geo.ts';
	import {
		byWeek,
		extremes,
		hourLabel,
		hourWords,
		pct,
		thousands,
		WEEKDAYS,
		type NetworkSummary,
		lineSummary,
		loadHistory,
		minutes,
		pathBetween,
		routesOf,
		stationsOf,
		TRUNKS,
		tripByHour,
		tripTime,
		trunkOf,
		type Elevators,
		type Lines,
		type Manifest,
		type MonthsFile,
		type Segments,
		type Waits,
		type BusesFile,
		compareMonths,
		monthName,
		recordTotals,
		monthShort
	} from '#lib/history.ts';

	const net = $derived(network.net!);
	const name = (id: string) => net.stations[id]?.name ?? id;
	const trunks = $derived(TRUNKS.filter((t) => routesOf(net, t).length));
	const trunkName = (t: string) => (t === 'Green' ? 'Green Line' : (routeById(net, routesOf(net, t)[0])?.name ?? t));
	const firstRoute = (t: string) => routesOf(net, t)[0];
	const trunkColor = (t: string) => routeById(net, firstRoute(t) ?? '')?.color ?? 'var(--ink-2)';

	// ---------- the whole network ----------
	let netw = $state<NetworkSummary | null>(null);
	const PENDING = 'This appears after tonight’s data run.';
	const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
	const dayYear = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	type LedgerRow = { k: string; v: string; note?: string; spark?: (number | null)[]; sparkLabel?: string };
	// The whole record, or a slice of it: every year on file, and the past twelve months.
	let period = $state<string>('all');
	const recordYears = $derived.by(() => [...new Set((months?.months ?? []).map((m) => m.month.slice(0, 4)))]);
	const periodMonths = $derived.by(() => {
		const ms = (months?.months ?? []).filter((m) => m.days > 0);
		if (period === 'all') return ms;
		if (period === '12m') return ms.slice(-12);
		return ms.filter((m) => m.month.startsWith(period));
	});
	const periodRecord = $derived(recordTotals(periodMonths));
	const periodWords = $derived(
		period === 'all'
			? periodRecord
				? `Since ${monthName(periodRecord.since)}`
				: ''
			: period === '12m'
				? 'The past 12 months'
				: `In ${period}`
	);
	const ledgerRecord = $derived.by((): LedgerRow[] => {
		const r = periodRecord;
		if (!r) return [];
		const ms = periodMonths;
		const spark = ms.length >= 3;
		const rows: LedgerRow[] = [
			{ k: 'Trips run', v: thousands(r.trips), note: `about ${thousands(Math.round(r.trips / r.days))} a day`, spark: spark ? ms.map((m) => m.trips / m.days) : undefined, sparkLabel: 'Trips a day, month by month' },
			{ k: 'Stops made at stations', v: thousands(r.stops) }
		];
		if (r.share !== null) rows.push({ k: 'Departures on schedule', v: pct(r.share), spark: spark ? ms.map((m) => m.share) : undefined, sparkLabel: 'Share on schedule, month by month' });
		if (r.best && r.worst && r.best !== r.worst) {
			rows.push({ k: 'Best month for timekeeping', v: pct(r.best.share as number), note: monthName(r.best.month) });
			rows.push({ k: 'Worst month', v: pct(r.worst.share as number), note: monthName(r.worst.month) });
		}
		if (r.busiestMonth && ms.length > 1) rows.push({ k: 'Busiest month', v: thousands(Math.round(r.busiestMonth.trips / r.busiestMonth.days)), note: `trips a day in ${monthName(r.busiestMonth.month)}` });
		if (r.busiestStation) rows.push({ k: 'Busiest station', v: name(r.busiestStation[0]), note: `about ${thousands(Math.round(r.busiestStation[1]))} departures a day` });
		return rows;
	});
	// Single days and hours: only the last 90 days are kept day by day.
	// A day still running (the data job can catch it part-published) is never the quietest day.
	const doneDays = $derived(netw ? netw.days.filter((d) => d[0] < serviceDay(Date.now())) : []);
	const recent = $derived.by(() => {
		if (!doneDays.length) return null;
		const ds = doneDays.map((d) => d[0]).sort();
		return { from: ds[0], to: ds.at(-1)! };
	});
	const ledger90 = $derived.by((): LedgerRow[] => {
		if (!netw) return [];
		const t = netw.totals;
		const days = [...doneDays].sort((a, b) => b[1] - a[1]);
		const busy = days[0],
			quiet = days.at(-1);
		const h = netw.hours.reduce((best, v, i, a) => (v > a[best] ? i : best), 0);
		const rows: LedgerRow[] = [];
		if (!periodRecord) {
			// No monthly record yet: the recent days are all there is.
			rows.push({ k: 'Trips run', v: thousands(t.trips), note: `about ${thousands(Math.round(t.trips / t.days))} a day` });
			rows.push({ k: 'Stops made at stations', v: thousands(t.stops) });
		}
		if (busy) rows.push({ k: 'Busiest day', v: thousands(busy[1]), note: `trips on ${longDate(busy[0])}` });
		if (quiet && quiet !== busy) rows.push({ k: 'Quietest day', v: thousands(quiet[1]), note: `trips on ${longDate(quiet[0])}` });
		if (netw.hours[h] > 0) rows.push({ k: 'Busiest hour', v: hourWords(h), note: `about ${thousands(Math.round(netw.hours[h]))} stops a day` });
		if (t.cars !== null) rows.push({ k: 'Cars in service', v: thousands(t.cars) });
		rows.push({ k: 'Stations served', v: thousands(t.stations) });
		return rows;
	});
	const netShare = $derived.by(() => {
		const w = netw?.days.filter((d) => d[2] !== null) ?? [];
		const sum = w.reduce((a, d) => a + d[1], 0);
		return sum ? w.reduce((a, d) => a + d[1] * (d[2] as number), 0) / sum : null;
	});
	const ext = $derived(netw ? extremes(netw.week) : { best: null, worst: null });
	const stationLink = (id: string) => (net.stations[id] ? `#/station/${id}` : undefined);
	const busiestRows = $derived(
		(netw?.busiest.slice(0, 12) ?? []).map(
			(b): BarRow => ({
				key: b.station,
				label: name(b.station),
				href: stationLink(b.station),
				marks: b.lines.map(trunkColor),
				value: b.per_day,
				text: thousands(Math.round(b.per_day)),
				cells: [b.lines.map(trunkName).join(', ')]
			})
		)
	);
	const minSec = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
	const slowRows = $derived(
		(netw?.slow ?? []).map(
			(z): BarRow => ({
				key: z.line + z.from + z.to + z.dir,
				label: `${name(z.from)} to ${name(z.to)}`,
				marks: [trunkColor(z.line)],
				value: z.lost_hours,
				text: `${thousands(Math.round(z.lost_hours))} h`,
				range: { lo: z.fast, mid: z.typical, hi: z.slow },
				cells: [minSec(z.fast), minSec(z.typical), minSec(z.slow)]
			})
		)
	);
	const dependable = $derived.by(() => {
		if (!netw) return [];
		const seen = new Set<string>();
		return [...netw.reliable.slice(0, 6), ...netw.unreliable.slice(0, 6)]
			.filter((r) => !seen.has(r.station) && seen.add(r.station))
			.sort((a, b) => b.share - a.share)
			.map((r) => ({ key: r.station, label: name(r.station), href: stationLink(r.station), value: r.share, note: `${thousands(r.n)} departures` }));
	});
	const waitRows = $derived(
		(netw?.peak_waits.slice(0, 8) ?? []).map(
			(w): BarRow => ({
				key: w.station + w.line,
				label: name(w.station),
				href: stationLink(w.station),
				marks: [trunkColor(w.line)],
				value: w.p50,
				text: `${minutes(w.p50)} min`,
				range: { lo: w.p50, mid: w.p50, hi: w.p90 },
				cells: [`${minutes(w.p90)} min`, trunkName(w.line)]
			})
		)
	);
	const waitMax = $derived(Math.max(1, ...(netw?.peak_waits.slice(0, 8) ?? []).map((w) => w.p90)));
	const weeks = $derived.by((): SeriesPoint[] => {
		if (!netw) return [];
		const w = byWeek(doneDays);
		// Drop a partial first or last week so the line isn't pulled by a stub of a day or two.
		const full = w.filter((x, i) => (i > 0 && i < w.length - 1) || x.trips > (Math.max(...w.map((y) => y.trips)) * 4) / 7);
		return full.map((x) => ({ key: x.start, label: shortDate(x.start), long: `Week of ${shortDate(x.start)}`, value: x.share, note: `${thousands(x.trips)} trips` }));
	});
	const fleet = $derived(
		netw
			? Object.entries(netw.lines)
					.filter(([t]) => routesOf(net, t).length)
					.sort((a, b) => b[1].trips - a[1].trips)
			: []
	);
	const fleetRows = $derived(
		fleet
			.filter(([, f]) => f.cars !== null || f.trains !== null)
			.sort((a, b) => (b[1].cars ?? b[1].trains ?? 0) - (a[1].cars ?? a[1].trains ?? 0))
			.map(([t, f]): BarRow => {
				const n = f.cars ?? f.trains ?? 0;
				const sub = [
					f.cars !== null && f.trains !== null ? `${thousands(f.trains)} trains by lead car` : '',
					f.top_train ? `car ${f.top_train.label} led the most trips (${thousands(f.top_train.trips)})` : ''
				]
					.filter(Boolean)
					.join('; ');
				return {
					key: t,
					label: trunkName(t),
					marks: [trunkColor(t)],
					value: n,
					text: `${thousands(n)} ${f.cars !== null ? 'cars' : 'trains'}`,
					sub: sub ? sub.charAt(0).toUpperCase() + sub.slice(1) + '.' : undefined,
					cells: [f.trains === null ? '' : thousands(f.trains), f.top_train ? `${f.top_train.label} (${thousands(f.top_train.trips)})` : '']
				};
			})
	);

	// ---------- month by month ----------
	let months = $state<MonthsFile | null>(null);
	const ms = $derived(months?.months ?? []);
	const cmp = $derived(compareMonths(ms));
	const cmpText = $derived.by(() => {
		if (!cmp || cmp.now.share === null || cmp.then.share === null) return '';
		const d = Math.round((cmp.now.share - cmp.then.share) * 100);
		const now = monthName(cmp.now.month).split(' ')[0];
		const then = cmp.yearAgo ? `last ${now}` : monthName(cmp.then.month).split(' ')[0];
		if (d === 0) return `${now} ran as close to schedule as ${then}, ${pct(cmp.now.share)} of departures on time.`;
		return `${now} ran ${Math.abs(d)} point${Math.abs(d) === 1 ? '' : 's'} ${d > 0 ? 'more' : 'less'} on time than ${then}: ${pct(cmp.now.share)} of departures, against ${pct(cmp.then.share)}.`;
	});
	// The charts follow the period chosen above them (the same choice as the network's ledger).
	const shownMonths = $derived(period === 'all' ? ms : period === '12m' ? ms.slice(-12) : ms.filter((m) => m.month.startsWith(period)));
	const monthPts = (f: (m: (typeof ms)[number]) => number | null): SeriesPoint[] =>
		shownMonths.map((m) => ({ key: m.month, label: monthShort(m.month), group: m.month.slice(0, 4), groupLabel: `${monthShort(m.month)} ’${m.month.slice(2, 4)}`, long: monthName(m.month), value: f(m), partial: m.partial, note: m.partial ? `${m.days} days recorded` : undefined }));
	const shareByMonth = $derived(monthPts((m) => m.share));
	const tripsByMonth = $derived(monthPts((m) => (m.days ? Math.round(m.trips / m.days) : null)));
	let monthLine = $state('Red');
	const e2eByMonth = $derived(monthPts((m) => (m.lines[monthLine]?.e2e ? m.lines[monthLine].e2e! / 60 : null)));
	const monthTrunks = $derived(TRUNKS.filter((t) => ms.some((m) => m.lines[t]?.e2e) && routesOf(net, t).length));
	const hasFleet = $derived(fleetRows.length > 0);
	// ---------- buses ----------
	let buses = $state<BusesFile | null | undefined>(undefined);
	// The MBTA counts the Silver Line apart from the other buses, and its counts mustn't be added to theirs.
	const busModes = $derived(Object.keys(buses?.system ?? {}).sort((a, b) => (a === 'Bus' ? -1 : b === 'Bus' ? 1 : a.localeCompare(b))));
	let busMode = $state('Bus');
	const busModeName = (m: string) => (m === 'Bus' ? 'Buses' : /rapid/i.test(m) ? 'Silver Line' : m);
	const busYears = $derived([...new Set((buses?.system[busMode] ?? []).map(([m]) => m.slice(0, 4)))]);
	let busPeriod = $state('all');
	const busPoints = $derived.by((): SeriesPoint[] => {
		const rows = buses?.system[busMode] ?? [];
		const shown = busPeriod === 'all' ? rows : busPeriod === '12m' ? rows.slice(-12) : rows.filter(([m]) => m.startsWith(busPeriod));
		return shown.map(([m, v]) => ({ key: m, label: monthShort(m), group: m.slice(0, 4), groupLabel: `${monthShort(m)} ’${m.slice(2, 4)}`, long: monthName(m), value: v }));
	});
	const busLast = (mode: string) => buses?.system[mode]?.at(-1);
	/** The game's buses, best kept to time first, last month against the same month a year before. */
	const busRows = $derived.by((): BarRow[] => {
		const last = buses?.last_month;
		if (!buses || !last) return [];
		const yearAgo = `${Number(last.slice(0, 4)) - 1}${last.slice(4)}`;
		return net.routes
			.filter((r) => r.mode === 'bus' && buses!.routes[r.id])
			.map((r) => {
				const ms = buses!.routes[r.id].months;
				const now = ms.find(([m]) => m === last)?.[1];
				const then = ms.find(([m]) => m === yearAgo)?.[1];
				if (now === undefined) return null;
				const change = then === undefined ? '' : `${now >= then ? '+' : '−'}${Math.round(Math.abs(now - then) * 100)} points on a year before`;
				return { key: r.id, label: r.desc ? `${r.name}, ${r.desc}` : r.name, href: `#/line/${r.id}`, marks: [r.color], value: now, text: pct(now), sub: change || undefined, cells: [change || 'No record'] };
			})
			.filter((x): x is NonNullable<typeof x> => !!x)
			.sort((a, b) => b.value - a.value);
	});
	// ---------- files ----------
	let manifest = $state<Manifest | null | undefined>(undefined);
	let lines = $state<Lines | null>(null);
	let elevators = $state<Elevators | null>(null);
	$effect(() => {
		loadHistory<Manifest>('manifest.json').then((m) => (manifest = m));
		loadHistory<NetworkSummary>('network.json').then((n) => (netw = n));
		loadHistory<Lines>('lines.json').then((l) => (lines = l));
		loadHistory<Elevators>('elevators.json').then((e) => (elevators = e));
		loadHistory<MonthsFile>('months.json').then((m) => (months = m));
		loadHistory<BusesFile>('buses.json').then((b) => (buses = b));
	});
	const ready = $derived(manifest !== undefined && manifest !== null);
	const fmtDate = (d: string | null | undefined) =>
		d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

	// Service-day order of hours: 5 am through 1 am.
	const HOURS = [...Array.from({ length: 19 }, (_, i) => i + 5), 0, 1];
	const nowHour = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })).getHours();

	// ---------- trip-time explorer ----------
	// Any two subway stations: the route comes from the game's planner (fewest minutes, changes
	// included); each leg's riding time from its line's records, plus the wait at each change.
	const subwayNet = $derived(
		net
			? {
					...net,
					routes: net.routes.filter((r) => isCityRail(r.mode)),
					patterns: net.patterns.filter((p) => isCityRail(net.routes.find((r) => r.id === p.routeId)?.mode ?? 'bus'))
				}
			: null
	);
	const subwayGraph = $derived(subwayNet ? buildGraph(subwayNet) : null);
	const allStations = $derived(
		[...new Set(TRUNKS.flatMap((t) => (net ? stationsOf(net, t) : [])))].sort((a, b) => name(a).localeCompare(name(b)))
	);
	let from = $state('place-alfcl');
	let to = $state('place-lake');
	const segCache = $state<Record<string, Segments | null>>({});
	const waitCache = $state<Record<string, Waits | null>>({});
	interface TripLeg {
		trunk: string;
		routeId: string;
		dir: number;
		stops: string[];
	}
	const tripLegs = $derived.by((): TripLeg[] | null => {
		if (!subwayNet || !subwayGraph || !from || !to || from === to) return null;
		const legs = plan(subwayNet, subwayGraph, from, to);
		if (!legs) return null;
		const out: TripLeg[] = [];
		for (const l of legs) {
			// A passage between two stations: a few minutes on foot, no train to wait for.
			if (l.routeId === WALK) {
				out.push({ trunk: WALK, routeId: WALK, dir: 0, stops: [l.from, l.to] });
				continue;
			}
			const trunk = trunkOf(l.routeId);
			const p = pathBetween(subwayNet, trunk, l.from, l.to);
			if (!p) return null;
			out.push({ trunk, routeId: l.routeId, dir: p.dir, stops: p.stops });
		}
		return out;
	});
	$effect(() => {
		for (const t of new Set((tripLegs ?? []).filter((l) => l.trunk !== WALK).map((l) => l.trunk))) {
			if (!(t in segCache)) {
				segCache[t] = null;
				loadHistory<Segments>(`segments/${t}.json`).then((x) => (segCache[t] = x));
			}
			if (!(t in waitCache)) {
				waitCache[t] = null;
				loadHistory<Waits>(`waits/${t}.json`).then((x) => (waitCache[t] = x));
			}
		}
	});
	const tripLoaded = $derived(!!tripLegs && tripLegs.every((l) => l.trunk === WALK || segCache[l.trunk]));
	const tripWeekend = new Date().getDay() % 6 === 0;
	/** Riding time for every leg, plus half the typical gap (and up to the one-in-ten gap) at each change. */
	function tripAt(h: number) {
		if (!tripLegs) return null;
		let lo = 0,
			mid = 0,
			hi = 0;
		for (let i = 0; i < tripLegs.length; i++) {
			const l = tripLegs[i];
			if (l.trunk === WALK) {
				const m = (PASSAGES.find(([a, b]) => [a, b].includes(l.stops[0]) && [a, b].includes(l.stops[1]))?.[2] ?? 4) * 60;
				lo += m * 0.75;
				mid += m;
				hi += m * 1.5;
				continue;
			}
			const seg = segCache[l.trunk];
			const r = seg ? tripTime(seg, l.dir, l.stops, h) : null;
			if (!r) return null;
			lo += r.lo;
			mid += r.mid;
			hi += r.hi;
			if (i > 0) {
				const w = waitCache[l.trunk]?.[l.stops[0]]?.[String(l.dir)];
				const gap = (tripWeekend ? w?.we : w?.wd)?.[h];
				if (gap) {
					mid += gap[0] / 2;
					hi += gap[1];
				} else {
					mid += 240;
					hi += 600;
				}
			}
		}
		return { lo, mid, hi };
	}
	const tripRows = $derived.by((): (RangeRow | null)[] => {
		if (!tripLoaded) return [];
		return HOURS.map((h) => {
			const r = tripAt(h);
			return r ? { label: hourLabel(h), lo: r.lo / 60, mid: r.mid / 60, hi: r.hi / 60 } : null;
		});
	});
	const tripNowAt = $derived(tripRows[HOURS.indexOf(nowHour)] ? nowHour : HOURS[tripRows.findIndex(Boolean)]);
	const tripNow = $derived(tripNowAt === undefined ? null : tripRows[HOURS.indexOf(tripNowAt)]);
	const legWords = $derived(
		(tripLegs ?? []).map((l, i) => {
			if (l.trunk === WALK) return `${i === 0 ? 'Walk' : 'walk'} through ${passageBetween(l.stops[0], l.stops[1], net) ?? 'the passage'} to ${name(l.stops[1])}`;
			const r = routeById(net, l.routeId);
			const toward = r?.directionDestinations[l.dir] ?? '';
			const line = r?.name ?? trunkName(l.trunk);
			const after = tripLegs?.[i - 1]?.trunk === WALK;
			return `${i === 0 ? 'Take' : after ? 'there take' : `at ${name(l.stops[0])}, change to`} the ${line}${toward ? ` toward ${toward}` : ''}, ${l.stops.length - 1} stop${l.stops.length === 2 ? '' : 's'} to ${name(l.stops.at(-1)!)}`;
		})
	);
	function swap() {
		[from, to] = [to, from];
	}

	// ---------- waits ----------
	let waitStation = $state('place-pktrm');
	let waitLine = $state('Red');
	let waitDir = $state<string>('');
	let weekend = $state(new Date().getDay() % 6 === 0);
	let waits = $state<Waits | null>(null);
	const waitLines = $derived(stationLines(waitStation));
	// The station leads: keep the line to one that stops there.
	$effect(() => {
		if (waitLines.length && !waitLines.includes(waitLine)) waitLine = waitLines[0];
	});
	$effect(() => {
		waits = null;
		const t = waitLine;
		loadHistory<Waits>(`waits/${t}.json`).then((w) => {
			if (waitLine === t) waits = w;
		});
	});
	// Inbound is the way that heads toward downtown (Park Street and Downtown Crossing).
	const DOWNTOWN = { lat: 42.3555, lon: -71.0605 };
	function inbound(trunk: string, station: string, dir: number): boolean | null {
		const st = net.stations[station];
		if (!st) return null;
		const routes = new Set(routesOf(net, trunk));
		for (const p of net.patterns) {
			if (!routes.has(p.routeId) || p.direction !== dir) continue;
			const i = p.stops.indexOf(station);
			if (i < 0 || i === p.stops.length - 1) continue;
			const next = net.stations[p.stops[i + 1]];
			if (!next) continue;
			const here = haversineKm(st.lat, st.lon, DOWNTOWN.lat, DOWNTOWN.lon);
			// Downtown stations themselves: every way out is outbound, so name them by destination instead.
			if (here < 0.5) return null;
			return haversineKm(next.lat, next.lon, DOWNTOWN.lat, DOWNTOWN.lon) < here;
		}
		return null;
	}
	const waitDirs = $derived.by(() => {
		const entry = waits?.[waitStation];
		if (!entry) return [];
		const r = routeById(net, firstRoute(waitLine));
		const out = Object.entries(entry).map(([dir, v]) => {
			const hours = (weekend ? v.we : v.wd) ?? [];
			const rows: (RangeRow | null)[] = HOURS.map((h) => {
				const p = hours[h];
				return p ? { label: hourLabel(h), mid: p[0] / 60, hi: p[1] / 60 } : null;
			});
			const toward = r?.directionDestinations[Number(dir)] ?? '';
			const ib = inbound(waitLine, waitStation, Number(dir));
			return { dir, toward, ib, rows, now: hours[nowHour], word: '' };
		});
		// Inbound and outbound only when the two ways really differ; otherwise name each by where it goes.
		const clear = out.length === 2 && out[0].ib !== null && out[1].ib !== null && out[0].ib !== out[1].ib;
		for (const w of out) w.word = clear ? (w.ib ? 'Inbound' : 'Outbound') : `To ${w.toward}`;
		return clear ? out.sort((a, b) => Number(b.ib) - Number(a.ib)) : out;
	});
	const shownDir = $derived(waitDirs.some((w) => w.dir === waitDir) ? waitDir : (waitDirs[0]?.dir ?? ''));

	// ---------- station pickers ----------
	const pickerLines = $derived(
		TRUNKS.filter((t) => routesOf(net, t).length).map(
			(t): PickerLine => ({ id: t, short: t === 'Green' ? 'GL' : t === 'Mattapan' ? 'M' : (routeById(net, firstRoute(t) ?? '')?.short ?? t), name: trunkName(t), color: trunkColor(t) })
		)
	);
	function stationLines(id: string): string[] {
		const rs = net?.stations[id]?.routes ?? [];
		return TRUNKS.filter((t) => rs.some((r) => trunkOf(r) === t));
	}

	// ---------- lines ----------
	const ranking = $derived(
		lines
			? Object.entries(lines)
					.map(([t, l]) => ({ t, s: lineSummary(l) }))
					.filter((x) => x.s && routesOf(net, x.t).length)
					.sort((a, b) => (b.s!.regularity ?? 0) - (a.s!.regularity ?? 0))
			: []
	);
	let trendLine = $state('Red');
	const trend = $derived.by((): (RangeRow | null)[] => {
		const l = lines?.[trendLine];
		const d = l?.dirs['0'] ?? (l ? Object.values(l.dirs)[0] : undefined);
		if (!d) return [];
		return d.days.slice(-60).map(([date, p50, p90]) => ({
			label: new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
			mid: p50 / 60,
			hi: p90 / 60
		}));
	});
	const trendEnds = $derived.by(() => {
		const d = lines?.[trendLine]?.dirs['0'];
		return d ? `${name(d.from)} to ${name(d.to)}` : '';
	});

	// ---------- elevators ----------
	// Stations with an elevator out for the whole window would all tie at the top; name them in a sentence instead.
	const allWindow = $derived(elevators ? elevators.stations.filter((l) => l.hours >= elevators!.days * 24 - 1) : []);
	const liftRows = $derived(
		(elevators?.stations.filter((l) => !allWindow.includes(l)).slice(0, 12) ?? []).map(
			(l): BarRow => ({
				key: l.station,
				label: name(l.station),
				href: stationLink(l.station),
				value: l.hours,
				text: `${thousands(Math.round(l.hours))} h`,
				sub: `${l.outages} outage${l.outages === 1 ? '' : 's'}${l.elevators ? `, ${l.elevators} elevator${l.elevators === 1 ? '' : 's'}` : ''}`,
				cells: [String(l.outages)]
			})
		)
	);

	// ---------- spacing right now ----------
	const spacing = $derived(
		net.routes
			.filter((r) => isCityRail(r.mode))
			.map((r) => {
				const main = stripFor(net, r.id).main;
				let run = 0;
				for (let i = 0; i < main.length - 1; i++) {
					const a = net.stations[main[i]],
						b = net.stations[main[i + 1]];
					if (a && b) run += legMinutes(haversineKm(a.lat, a.lon, b.lat, b.lon), r.mode);
				}
				const vs = Object.values(live.vehicles).filter((v) => v.routeId === r.id);
				const n = Math.max(1, vs.length / 2);
				return { r, trains: vs.length, gap: vs.length ? Math.round(run / n) : null };
			})
	);
	const spacingRows = $derived(
		spacing.map(
			(x): BarRow => ({
				key: x.r.id,
				label: x.r.name,
				href: `#/line/${x.r.id}`,
				marks: [x.r.color],
				value: x.gap ?? 0,
				text: x.gap ? `${x.gap} min` : 'No trains',
				sub: x.trains ? `${x.trains} train${x.trains === 1 ? '' : 's'} reporting` : undefined,
				cells: [String(x.trains)]
			})
		)
	);
	const rankingRows = $derived(
		ranking.map(
			(x): BarRow => ({
				key: x.t,
				label: trunkName(x.t),
				marks: [trunkColor(x.t)],
				value: x.s!.regularity ?? 0,
				text: x.s!.regularity === null ? 'No data' : pct(x.s!.regularity),
				sub: `${minutes(x.s!.trip)} min end to end; a slow trip takes ${x.s!.spread.toFixed(1)} times as long.`,
				cells: [`${minutes(x.s!.trip)} min`, `${x.s!.spread.toFixed(1)}×`]
			})
		)
	);
	// The Almanac reads in parts, like an almanac's chapters, so a phone isn't one long scroll.
	const SECTIONS = [
		['network', 'Network'],
		['stations', 'Stations'],
		['lines', 'Lines'],
		['buses', 'Buses'],
		['plan', 'Plan']
	] as const;
	type Part = (typeof SECTIONS)[number][0];
	let part = $state<Part>(
		(() => {
			try {
				return (sessionStorage.getItem('bx.almanac') as Part) || 'network';
			} catch {
				return 'network';
			}
		})()
	);
	function pick(id: Part) {
		part = id;
		try {
			sessionStorage.setItem('bx.almanac', id);
		} catch {
			/* storage blocked */
		}
		revealSection(sectionsAnchor, sectionBody);
	}
	let sectionsAnchor = $state<HTMLElement>();
	let sectionBody = $state<HTMLElement>();
</script>

{#snippet ledgerList(rows: LedgerRow[])}
	<dl class="ledger">
		{#each rows as r (r.k)}
			<div class="entry">
				<dt>{r.k}</dt>
				<span class="leader" aria-hidden="true"></span>
				<dd>
					{#if r.spark}<span class="spark"><Sparkline values={r.spark} label={r.sparkLabel ?? r.k} /></span>{/if}
					<b class="num">{r.v}</b>{#if r.note}<span class="note muted small">{r.note}</span>{/if}
				</dd>
			</div>
		{/each}
	</dl>
{/snippet}

<section class="pad">
	<h1>The Almanac</h1>
	{#if manifest === undefined}
		<p class="muted">Opening the records…</p>
	{:else if ready && manifest?.coverage?.days}
		<p>
			From the MBTA’s own train records{months?.months.length ? `: month by month since ${monthName(months.months[0].month)}, and day by day from ${fmtDate(manifest.coverage.first)} to ${fmtDate(manifest.coverage.last)}` : `, ${fmtDate(manifest.coverage.first)} to ${fmtDate(manifest.coverage.last)}`}. Updated every night.
		</p>
	{:else}
		<p>
			The records are compiled every night from the MBTA’s published train data. The first edition hasn’t been printed
			yet, so the history below will appear after the next nightly run. Spacing right now, at the bottom, is live.
		</p>
	{/if}

	<div bind:this={sectionsAnchor} aria-hidden="true"></div>
	<div class="sections" role="tablist" aria-label="Almanac sections">
		{#each SECTIONS as [id, label] (id)}
			<button role="tab" aria-selected={part === id} onclick={() => pick(id)}>{label}</button>
		{/each}
	</div>

	<div bind:this={sectionBody}>
	{#if part === 'network'}
	<h2>The network in numbers</h2>
	{#if !netw}
		<p class="muted">The busiest stations, when trains keep time, where they lose it and the fleet appear after tonight’s data run.</p>
	{:else}
		{#if ledgerRecord.length}
			<div class="ledger-head">
				<h3>{periodWords}</h3>
				<select class="period" aria-label="Period" bind:value={period}>
					<option value="all">All years</option>
					{#each recordYears as y (y)}<option value={y}>{y}</option>{/each}
					<option value="12m">Past 12 months</option>
				</select>
			</div>
			{@render ledgerList(ledgerRecord)}
			{#if periodRecord && periodRecord.months < 12 && period !== '12m' && period !== 'all'}
				<p class="small muted">{periodRecord.months} month{periodRecord.months === 1 ? '' : 's'} on record for {period}.</p>
			{/if}
		{/if}
		<h3>{recent ? `The last 90 days, ${shortDate(recent.from)} to ${dayYear(recent.to)}` : 'The last 90 days'}</h3>
		{@render ledgerList(ledger90)}
	{/if}

	<h2>Month by month</h2>
	{#if !months || !ms.length}
		<p class="muted">The monthly record starts with tonight’s data run, then reaches back through the MBTA’s archive a few weeks at a time.</p>
	{:else}
		{#if cmpText}<p class="lead">{cmpText}</p>{/if}
		<p class="small muted">
			{#if months.archive_start}Every month since {monthName(ms[0].month)}, when the MBTA’s archive begins.{:else}Back to {monthName(ms[0].month)} so far. Older months are added every night until the archive runs out.{/if}
			Hollow dots and paler bars are months not fully recorded.
		</p>
		{#snippet periodChips()}
			<select class="period" aria-label="Period" bind:value={period}>
				<option value="all">All years</option>
				{#each recordYears as y (y)}<option value={y}>{y}</option>{/each}
				<option value="12m">Past 12 months</option>
			</select>
		{/snippet}
		{#if ms.length >= 2}
			{@render periodChips()}
			<h3>Departures on schedule</h3>
			<TimeSeries points={shareByMonth} label="Share of departures on schedule across the network, month by month" format={pct} valueName="on schedule" />
			<h3>Trips a day</h3>
			<TimeSeries points={tripsByMonth} kind="bar" label="Average trips run a day across the network, month by month" format={(v) => thousands(Math.round(v))} valueName="trips a day" />
			{#if monthTrunks.length}
				<h3>End to end, by line</h3>
				<div class="chips" role="radiogroup" aria-label="Line">
					{#each monthTrunks as t (t)}
						<button role="radio" aria-checked={monthLine === t} onclick={() => (monthLine = t)}><span class="mark" style:background={trunkColor(t)}></span>{trunkName(t)}</button>
					{/each}
				</div>
				<TimeSeries points={e2eByMonth} label="{trunkName(monthLine)} typical end-to-end trip, month by month" format={(v) => `${Math.round(v)} min`} valueName="typical trip" />
			{/if}
		{:else}
			<p class="muted">One month on record so far; the charts appear once there are two.</p>
		{/if}
	{/if}
		{#if netw}
	<h2>When the trains keep time</h2>
	{#if ext.best && ext.worst}
		<p class="lead">
			Trains keep closest to their planned gaps on {WEEKDAYS[ext.best.d]}s around {hourWords(ext.best.h)} ({pct(ext.best.v)} on
			schedule), and drift furthest on {WEEKDAYS[ext.worst.d]}s around {hourWords(ext.worst.h)} ({pct(ext.worst.v)}).
		</p>
	{/if}
	<WeekGrid week={netw.week} label="Share of departures on schedule across the network, by day of the week and hour" />
	<p class="small muted">Every line together. A departure counts as on schedule when it came no later than one and a half times the planned gap after the train before it.</p>

	<h2>Week by week</h2>
	{#if weeks.length < 2}
		<p class="muted">{PENDING}</p>
	{:else}
		<p class="small muted">Share of departures on schedule across the network, each week of the window.</p>
		<TimeSeries points={weeks} label="Network share of departures on schedule, week by week" format={pct} valueName="on schedule" />
	{/if}
		{/if}
	{:else if part === 'stations'}
		{#if netw}
	<h2>The busiest stations</h2>
	<p class="small muted">Trains stopping each day, on average, counting every line that serves the station.</p>
	<HBars rows={busiestRows} label="Busiest stations by trains stopping a day" columns={['Station', 'Trains a day', 'Lines']} />

	<h2>Stations that keep time, and those that don’t</h2>
	{#if netShare !== null && dependable.length}
		<p class="small muted">
			Share of departures on schedule at each station, all lines and directions, against the whole network. The most and least
			dependable stations with at least a few hundred departures in the window.
		</p>
		<DotPlot rows={dependable} avg={netShare} format={pct} label="Station on-schedule share against the network average" />
	{:else}
		<p class="muted">Not enough departures recorded yet.</p>
	{/if}

	<h2>The longest waits at rush hour</h2>
	{#if !waitRows.length}
		<p class="muted">Not enough rush-hour departures recorded yet.</p>
	{:else}
		<p class="small muted">
			Weekdays 7 to 9 am and 4 to 7 pm. The bar is the typical gap between trains; the line under it runs on to the gap one
			train in ten leaves behind it.
		</p>
		<HBars
			rows={waitRows}
			label="Longest typical gaps between trains at rush hour"
			columns={['Station', 'Typical gap', 'One in ten', 'Line']}
			max={waitMax}
			rangeMax={waitMax}
			rangeLabel={(r) => `One gap in ten reaches ${minutes(r.hi)} min`}
		/>
	{/if}
		{/if}

	<h2>Elevators out the longest</h2>
	{#if !elevators}
		<p class="muted">{ready ? 'No elevator records in this edition.' : 'The league table appears after the first nightly run.'}</p>
	{:else if !liftRows.length && !allWindow.length}
		<p class="muted">No elevator outages recorded in the last {elevators.days} days.</p>
	{:else}
		{#if allWindow.length}
			<p class="lead">
				{allWindow.length === 1 ? `${name(allWindow[0].station)} had` : `${allWindow.length} stations had`} an elevator out of service for
				all {elevators.days} days.
			</p>
			{#if allWindow.length > 1}
				<details class="small">
					<summary class="muted">Which stations</summary>
					<p>{allWindow.map((l) => name(l.station)).sort().join(', ')}.</p>
				</details>
			{/if}
		{/if}
		{#if liftRows.length}
			<p class="small muted">{allWindow.length ? 'The rest, by' : 'Stations by'} hours with at least one elevator out of service, last {elevators.days} days.</p>
			<HBars rows={liftRows} label="Stations by hours with an elevator out" columns={['Station', 'Hours out', 'Outages']} />
		{/if}
	{/if}
	{:else if part === 'lines'}
	<h2>The lines, side by side</h2>
	{#if !rankingRows.length}
		<p class="muted">{ready ? 'No line records yet.' : 'The ranking appears after the first nightly run.'}</p>
	{:else}
		<p class="small muted">
			Last 30 days. The bar is the share of departures no later than one and a half times the planned gap; under it, a typical
			trip from one end of the line to the other.
		</p>
		<HBars rows={rankingRows} label="Lines by share of departures on schedule" max={1} columns={['Line', 'On schedule', 'End to end', 'Slow trip']} />
		{#if trend.length}
			<h3>Day by day</h3>
			<div class="chips" role="radiogroup" aria-label="Line">
				{#each ranking as x (x.t)}
					<button role="radio" aria-checked={trendLine === x.t} onclick={() => (trendLine = x.t)}><span class="mark" style:background={trunkColor(x.t)}></span>{trunkName(x.t)}</button>
				{/each}
			</div>
			<p class="small muted">End-to-end trip from {trendEnds}. Dot: typical trip that day. Line up to the slowest one in ten.</p>
			<RangeChart rows={trend} label="{trunkName(trendLine)} end-to-end trip time by day" midName="typical" hiName="slow" every={7} />
		{/if}
	{/if}
		{#if netw}
	<h2>Where trains lose time</h2>
	{#if !slowRows.length}
		<p class="muted">No stretch of track stood out in this edition.</p>
	{:else}
		<p class="small muted">
			Stretches between two stations where trains most often run slower than a good run, added up over every train in the
			window. Under each bar: a good run, the typical run (dot) and a slow one, in minutes and seconds.
		</p>
		<HBars
			rows={slowRows}
			label="Stretches of track by hours lost against a good run"
			columns={['Stretch', 'Hours lost', 'Good run', 'Typical', 'Slow run']}
			rangeLabel={(r) => `Good run ${minSec(r.lo)}, typical ${minSec(r.mid)}, slow ${minSec(r.hi)}`}
		/>
	{/if}

	<h2>The fleet</h2>
		{#if !hasFleet}
			<p class="muted">The records in this edition don’t name the cars, so the fleet count will come later.</p>
		{:else}
			<p class="small muted">Cars counted one by one where the records list every car in a train; trains counted by the car at the front.</p>
			<HBars rows={fleetRows} label="Cars seen on each line" columns={['Line', 'Seen', 'Trains', 'Busiest car']} />
		{/if}
		{/if}
	{:else if part === 'buses'}
	<h2>Buses</h2>
	{#if buses === undefined}
		<p class="muted">Opening the records…</p>
	{:else if !buses || !busModes.length}
		<p class="muted">The bus record appears after tonight’s data run.</p>
	{:else}
		{@const bus = busLast('Bus')}
		{@const sl = busModes.find((m) => m !== 'Bus')}
		{@const slLast = sl ? busLast(sl) : undefined}
		<p class="lead">
			{#if bus}In {monthName(bus[0])}, {pct(bus[1])} of bus trips kept to their schedule{#if slLast}, and {pct(slLast[1])} on the Silver Line{/if}.{/if}
		</p>
		<p class="small muted">From the MBTA’s bus reliability records. A frequent bus counts as on time when it keeps its planned gap; others when they keep to the timetable.</p>

		<h3>Month by month</h3>
		<div class="controls">
			{#if busModes.length > 1}
				<select class="period" aria-label="Which buses" bind:value={busMode}>
					{#each busModes as m (m)}<option value={m}>{busModeName(m)}</option>{/each}
				</select>
			{/if}
			<select class="period" aria-label="Period" bind:value={busPeriod}>
				<option value="all">All years</option>
				{#each busYears as y (y)}<option value={y}>{y}</option>{/each}
				<option value="12m">Past 12 months</option>
			</select>
		</div>
		{#if busPoints.length >= 2}
			<TimeSeries points={busPoints} label="{busModeName(busMode)}: share of trips on time, month by month" format={pct} valueName="on time" />
		{:else}
			<p class="muted">Not enough months on record for that period.</p>
		{/if}
		<p class="small muted">The MBTA changed how it measures this in August 2025, so months either side don’t compare exactly.</p>

		{#if busRows.length}
			<h3>The game’s buses, side by side</h3>
			<p class="small muted">{monthName(buses.last_month ?? '')}. These figures set the risk on jobs that ride them.</p>
			<HBars rows={busRows} label="Buses by share of trips on time" max={1} columns={['Route', 'On time', 'A year before']} />
		{/if}
	{/if}
	{:else}
	<h2 class="plan">Plan a trip</h2>
	<p>The same records, line by line: how long a ride takes at each hour, and how long you’ll stand on the platform.</p>

	<h3>How long a trip takes</h3>
	<div class="controls">
		<StationPicker label="From" bind:value={from} stations={allStations} lines={pickerLines} linesOf={stationLines} {name} />
		<button class="btn small swap" onclick={swap} aria-label="Swap from and to">Swap</button>
		<StationPicker label="To" bind:value={to} stations={allStations} lines={pickerLines} linesOf={stationLines} {name} />
	</div>
	{#if from === to}
		<p class="muted">Pick two different stations.</p>
	{:else if !tripLegs}
		<p class="muted">The subway doesn’t connect {name(from)} and {name(to)}.</p>
	{:else if !tripLoaded}
		<p class="muted">{ready ? 'Loading the records for this trip…' : 'No records yet for these lines.'}</p>
	{:else if !tripRows.some(Boolean)}
		<p class="muted">Not enough recorded trips between these stations yet.</p>
	{:else}
		<p class="small">{legWords.join('; ')}.</p>
		{#if tripNow}
			<p class="lead">
				Around {hourWords(tripNowAt!)}, a typical trip takes <b class="num">{Math.round(tripNow.mid)} min</b>. A quick one takes
				{Math.round(tripNow.lo ?? tripNow.mid)} min; a slow one, {Math.round(tripNow.hi)} min.
			</p>
		{/if}
		<RangeChart rows={tripRows} label="Trip time from {name(from)} to {name(to)} by hour of day" />
		<p class="small muted">
			From arriving at {name(from)} to arriving at {name(to)}{tripLegs.length > 1 ? `, with ${tripLegs.length - 1} change${tripLegs.length > 2 ? 's' : ''}` : ''}.
			{#if tripLegs.length > 1}Each change adds the typical wait for the next train ({tripWeekend ? 'weekends' : 'weekdays'}), but not the walk between platforms.{/if}
			Dot: typical trip. Line: quickest one in ten to slowest one in ten. Waiting for the first train is not included.
		</p>
	{/if}

	<h3>How long you’ll wait</h3>
	<div class="controls wait-controls">
		<StationPicker label="Station" bind:value={waitStation} stations={allStations} lines={pickerLines} linesOf={stationLines} {name} />
		{#if waitLines.length > 1}
			<div class="seg" role="radiogroup" aria-label="Line">
				{#each waitLines as t (t)}<button role="radio" aria-checked={waitLine === t} onclick={() => (waitLine = t)}>{trunkName(t)}</button>{/each}
			</div>
		{/if}
		{#if waitDirs.length > 1}
			<div class="seg" role="radiogroup" aria-label="Direction">
				{#each waitDirs as w (w.dir)}
					<button role="radio" aria-checked={shownDir === w.dir} onclick={() => (waitDir = w.dir)}>{w.word}</button>
				{/each}
			</div>
		{/if}
		<div class="seg" role="radiogroup" aria-label="Day of the week">
			<button role="radio" aria-checked={!weekend} onclick={() => (weekend = false)}>Weekdays</button>
			<button role="radio" aria-checked={weekend} onclick={() => (weekend = true)}>Weekends</button>
		</div>
	</div>
	{#if !waits}
		<p class="muted">{ready ? 'Loading this line’s records…' : 'No records yet for this line.'}</p>
	{:else if !waitDirs.length}
		<p class="muted">No recorded departures from {name(waitStation)} on this line yet.</p>
	{:else}
		{#each waitDirs.filter((w) => w.dir === shownDir) as w (w.dir)}
			<h4>{w.word === 'Inbound' || w.word === 'Outbound' ? `${w.word}, toward ${w.toward}` : `Toward ${w.toward}`}</h4>
			{#if w.now}
				<p class="lead">
					At this hour trains leave about every <b class="num">{minutes(w.now[0])} min</b>. One time in ten the gap
					stretches to {minutes(w.now[1])} min, so expect to wait up to about {Math.ceil(minutes(w.now[1]) / 2)} min on a bad day.
				</p>
			{/if}
			<RangeChart
				rows={w.rows}
				label="Gap between trains toward {w.toward} at {name(waitStation)} by hour"
				midName="typical gap"
				hiName="long gap"
			/>
		{/each}
		<p class="small muted">Dot: typical gap between departures. Line up to the longest one in ten. Your wait is on average about half the gap.</p>
	{/if}

	<h3>Spacing between trains, right now</h3>
	<p class="small muted">Estimated from the trains reporting this minute and a typical end-to-end run. Shorter is better.</p>
	<HBars rows={spacingRows} label="Estimated minutes between trains on each line right now" columns={['Line', 'About every', 'Trains']} />
	{/if}
	</div>
</section>

<style>
	.pad {
		padding: 16px;
	}
	.lead {
		font-size: 1.05rem;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 10px;
		margin-bottom: 10px;
	}
	/* From, swap, To on one row when there's room; each picker takes the rest of the width. */
	.controls > :global(.picker) {
		flex: 1 1 150px;
	}
	.wait-controls > :global(.picker) {
		flex-basis: 100%;
	}
	.swap {
		flex: none;
		height: 44px;
	}
	.ledger-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px 16px;
		margin-top: 8px;
	}
	.ledger-head h3 {
		margin: 0;
	}
	.seg {
		display: inline-flex;
		border: 2px solid var(--ink);
		border-radius: 3px;
		overflow: hidden;
		height: 40px;
	}
	.seg button {
		border: 0;
		background: transparent;
		padding: 0 12px;
		cursor: pointer;
		font-family: var(--display);
		font-weight: 700;
	}
	.seg button + button {
		border-left: 1px solid var(--ink);
	}
	.seg button[aria-checked='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.ledger {
		margin: 8px 0 0;
		border-top: 2px solid var(--ink);
		border-bottom: 2px solid var(--ink);
		padding: 6px 0;
	}
	.entry {
		display: flex;
		align-items: baseline;
		gap: 6px;
		padding: 5px 0;
	}
	.entry + .entry {
		border-top: 1px solid var(--rule);
	}
	/* A long label wraps (zoomed in, on a narrow phone) rather than running off the side. */
	.entry dt {
		flex: 0 1 auto;
		min-width: 0;
	}
	.leader {
		flex: 1 1 12px;
		min-width: 12px;
		border-bottom: 2px dotted var(--rule);
		transform: translateY(-4px);
	}
	.entry {
		flex-wrap: wrap;
	}
	/* The figure keeps to the right; a long note wraps under it rather than pushing it onto a line of its own. */
	.entry dd {
		margin: 0 0 0 auto;
		text-align: right;
		flex: 0 1 auto;
		min-width: 0;
	}
	.entry .note {
		display: block;
		line-height: 1.3;
	}
	.entry dd b {
		font-family: var(--display);
		font-size: 1.2rem;
	}
	.mark {
		display: inline-block;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		margin-right: 5px;
		vertical-align: middle;
		box-shadow: 0 0 0 1px var(--paper);
	}
	h2.plan {
		margin-top: 2.2em;
		padding-top: 14px;
		border-top: 3px double var(--ink);
	}
	h4 {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		margin: 14px 0 4px;
	}
	.spark {
		margin-right: 8px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 4px 0 8px;
	}
	.chips button {
		border: 2px solid var(--ink);
		background: var(--paper);
		border-radius: 999px;
		padding: 5px 12px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.95rem;
		cursor: pointer;
	}
	.chips button[aria-checked='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.chips .mark {
		margin-right: 6px;
	}
	h3 {
		margin-top: 18px;
	}
	.sections {
		position: sticky;
		top: 0;
		z-index: 10;
		/* One row across a phone; zoomed in, the tabs wrap onto a second row rather than run off the side. */
		display: flex;
		flex-wrap: wrap;
		margin: 12px -16px 8px;
		background: var(--paper);
		border-top: 2px solid var(--ink);
		border-bottom: 2px solid var(--ink);
	}
	.sections button {
		flex: 1 1 0;
		min-width: max-content;
		padding: 12px 6px 10px;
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
	.period {
		margin: 4px 0 10px;
		max-width: 100%;
	}
</style>
