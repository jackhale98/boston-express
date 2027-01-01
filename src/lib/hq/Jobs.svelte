<script lang="ts">
	// The front counter: today's jobs. Today's objectives sit at the top as filters; the board, the long contracts
	// and carrying it yourself are three views. Moved from the Office's old Contracts tab (and the Ledger's
	// objectives). On a wide screen the board and its map sit side by side.
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { MediaQuery } from 'svelte/reactivity';
	import { clockWords } from '#lib/feed.ts';
	import Chip from '#lib/components/Chip.svelte';
	import RailMap, { type Mark } from '#lib/components/RailMap.svelte';
	import type { Leg } from '#lib/game/routing.ts';
	import { live } from '#lib/live.svelte.ts';
	import { network, routeById } from '#lib/network.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import Sheet from '#lib/game/ui/Sheet.svelte';
	import RouteLadder from '#lib/components/RouteLadder.svelte';
	import StationPicker from '#lib/components/StationPicker.svelte';
	import MessengerDesk from '#lib/game/ui/MessengerDesk.svelte';
	import CargoIcon from '#lib/game/ui/CargoIcon.svelte';
	import type { CargoKind } from '#lib/game/meta.ts';
	import {
		basePay,
		CARGO,
		depotUsed,
		UPGRADES,
		type Contract,
		type RouteOption,
		type NoRoute,
		windowFor,
		atCity,
		missChanceOf,
		tripsOf,
		classRates,
		ECONOMY_CROWD,
		type Allowance,
		allowanceWhy,
		isTrial,
		probationOf,
		PROBATION_DAYS,
		totalsOf,
		handlingMinutes,
		wasTaken
	} from '#lib/game/engine.ts';
	import { chanceWords, quantile } from '#lib/game/delays.ts';
	import { clockWords as clockIn } from '#lib/game/engine/clock.ts';
	import { serverNow } from '#lib/dispatcher.svelte.ts';
	import { CLASS_RATE, CLOCK } from '#lib/game/engine/tuning.ts';
	import { bostonClock, clientById, featureTier, kindTier, modesFor, trustBonus, unlocked } from '#lib/game/meta.ts';
	import { nextSeason, seasonsOn } from '#lib/game/seasons.ts';
	import { bookingUsed } from '#lib/game/contracts.ts';
	import { bookingSlots } from '#lib/game/engine/bookings.ts';
	import { legRouteIds, plan, tradeoffWords, WALK, type RouteOption as Way } from '#lib/game/routing.ts';
	import { haversineKm } from '#lib/geo.ts';
	import { WIDE } from '#lib/wide.ts';
	import { desk } from './desk.svelte.ts';
	import { guide } from '#lib/guide.svelte.ts';
	import { counts, FILTERS, SHORT } from './objectives.ts';
	import { ON_THE_WAY, roomHref } from './nav.ts';
	import { firstTrain, lastCallFor, shutWords } from './departure.ts';
	import ScreenHead from './ScreenHead.svelte';

	const net = $derived(network.net!);
	const s = $derived(desk.s);
	const name = desk.name;
	const city = $derived(desk.city);
	const office = $derived(desk.office);
	const tier = $derived(desk.tier);
	const here = $derived(desk.here);
	const home = $derived(desk.home);
	const homeTier = $derived(desk.homeTier);
	const officesOpen = $derived(desk.officesOpen);
	const nextOffice = $derived(desk.nextOffice);
	const available = $derived(desk.available);
	const openable = $derived(desk.openable);
	const locked = $derived(desk.locked);
	const boardJobs = $derived(desk.boardJobs);
	const wide = new MediaQuery(WIDE, false);

	// ---- the three views, and today's objectives as filters over the board ----
	type View = 'board' | 'contracts' | 'carry';
	let view = $state<View>(remembered('bx.jobsview', 'board', ['board', 'contracts', 'carry']));
	$effect(() => {
		try {
			localStorage.setItem('bx.jobsview', view);
		} catch {
			/* storage blocked */
		}
	});
	/** The board with its map beside it: a job opens over the board, and the map turns to it. */
	const beside = $derived(wide.current && view === 'board');
	let listEl = $state<HTMLElement>();
	const objectives = $derived(desk.objectives);
	let objective = $state<string | null>(null);
	/** Stations delivered to before today here, for "a station you have never served". */
	const served = $derived.by(() => {
		if (!s) return new Set<string>();
		const mine = s.ledger.filter((l) => (l.city ?? s.city) === city.id);
		return new Set<string>([...totalsOf(s, city.id).stations, ...mine.filter((l) => l.day < game.day && !!l.to).map((l) => l.to!)]);
	});
	const countsFor = (c: Contract) => (objective ? counts(objective, c, () => ({ lines: linesOf(c), served })) !== false : true);

	// ---- the job list: sorted and filtered, each job a row that opens into its waybill ----
	type SortKey = 'pay' | 'rate' | 'soon' | 'near';
	type ShowKey = 'all' | 'special' | 'direct' | 'now';
	const SORTS: [SortKey, string][] = [
		['pay', 'Highest pay'],
		['rate', 'Pay per minute'],
		['soon', 'Closing soonest'],
		['near', 'Nearest a station']
	];
	const SHOWS: [ShowKey, string][] = [
		['all', 'Every job'],
		['special', 'Special jobs'],
		['direct', 'No changes'],
		['now', 'Can take now']
	];
	let sortBy = $state<SortKey>(remembered('bx.jobsort', 'pay', ['pay', 'rate', 'soon', 'near']));
	let showOnly = $state<ShowKey>(remembered('bx.jobshow', 'all', ['all', 'special', 'direct', 'now']));
	let nearTo = $state('');
	$effect(() => {
		try {
			localStorage.setItem('bx.jobsort', sortBy);
			localStorage.setItem('bx.jobshow', showOnly);
		} catch {
			/* storage blocked */
		}
	});
	// What a job pays on time, as the engine will pay it (quotedPay: the company's own quicker way, reputation,
	// trust, the Telegraph's bonus, medals, branches, stamps, rush). Worked out again each minute, when the alerts
	// change and when something happens to the company (a delivery moves its reputation and trust).
	const payMemo = new Map<string, number>();
	function payOf(c: Contract): number {
		const key = `${c.id}|${network.net?.fetchedAt ?? 0}|${live.alerts.map((a) => a.id).join(',')}|${Math.floor(now / 60_000)}|${s?.logSeq ?? 0}|${s?.charters?.join(",")}|${JSON.stringify(here)}`;
		let pay = payMemo.get(key);
		if (pay === undefined) {
			if (payMemo.size > 400) payMemo.clear();
			pay = game.quotedPay(c) ?? Math.round(basePay(game.forCompany(c), city, tier) * 1.2 * (1 + trustBonus(c.client ? (s?.clients[c.client]?.trust ?? 0) : 0)));
			payMemo.set(key, pay);
		}
		return pay;
	}
	/** What's left of a job against the clock once it's late. */
	const latePay = (pay: number) => Math.round(pay * CLOCK.late);
	const special = (c: Contract) => !!(c.rescue || c.open || c.booking || c.event || c.branch || c.consignment || c.clock);
	// The lines each job would most likely ride, for the row's coloured dashes: planned once per job.
	const linesMemo = new Map<string, string[]>();
	/** A stretch several branches share reads as all of them, D/E, since any of their trains will do. */
	function sharedChip(l: Leg): string | undefined {
		const ids = legRouteIds(l);
		if (ids.length < 2 || ids.length > 3 || !network.net) return undefined;
		const rs = ids.map((id) => routeById(network.net!, id));
		if (rs.some((r) => !r || r.color !== rs[0]!.color)) return undefined;
		return rs.map((r) => r!.short).sort().join('/');
	}

	function linesOf(c: Contract): string[] {
		const key = `${c.id}|${network.net?.fetchedAt ?? 0}`;
		const hit = linesMemo.get(key);
		if (hit) return hit;
		const ctx = game.ctx();
		let ids: string[] = [];
		if (ctx) {
			const a = plan(ctx.net, ctx.graph, c.from, c.via ?? c.to);
			const b = c.via ? plan(ctx.net, ctx.graph, c.via, c.to) : [];
			ids = [...(a ?? []), ...(b ?? [])].filter((l) => l.routeId !== WALK).map((l) => l.routeId);
		}
		linesMemo.set(key, ids);
		return ids;
	}
	// What each job clears a minute: its pay less the tariff, over its quickest trip as the lines stand.
	// Planned again when the alerts change, since a suspension can double a trip.
	const tripMemo = new Map<string, { minutes: number; tariff: number; late?: boolean } | null>();
	let now = $state(Date.now());
	const tenth = $derived(Math.floor(now / 600_000));
	/** The job's quickest trip as the lines stand, for this company's lines and services (memoized). */
	function tripOf(c: Contract) {
		// Planned again every ten minutes too: late in the evening the last trains go, and with them the trip.
		const key = `${c.id}|${network.net?.fetchedAt ?? 0}|${live.alerts.map((a) => a.id).join(',')}|${city.id}|${here.porters}|${here.wagons}|${tier}|${s?.charters.join(',')}|${tenth}`;
		let trip = tripMemo.get(key);
		if (trip === undefined) {
			if (tripMemo.size > 400) tripMemo.clear();
			trip = game.quickTrip(c);
			tripMemo.set(key, trip);
		}
		return trip;
	}
	function rateOf(c: Contract): number | null {
		const trip = tripOf(c);
		return trip ? (payOf(c) - trip.tariff) / Math.max(5, trip.minutes) : null;
	}
	/** When a job stops being on offer today, for "closing soonest". */
	function closesAt(c: Contract): number {
		if (c.open) return c.open[1];
		const day = game.day || '';
		if (c.hours) return Date.parse(`${day}T${String(c.hours[1]).padStart(2, '0')}:00:00-05:00`);
		if (c.booking) {
			const due = s?.bookings?.find((b) => b.offer.id === c.booking)?.due;
			if (due) return Date.parse(`${due}T23:59:00-05:00`);
		}
		return Date.parse(`${day}T23:59:00-05:00`) + 3 * 3600_000;
	}
	/** Outside the hours the job can start in: when it opens, or that it has closed. */
	const shut = (c: Contract) => shutWords(c, bostonClock(now, city.timezone).hour, now, (t) => clockIn(t, city.timezone));
	/** What taking the job asks (the engine's accept), and a way to run it now: lines the company may use, none suspended, before the last trains. */
	function canTakeNow(c: Contract): boolean {
		if (!s) return false;
		if (shut(c)) return false;
		if (c.needs && here[c.needs.upgrade] < c.needs.level) return false;
		if (wasTaken(s, c.id, city.id) || (c.branch && !s.branches.some((b) => b.station === c.branch))) return false;
		if (probationBusy(c.kind)) return false;
		if (depotUsed(s, city.id, c) > desk.depotCap) return false;
		const trip = tripOf(c);
		// Enough cash for the cheapest service (economy).
		return !!trip && !trip.late && s.cash >= Math.floor((trip.tariff * CLASS_RATE.service.economy) / CLASS_RATE.service.standard);
	}
	const listed = $derived.by(() => {
		let list = openable.filter(countsFor);
		if (showOnly === 'special') list = list.filter(special);
		else if (showOnly === 'direct') list = list.filter((c) => new Set(linesOf(c)).size <= 1);
		else if (showOnly === 'now') list = list.filter(canTakeNow);
		const st = sortBy === 'near' && nearTo ? network.net?.stations[nearTo] : undefined;
		const km = (id: string) => (st && network.net?.stations[id] ? haversineKm(st.lat, st.lon, network.net.stations[id].lat, network.net.stations[id].lon) : 0);
		const key = (c: Contract): number =>
			sortBy === 'rate' ? -(rateOf(c) ?? -1e9) : sortBy === 'soon' ? closesAt(c) : sortBy === 'near' && st ? km(c.from) : -payOf(c);
		// A new company's trial job stands first, whatever the order.
		return [...list].sort((a, b) => Number(isTrial(b)) - Number(isTrial(a)) || key(a) - key(b));
	});
	// The first steps ring the first job on the list that can go now, and the button that takes it.
	const pointed = $derived(guide.on ? (listed.find(canTakeNow) ?? listed[0] ?? null) : null);
	// The slip covers the foot of the screen: when the counter opens, the job it means is brought clear of it.
	let brought = false;
	$effect(() => {
		if (brought || !pointed || guide.spot !== 'job') return;
		const raf = requestAnimationFrame(() => {
			const row = document.querySelector('[data-point]');
			if (!row) return;
			brought = true;
			const foot = document.querySelector('.shell > .guide')?.getBoundingClientRect().top ?? innerHeight;
			if (row.getBoundingClientRect().bottom > foot) row.scrollIntoView({ block: 'center' });
		});
		return () => cancelAnimationFrame(raf);
	});
	$effect(() => {
		guide.trial = !!pointed && isTrial(pointed);
		guide.job = openContract ? (opts[choice] && !shut(openContract) ? 'open' : 'stuck') : null;
		return () => (guide.job = null);
	});
	const jobStations = $derived([...new Set(openable.flatMap((c) => [c.from, c.to]))].sort((a, b) => name(a).localeCompare(name(b))));
	const pickerLines = $derived(
		(network.net?.routes ?? []).filter((r) => r.mode !== 'bus').map((r) => ({ id: r.id, name: r.name, color: r.color, short: r.short }))
	);
	function tagOf(c: Contract): string | null {
		if (isTrial(c)) return 'First job';
		if (c.rescue) return 'Rescue';
		if (c.open) return `Rush, until ${clockWords(c.open[1])}`;
		if (c.booking) {
			const b = s?.bookings?.find((x) => x.offer.id === c.booking);
			return `Load ${Number(c.id.split('#load')[1])} of ${b?.offer.loads ?? '?'}`;
		}
		if (c.event?.type === 'season') return c.event.reason;
		if (c.event) return 'Live job';
		if (c.branch) return 'Your branch';
		if (c.clock) return 'Against the clock';
		if (c.consignment) return 'Big consignment';
		return null;
	}
	const frameOf = (c: Contract) =>
		c.rescue ? 'rescue' : c.open ? 'rush' : c.booking ? 'booking' : c.event?.type === 'season' ? 'season' : c.event ? 'live' : c.branch ? 'branch' : c.clock ? 'clock' : '';

	let open = $state<string | null>(null);
	let opts = $state<RouteOption[]>([]);
	let why = $state<NoRoute | null>(null);
	let allowed = $state<Allowance | null>(null);
	let choice = $state(0);
	const openContract = $derived(available.find((c) => c.id === open));
	// The sheet keeps the last job while it closes; a job that leaves the board while open (taken, expired, a new day) closes it.
	let lastJob: Contract | null = null;
	const sheetJob = $derived.by(() => (openContract ? (lastJob = openContract) : lastJob));
	$effect(() => {
		if (open && !openContract) open = null;
	});
	function planFor(c: Contract) {
		open = c.id;
		const planned = game.gaugedOptions(c);
		opts = planned.options;
		why = opts.length ? null : game.noRoute(c);
		allowed = opts.length ? game.allowance(c) : null;
		choice = 0;
		// The gauge each way was shortlisted by is the one its card shows this minute: kept, not played out again.
		planned.options.forEach((o, i) => {
			const g = planned.gauges[i];
			const spare = windowOn(c, o) + (allowed?.minutes ?? 0) - o.minutes;
			if (g && g.spare === spare && Math.floor(planned.at / 60_000) === Math.floor(serverNow() / 60_000)) keepMiss(o, c, spare, g.miss);
		});
	}

	function remembered<T extends string>(key: string, fallback: T, ok: readonly T[]): T {
		try {
			const v = localStorage.getItem(key) as T | null;
			return v && ok.includes(v) ? v : fallback;
		} catch {
			return fallback;
		}
	}


	// Taking a job keeps you where you are on the list: a note says it's on its way, with a way to follow it.
	let tookNote = $state<{ id: string; text: string } | null>(null);
	let tookTimer: ReturnType<typeof setTimeout> | undefined;
	async function take(c: Contract) {
		const o = opts[choice];
		// Its row goes from the list; focus moves to the job below it (or above), and the list stays where it was.
		const rows = [...document.querySelectorAll<HTMLElement>('.jobs > .job')];
		const k = rows.findIndex((r) => r.dataset.job === c.id);
		const near = (rows[k + 1] ?? rows[k - 1])?.querySelector<HTMLElement>('.row');
		if (o && game.accept(c, o)) {
			open = null;
			tookNote = { id: c.id, text: `${c.crates} ${c.goods} taken, on its way from ${name(c.from)}.` };
			clearTimeout(tookTimer);
			tookTimer = setTimeout(() => (tookNote = null), 6000);
			await tick();
			near?.focus({ preventScroll: true });
		}
	}


	// ---- the map: the jobs' pick-ups, or the open job's ends and its way ----
	const marks = $derived.by(() => {
		const m: Mark[] = [];
		if (openContract) {
			m.push({ station: openContract.from, kind: 'origin' }, { station: openContract.to, kind: 'dest' });
			if (openContract.via) m.push({ station: openContract.via, kind: 'here' });
			return m;
		}
		for (const c of listed) m.push({ station: c.from, kind: 'origin' });
		for (const b of s?.branches ?? []) m.push({ station: b.station, kind: b.room ? 'agency' : 'branch' });
		return m;
	});
	const mapRoute = $derived(
		openContract && opts[choice]
			? opts[choice].legs
			: openContract && why?.option
				? // The way it would go, with the part that stops it faded.
					why.option.legs.map((l, i) => ({ ...l, faded: why!.blocked?.legs.includes(i) }))
				: []
	);
	const mapFocus = $derived(
		openContract ? [...new Set([openContract.from, openContract.to, ...((opts[choice] ?? why?.option)?.legs.flatMap((l) => l.stops) ?? [])])] : []
	);

	$effect(() => {
		const t = setInterval(() => (now = Date.now()), 10_000);
		return () => clearInterval(t);
	});

	const conds = $derived.by(() => {
		void now;
		void live.alertsAt;
		return game.conditions();
	});
	/** The window a job gets if taken now on this way (before allowances): the same sum the engine makes. */
	function windowOn(c: Contract, o: Way | undefined): number {
		if (!s || !o) return game.forCompany(c).windowMin;
		return windowFor(s, game.forCompany(c), o, conds, city.id);
	}
	/** The chance in words, for a way on a job's card (worked out once per way and window). */
	const misses = new Map<string, ReturnType<typeof chanceWords> & { pct: number }>();
	const missKey = (o: Way, c: Contract, spare: number) =>
		`${c.id}|${o.service}|${o.legs.map((l) => `${l.routeId}:${l.from}>${l.to}`).join('|')}|${Math.round(spare)}|${Math.floor(now / 60_000)}`;
	function keepMiss(o: Way, c: Contract, spare: number, p: number) {
		if (misses.size > 200) misses.clear();
		misses.set(missKey(o, c, spare), { ...chanceWords(p), pct: Math.round(p * 100) });
	}
	function missOf(o: Way, c: Contract) {
		const spare = windowOn(c, o) + (allowed?.minutes ?? 0) - o.minutes;
		const w = misses.get(missKey(o, c, spare));
		if (w) return w;
		keepMiss(o, c, spare, chanceOf(o, spare, c));
		return misses.get(missKey(o, c, spare))!;
	}
	/**
	 * Second balance: when this way would get in if taken now, from the gauge's own play-outs (the middle 60% of
	 * them), beside the deadline it would have. Worked out once a minute per way.
	 */
	const arrivals = new Map<string, string>();
	function arrivesOf(o: Way, c: Contract, win: number): string {
		const at = Math.floor(serverNow() / 60_000) * 60_000;
		const k = `${c.id}|${o.service}|${o.legs.map((l) => `${l.routeId}:${l.from}>${l.to}`).join('|')}|${win}|${at}`;
		let w = arrivals.get(k);
		if (!w) {
			if (arrivals.size > 100) arrivals.clear();
			const xs = tripsOf(s && atCity(s, city), at, o, live.alerts, c.crates, city.timezone);
			const t = (m: number) => clockIn(at + Math.round(m) * 60_000, city.timezone);
			const [a, b] = [t(quantile(xs, 0.2)), t(quantile(xs, 0.8))];
			arrivals.set(k, (w = `Live: arrives ${a === b ? a : `${a}–${b}`} · Deadline ${t(win)}`));
		}
		return w;
	}
	const handling = $derived(handlingMinutes(here.porters));
	/** The train the chosen way would catch if the job were taken now, and the last moment to take it for tonight's connections. */
	const catches = $derived.by(() => {
		void now;
		void live.updatedAt;
		const o = opts[choice];
		return o && !(openContract && shut(openContract)) ? firstTrain(o, handling, serverNow(), live.vehicles) : null;
	});
	const lastCall = $derived.by(() => (void now, opts[choice] ? lastCallFor(opts[choice], handling, serverNow()) : null));
	/** A way close to tonight's last trains: the last moment to take it, or the minutes in hand where that isn't known. */
	function lastTrainWords(o: Way): string {
		const by = lastCallFor(o, handling, serverNow());
		return by ? `last train, take by ${clockIn(by, city.timezone)}` : `last train, ${Math.max(0, Math.round(o.lastCall?.minutesLeft ?? 0))} min spare`;
	}
	/** The chance this way misses full pay with `spare` minutes in hand, from how the lines really run (the engine's gauge, which the "Safest" tag follows too). */
	function chanceOf(o: Way, spare: number, c?: Contract): number {
		return missChanceOf(s && atCity(s, city), serverNow(), o, spare, live.alerts, c?.crates, city.timezone);
	}
	const seasons = $derived(game.day ? seasonsOn(city.id, game.day) : []);
	// A season as its terms, not a sentence: "parcels and fragile goods +25% · 3 extra jobs a day".
	const KIND_WORDS: Record<CargoKind, string> = {
		parcels: 'parcels',
		newspapers: 'newspapers',
		programmes: 'programmes',
		fragile: 'fragile goods',
		heavy: 'heavy goods',
		bulk: 'bulk',
		perishables: 'perishables',
		vip: 'VIP express',
		multidrop: 'two-stop jobs',
		mainline: 'mainline freight',
		street: 'street routes',
		harbor: 'harbor freight',
		mail: 'mail'
	};
	function seasonTerms(se: (typeof seasons)[number]): string[] {
		const byMul = new Map<number, string[]>();
		for (const [k, m] of Object.entries(se.pay ?? {}) as [CargoKind, number][]) byMul.set(m, [...(byMul.get(m) ?? []), KIND_WORDS[k] ?? k]);
		const and = (w: string[]) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`);
		const terms = [...byMul].sort((a, b) => b[0] - a[0]).map(([m, w]) => `${and(w)} +${Math.round((m - 1) * 100)}%`);
		if (se.jobs) terms.push(`${se.jobs.count} extra jobs a day`);
		return terms;
	}
	// Long contracts: the ones held here, this week's on offer, and the loads ready to take.
	const heldHere = $derived((s?.bookings ?? []).filter((b) => b.offer.city === city.id));
	const bookingRoom = $derived(s ? (s.bookings?.length ?? 0) < bookingSlots(unlocked(home, homeTier, 'rules')) : false);
	// Offers held now, or finished or lapsed this week, aren't offered again.
	const bookingOffered = $derived(game.bookingOffers.filter((o) => !s || !bookingUsed(s, o.id)));
	const clientName = (id: string | undefined) => (id ? clientById(city, id)?.name : undefined);
	const upcoming = $derived(game.day ? nextSeason(city.id, game.day) : null);
	/** A kind on probation already has a job on its way in this city: no second one yet. */
	const probationBusy = (k: CargoKind) =>
		!!s && !!probationOf(s, city.id, k) && s.shipments.some((x) => x.status === 'active' && !x.carry && x.contract.kind === k && (x.city ?? s!.city) === city.id);

	function hoursWords(h: [number, number]) {
		const f = (x: number) => (x === 0 ? 'midnight' : x < 12 ? `${x} am` : x === 12 ? 'noon' : `${x - 12} pm`);
		return `${f(h[0])} to ${f(h[1])}`;
	}
	function dayWords(d: string | undefined) {
		if (!d) return 'today';
		return new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
	}
	function shortDay(d: string) {
		return new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	}
	function trustWords(t: number) {
		return t >= 6 ? 'Trusted: 20% premium and roomier windows' : t >= 3 ? 'Regular: 10% premium' : t > 0 ? 'Getting to know you' : 'New';
	}

</script>

<ScreenHead title="Front counter">
	{#if s}<span class="num">${s.cash.toLocaleString('en-US')}</span><span class="small num">{boardJobs}/{desk.depotCap} depot</span>{/if}
</ScreenHead>

{#if !s}
	<section class="pad"><p class="muted">Opening the express office…</p></section>
{:else}
	<div class:split={beside}>
	<section class="pad jobs-screen" bind:this={listEl}>
		{#each conds as c (c.id)}<p class="cond small">{c.label}</p>{/each}
		{#if !office}
			<div class="notice">
				<p><b>No office in {city.name} yet.</b></p>
				{#if officesOpen}
					<button class="btn primary" disabled={s.cash < nextOffice} onclick={() => game.dispatch({ type: 'open-office', at: city.id })}>Open an office here for ${nextOffice.toLocaleString('en-US')}</button>
				{:else}
					<p class="small muted">Offices in other cities come with the {home.ladder[featureTier(home, 'offices')]?.name ?? 'Dispatcher rules'} charter in {home.name}.</p>
				{/if}
			</div>
		{/if}
		{#if objectives.length}
			<h2 class="obj-head small">Today’s objectives</h2>
			<ul class="obj-chips">
				{#each objectives as o (o.id)}
					{@const label = SHORT[o.id] ?? o.text}
					<li>
						{#if FILTERS.has(o.id) && !o.met}
							<button class="obj" aria-pressed={objective === o.id} onclick={() => ((objective = objective === o.id ? null : o.id), (view = 'board'))}>
								<b aria-hidden="true">{label}</b><span class="sr-only">{o.text}:</span>
								<span class="small num">${o.reward}</span>
							</button>
						{:else}
							<span class="obj" class:met={o.met}>
								<b aria-hidden="true">{label}</b><span class="sr-only">{o.text}:</span>
								<span class="small num">{o.met ? 'Paid' : `$${o.reward}`}</span>
							</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
		<div class="views" role="tablist" aria-label="Jobs">
			<button role="tab" aria-selected={view === 'board'} onclick={() => (view = 'board')}>Board <span class="count num">{openable.length}</span></button>
			<button role="tab" aria-selected={view === 'contracts'} onclick={() => (view = 'contracts')}
				>Contracts{#if heldHere.length + bookingOffered.length}<span class="count num">{heldHere.length + bookingOffered.length}</span>{/if}</button
			>
			<button role="tab" aria-selected={view === 'carry'} onclick={() => (view = 'carry')}>Carry it</button>
		</div>
		{#if view === 'board'}
			<div>
				<div class="board-list">
					{#if objective}
						<p class="filtering small">
							<span>Jobs that count: {SHORT[objective] ?? objective}</span>
							<button class="btn small" onclick={() => (objective = null)}>Show all</button>
						</p>
					{/if}
					{#each seasons as se (se.id)}
						<p class="season"><b>{se.name}</b>{#each seasonTerms(se) as t (t)}<span>{t}</span>{/each}</p>
					{/each}
					{#if !seasons.length && upcoming}
						<p class="small muted">Coming up: {upcoming.season.name}, from {dayWords(upcoming.from)}.</p>
					{/if}
					{#if openable.length}
						<div class="sorter">
							<label>
								<span class="small muted">Sort</span>
								<select bind:value={sortBy}>
									{#each SORTS as [k, l] (k)}<option value={k}>{l}</option>{/each}
								</select>
							</label>
							<label>
								<span class="small muted">Show</span>
								<select bind:value={showOnly}>
									{#each SHOWS as [k, l] (k)}<option value={k}>{l}</option>{/each}
								</select>
							</label>
						</div>
						{#if sortBy === 'near'}
							<div class="near">
								<StationPicker
									label="Near"
									bind:value={nearTo}
									stations={jobStations}
									lines={pickerLines}
									linesOf={(id) => network.net?.stations[id]?.routes ?? []}
									{name}
								/>
							</div>
						{/if}
						{#if listed.length === 0}<p class="muted">No jobs match.</p>{/if}
					{/if}
					<div class="jobs">
						{#each listed as c (c.id)}
							<article class="job {frameOf(c)}" data-job={c.id}>
								<button class="row" data-point={c === pointed ? guide.at('job') : undefined} onclick={() => planFor(c)} aria-haspopup="dialog">{@render jobRow(c)}</button>
							</article>
						{/each}
					</div>
					{#if locked.length && !(office && showOnly === 'now')}
						<details class="locked">
							<summary>{office ? `${locked.length} more jobs need a higher charter` : `${locked.length} jobs on today’s board`}</summary>
							<ul>
								{#each locked as c (c.id)}
									<li>
										<CargoIcon kind={c.kind} size={20} />
										<span>{CARGO[c.kind].label}: {c.crates} {c.goods}, {name(c.from)} to {name(c.to)}.{office ? ` Needs ${city.ladder[kindTier(city, c.kind)].name}.` : ''}</span>
									</li>
								{/each}
							</ul>
						</details>
					{/if}
					{#if openable.length === 0 && office}
						<p class="muted">You’ve taken every job you can today. A new board is posted when service starts tomorrow.</p>
					{/if}
				</div>
			</div>
		{:else if view === 'contracts'}
			{#if office && (heldHere.length || bookingOffered.length)}
				<h2 class="bookings-head">Long contracts</h2>
				<p class="small muted">One load at a time · half the bonus under 3 in 4 on time · new contracts Mondays</p>
				{#each heldHere as b (b.offer.id)}
					{@const o = b.offer}
					<div class="booking held">
						<div class="b-head">
							<CargoIcon kind={o.kind} size={26} />
							<div class="b-what">
								<b>{o.loads} loads of {o.goods}</b>
								<span class="small muted">{name(o.from)} to {name(o.to)}</span>
							</div>
							<div class="b-money"><b class="num">+${o.bonus}</b><span class="small muted">by {shortDay(b.due)}</span></div>
						</div>
						<div class="loads" aria-hidden="true">
							{#each Array(o.loads) as _, i (i)}<span class:done={i < b.done} class:riding={i >= b.done && i < b.taken}></span>{/each}
						</div>
						<p class="small muted">
							{b.done} of {o.loads} delivered{b.done ? `, ${b.onTime} on time` : ''}{b.taken > b.done ? `, ${b.taken - b.done} on the way` : ''}.
						</p>
					</div>
				{/each}
				{#each bookingOffered as o (o.id)}
					{@const kindOk = kindTier(city, o.kind) <= tier}
					<div class="booking">
						<div class="b-head">
							<CargoIcon kind={o.kind} size={26} />
							<div class="b-what">
								<b>{o.loads} loads of {o.goods}</b>
								<span class="small muted">{name(o.from)} to {name(o.to)}</span>
							</div>
							<div class="b-money"><b class="num">+${o.bonus}</b><span class="small muted">{o.days} days</span></div>
						</div>
						<p class="small muted b-for">For {clientName(o.client) ?? 'a client'}, {o.purpose}</p>
						{#if !kindOk}
							<p class="small">{CARGO[o.kind].label} needs the {city.ladder[kindTier(city, o.kind)]?.name} charter.</p>
						{:else if !bookingRoom}
							<p class="small muted">You already hold {unlocked(home, homeTier, 'rules') ? 'two long contracts' : 'a long contract'}.</p>
						{:else}
							<button class="btn small" onclick={() => game.dispatch({ type: 'sign-booking', offer: o })}>Sign the contract</button>
						{/if}
					</div>
				{/each}
			{:else}
				<h2 class="bookings-head">Long contracts</h2>
				<p class="muted">New contracts Monday.</p>
			{/if}
		{:else if office}
			<MessengerDesk {name} lines={pickerLines} {payOf} ontaken={(said) => {
				tookNote = { id: '', text: said };
				clearTimeout(tookTimer);
				tookTimer = setTimeout(() => (tookNote = null), 6000);
			}} />
		{/if}
		<Sheet open={!!openContract} onclose={() => (open = null)} label={sheetJob ? `${sheetJob.crates} ${sheetJob.goods}` : 'Job'} over={beside ? listEl : undefined}>
			{#snippet head()}{#if sheetJob}<div class="sheet-job">{@render jobRow(sheetJob)}</div>{/if}{/snippet}
			{#if sheetJob}
				{@const c = sheetJob}
				{@const client = c.client ? clientById(city, c.client) : undefined}
				{@const trust = c.client ? (s.clients[c.client]?.trust ?? 0) : 0}
				{@const win = Math.round(windowOn(c, opts[choice]) + (allowed?.minutes ?? 0))}
				{#if !beside}<div class="sheet-map">
					<RailMap
						height="30vh"
						{marks}
						route={mapRoute}
						focus={mapFocus}
						alone
						onstation={(id) => goto(`#/station/${id}`)}
						quiet
						cooperative
						withCommuter
						withBoats={modesFor(city, tier).includes('ferry')}
					/>
				</div>{/if}
				<div class="ticket">
					<p>
						<a class="stn" href="#/station/{c.from}">{name(c.from)}</a> to <b><a class="stn" href="#/station/{c.to}">{name(c.to)}</a></b>{#if c.via}, first drop at
							<a class="stn" href="#/station/{c.via}">{name(c.via)}</a>{/if}.
						<span class="muted">{CARGO[c.kind].label}{c.clock ? '' : `, full pay within ${win} min`}.</span>
					</p>
					{#if c.clock}
						<dl class="stakes">
							<div><dt>In {win} min</dt><dd class="num">${payOf(c)}</dd></div>
							<div class="late"><dt>After</dt><dd class="num">${latePay(payOf(c))}</dd></div>
						</dl>
					{/if}
					{#if allowed}<p class="small">Includes {allowed.minutes} extra minutes for {allowanceWhy({ net: network.net! }, allowed, Date.now())}.</p>{/if}
					{#if opts[choice]}
						{@const spare = Math.round(win - opts[choice].minutes)}
						<div class="spare-bar" role="img" aria-label={spare >= 0 ? `${spare} min to spare` : `${-spare} min over`}><span class:tight={spare < 5} style:width="{Math.min(100, (opts[choice].minutes / win) * 100)}%"></span></div>
						{#if shut(c)}
							<dl class="catch small">
								{#if c.hours}<div><dt>Hours</dt><dd>{hoursWords(c.hours)}</dd></div>{/if}
								<div class="last"><dt>Now</dt><dd><b>{shut(c)}</b></dd></div>
							</dl>
						{:else if classRates()}<p class="small num">{arrivesOf(opts[choice], c, win)}</p>{/if}
						{#if !shut(c) && (catches || lastCall)}
							<dl class="catch small">
								{#if catches}
									<div>
										<dt>Catches</dt>
										<dd><Chip id={catches.routeId} link={false} /> {catches.about ? 'about ' : ''}<b class="num">{clockIn(catches.dep, city.timezone)}</b>{catches.takeBy && catches.takeBy > catches.dep ? ', held' : ''} from {name(catches.from)}</dd>
									</div>
									{#if catches.takeBy && !(lastCall && lastCall <= catches.takeBy)}<div><dt>Take by</dt><dd><b class="num">{clockIn(catches.takeBy, city.timezone)}</b></dd></div>{/if}
								{/if}
								{#if lastCall}<div class="last"><dt>Last call tonight</dt><dd><b class="num">{clockIn(lastCall, city.timezone)}</b></dd></div>{/if}
							</dl>
						{/if}
					{/if}
					{#if client}<p class="small muted">For {client.name}, {client.trade}. {trustWords(trust)}.</p>{/if}
					{#if c.event && c.event.type !== 'season'}<p class="small">Live job: {c.event.reason}.</p>{/if}
					{#if c.branch}<p class="small">Posted by your {name(c.branch)} branch{c.id.includes(':canvass:') ? ': a station you’ve never served' : ''}.</p>{/if}
					{#if c.hours && !shut(c)}<p class="small">Can only start from {hoursWords(c.hours)}.</p>{/if}
					{#if c.kind === 'heavy'}<p class="small">Needs working elevators where it loads and changes.</p>{/if}
					{#if probationOf(s, city.id, c.kind)}
						{@const p = probationOf(s, city.id, c.kind)!}
						<p class="small">On probation: one at a time · {p[0]} of {PROBATION_DAYS} good days.{probationBusy(c.kind) ? ` One is on its way already.` : ''}</p>
					{/if}

					{#if c.needs && here[c.needs.upgrade] < c.needs.level}
						<p class="small">Needs {UPGRADES[c.needs.upgrade].name.toLowerCase()} at level {c.needs.level}.</p>
					{/if}
					{#if opts.length === 0}
						<!-- The planner's words still name the old Company tab: Wagons are in their own room now. -->
						<p class="no-way">{why?.text.replace('in the Company tab', 'in the Wagon yard') || 'No way through right now. A line may be suspended or an elevator out.'}</p>
						{#if why?.blocked?.tag === 'Needs Wagons'}<a class="btn small" href={roomHref('wagons')}>Wagon yard</a>{/if}
						{#if why?.option}
							<h3 class="small muted would">The way it would go</h3>
							<RouteLadder legs={why.option.legs} blocked={why.blocked} drop={c.via} />
						{/if}
					{:else}
						<fieldset>
							<legend class="small muted">Choose how it travels</legend>
							{#each opts as o, i (i)}
								{@const flag = tradeoffWords(o, windowOn(c, o) + (allowed?.minutes ?? 0))}
								{@const miss = missOf(o, c)}
								<label class="opt">
									<input type="radio" name="opt-{c.id}" value={i} bind:group={choice} />
									<span class="legs">
										{#each o.legs as l, j (j)}
											{#if l.routeId === WALK}<span class="cart small">{l.shuttle ? 'shuttle' : 'cart'}</span>{:else}<Chip id={l.routeId} link={false} text={sharedChip(l)} />{/if}
										{/each}
									</span>
									<span class="num">~{o.minutes} min</span>
									<span class="num">${o.tariff}</span>
									<span class="small meta">
										<b>{o.label}</b>
										<span class="gauge r{miss.level}" role="img" aria-label={miss.text}
											><span class="track"><span style:width="{Math.max(4, Math.min(100, miss.pct))}%"></span></span><em class="num">{miss.pct < 3 ? 'safe' : `${Math.min(99, miss.pct)}% late`}</em></span
										>
										{#if (o.trainloads ?? 1) > 1}
											<span class="trains" role="img" aria-label="{o.trainloads} trains"
												>{#each Array(Math.min(6, o.trainloads ?? 1)) as _, i (i)}<i></i>{/each}<em class="num">{o.trainloads} trains</em></span
												>
										{/if}
										{#if classRates() && o.service === 'economy'}<span>skips trains over {ECONOMY_CROWD.pct}% full</span>{:else if classRates() && o.service === 'priority'}<span>boards packed trains, quick changes</span>{/if}
										{#if o.surcharge}<span class="num">${o.surcharge} back if {classRates() ? 'new trouble makes it late' : 'late'}</span>{/if}
										{#if flag === 'Too slow for full pay'}<span class="bad">too slow</span>{:else if flag}<span class="good">early bonus</span>{/if}
										{#if o.lastCall && allowed?.night}
											<span class="good">first train</span>
										{:else if o.lastCall}
											<span class={o.lastCall.status === 'miss' ? 'bad' : 'warnish'}
												>{o.lastCall.status === 'miss' ? 'misses last train' : lastTrainWords(o)}</span
											>
										{/if}
									</span>
								</label>
							{/each}
						</fieldset>
						{#if opts[choice]}
							<RouteLadder legs={opts[choice].legs} drop={c.via} />
						{/if}
						<button class="btn primary" data-point={guide.at('take')} onclick={() => take(c)} disabled={!!shut(c) || !opts[choice] || s.cash < opts[choice].tariff || probationBusy(c.kind)}>
							{shut(c) ?? `Take it for $${opts[choice]?.tariff ?? 0} ${classRates() ? 'class rate' : 'tariff'}`}
						</button>
					{/if}
				</div>
			{/if}
		</Sheet>
		{#if tookNote}
			<div class="took" role="status">
				<span>{tookNote.text}</span>
				<button class="btn small" data-point={guide.at('follow')} onclick={() => ((tookNote = null), goto(ON_THE_WAY))}>Follow it</button>
			</div>
		{/if}
	</section>
	{#if beside}
		<div class="board-map">
			<RailMap
				height="calc(100dvh - var(--mast-h, 60px) - var(--nav-h) - 80px)"
				{marks}
				route={mapRoute}
				focus={mapFocus}
				alone={!!openContract}
				onstation={(id) => goto(`#/station/${id}`)}
				quiet
				withCommuter
				withBoats={modesFor(city, tier).includes('ferry')}
			/>
		</div>
	{/if}
	</div>
{/if}

{#snippet jobRow(c: Contract)}
	{@const pay = payOf(c)}
	{@const tag = tagOf(c)}
	<CargoIcon kind={c.kind} />
	<span class="what">
		<span class="title">{c.crates} {c.goods}</span>
		{#if tag}<span class="stamp">{tag}</span>{/if}
		<span class="ends small">{name(c.from)} to {name(c.to)}</span>
		{#if c.booking}
			{@const b = s?.bookings?.find((x) => x.offer.id === c.booking)}
			{#if b}
				<span class="pips" aria-hidden="true">
					{#each Array(b.offer.loads) as _, i (i)}<span class:done={i < b.done} class:riding={i >= b.done && i < b.taken}></span>{/each}
				</span>
			{/if}
		{:else if c.open}
			<span class="countdown" aria-hidden="true"
				><span style:width="{Math.max(0, Math.min(100, ((c.open[1] - now) / (c.open[1] - c.open[0])) * 100))}%"></span></span
			>
		{:else}
			<span class="dashes" aria-hidden="true">
				{#each linesOf(c) as r, i (i)}<span style:background={routeById(network.net!, r)?.color ?? 'var(--ink)'}></span>{/each}
			</span>
		{/if}
	</span>
	<span class="money">
		<b class="num">${pay}</b>
		{#if c.booking}
			{@const b = s?.bookings?.find((x) => x.offer.id === c.booking)}
			{#if b}<span class="small muted">+${b.offer.bonus} at the end</span>{/if}
		{:else if c.clock}
			<span class="small late num">${latePay(pay)} if late</span>
		{:else}
			{@const rate = rateOf(c)}
			{#if rate !== null}<span class="small muted num">{rate < 0 ? '−' : ''}${Math.abs(rate).toFixed(2)} a min</span>{/if}
		{/if}
	</span>
{/snippet}

<style>
	/* ---- the counter's own: objectives as chips, three views, the board beside its map on a wide screen ---- */
	.jobs-screen {
		padding-top: 10px;
	}
	.obj-head {
		margin: 2px 0 6px;
		font-size: 0.85rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-2);
	}
	.obj-chips {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin: 0 0 12px;
		padding: 0;
	}
	.obj {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-height: 44px;
		padding: 5px 10px;
		border: 2px solid var(--ink);
		border-radius: 0;
		background: var(--room);
		color: var(--ink);
		font: inherit;
		line-height: 1.2;
		text-align: left;
		cursor: pointer;
	}
	.obj b {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1rem;
	}
	span.obj {
		cursor: auto;
		border-style: dashed;
		background: transparent;
	}
	span.obj.met {
		border-style: solid;
		border-color: var(--signal);
		color: var(--signal);
	}
	.obj[aria-pressed='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.views {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		margin-bottom: 12px;
		border: 2px solid var(--ink);
		border-radius: 3px;
		overflow: hidden;
	}
	.views button {
		min-height: 44px;
		padding: 4px;
		border: 0;
		background: transparent;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		cursor: pointer;
	}
	.views button + button {
		border-left: 1px solid var(--ink);
	}
	.views button[aria-selected='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.filtering {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		margin: 0 0 10px;
		color: var(--caution);
	}
	.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		align-items: start;
	}
	.board-map {
		position: sticky;
		top: 64px;
		margin: 12px 16px 0 0;
		border: 2px solid var(--ink);
	}
	.pad {
		padding: 16px;
	}
	.head {
		padding-bottom: 8px;
	}
	.ledger {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		border-top: 2px solid var(--ink);
		border-bottom: 2px solid var(--ink);
		margin: 8px 0 10px;
	}
	.ledger div {
		display: flex;
		flex-direction: column;
		padding: 8px 10px;
		min-width: 0;
	}
	.ledger div + div {
		border-left: 1px solid var(--rule);
	}
	.cond {
		margin: 4px 0;
		padding: 4px 8px;
		border-left: 3px solid var(--brass);
		background: var(--paper-2);
	}
	.notice {
		margin: 8px 0 12px;
		padding: 10px 12px;
		border: 2px solid var(--ink);
		border-radius: 3px;
		background: var(--paper-2);
	}
	.notice p {
		margin: 0 0 8px;
	}
	.count {
		display: inline-block;
		margin-left: 6px;
		padding: 0 0.35em;
		line-height: 1.4;
		text-align: center;
		min-width: 1.4em;
		border-radius: 0.7em;
		background: var(--brass);
		/* Darker than --slate by day, where slate on brass is 3.2:1. */
		color: #121a1c;
		font-size: 0.85rem;
	}
	.filter {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	/* Lists with a cargo stamp at the start of each line. */
	.locked li {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	/* ---- the job list ---- */
	.took {
		position: fixed;
		left: 50%;
		bottom: calc(var(--nav-h) + 14px + env(safe-area-inset-bottom));
		z-index: 30;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 12px;
		width: max-content;
		max-width: min(92vw, 460px);
		padding: 10px 12px 10px 14px;
		background: var(--slate);
		color: var(--lamp);
		border-left: 4px solid var(--signal);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.3);
	}
	.took .btn {
		flex: none;
	}
	.sorter {
		display: flex;
		gap: 10px;
		margin: 4px 0 10px;
	}
	.sorter label {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.sorter select {
		width: 100%;
		font: inherit;
		padding: 8px 10px;
		border: 2px solid var(--ink);
		background: var(--paper);
		color: var(--ink);
		border-radius: 0;
	}
	.near {
		margin-bottom: 10px;
	}
	.jobs {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.job {
		border: 2px solid var(--ink);
		background: var(--paper);
	}
	.job .row,
	.sheet-job {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		width: 100%;
		padding: 10px 12px;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	/* The job's own row heads its sheet, as it reads in the list. */
	.sheet-job {
		padding: 0;
		cursor: auto;
	}
	.sheet-map {
		margin: 0 -16px 10px;
		/* The map's layers stay under the sheet's header. */
		position: relative;
		z-index: 0;
		isolation: isolate;
	}
	.job .row:focus-visible {
		outline: 3px solid var(--brass);
		outline-offset: -3px;
	}
	.what {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.what .title {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.1rem;
		line-height: 1.15;
	}
	.what .ends {
		color: var(--ink-2);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* A rubber-stamp tag for special work: the job's own ink, a box, a slight tilt. */
	.stamp {
		align-self: flex-start;
		margin: 2px 0 1px;
		padding: 0 6px;
		border: 1.5px solid currentColor;
		font-size: 0.72rem;
		font-weight: 700;
		letter-spacing: 0.02em;
		transform: rotate(-1.5deg);
		color: var(--ink-2);
	}
	.dashes {
		display: flex;
		gap: 3px;
		margin-top: 5px;
	}
	.dashes span {
		width: 20px;
		height: 4px;
	}
	.pips {
		display: flex;
		gap: 3px;
		margin-top: 5px;
	}
	.pips span {
		flex: 1;
		max-width: 20px;
		height: 7px;
		border: 1.5px solid var(--signal);
	}
	.pips span.riding {
		background: color-mix(in srgb, var(--signal) 35%, transparent);
	}
	.pips span.done {
		background: var(--signal);
	}
	.countdown {
		display: block;
		height: 5px;
		margin-top: 6px;
		background: color-mix(in srgb, var(--brass) 20%, transparent);
	}
	.countdown span {
		display: block;
		height: 100%;
		background: var(--brass);
	}
	.money {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		text-align: right;
	}
	.money b {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.35rem;
		line-height: 1.1;
	}
	/* Special work, each in its own frame. */
	.job.rescue {
		border-color: var(--oxblood);
		border-left-width: 8px;
	}
	.job.rescue .stamp {
		color: var(--oxblood);
	}
	.job.rush {
		border-color: var(--brass);
		border-width: 3px;
	}
	.job.rush .stamp {
		/* Deepened toward the ink so the small stamp reads on the tinted ticket, in either theme. */
		color: color-mix(in srgb, var(--caution) 70%, var(--ink));
	}
	/* Against the clock: a dial's ticks down the edge. */
	.job.clock {
		border-color: var(--ink);
		padding-left: 10px;
		background:
			repeating-linear-gradient(to bottom, var(--ink) 0 2px, transparent 2px 8px) left / 6px 100% no-repeat,
			var(--paper);
	}
	.job.clock .stamp {
		color: var(--oxblood);
	}
	.late {
		color: var(--oxblood);
	}
	.stakes {
		display: grid;
		grid-template-columns: 3fr 1fr;
		margin: 8px 0;
		border: 2px solid var(--ink);
	}
	.stakes div {
		padding: 4px 10px;
	}
	.stakes .late {
		border-left: 2px solid var(--ink);
		background: color-mix(in srgb, var(--oxblood) 12%, transparent);
	}
	.stakes dt {
		font-size: 0.85rem;
	}
	.stakes dd {
		margin: 0;
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.35rem;
		line-height: 1.1;
	}
	.job.booking {
		border-color: var(--signal);
		border-left: 8px double var(--signal);
	}
	.job.booking .stamp {
		color: var(--signal);
	}
	.job.season {
		border-color: var(--brass);
		background: color-mix(in srgb, var(--lamp) 12%, var(--paper));
	}
	.job.season .stamp {
		color: color-mix(in srgb, var(--below) 70%, var(--ink));
	}
	.job.live {
		border-color: var(--harbor);
		border-left-width: 8px;
	}
	.job.live .stamp {
		color: var(--harbor);
	}
	.job.branch {
		border-style: double;
		border-width: 4px;
	}
	/* The opened waybill: a perforation, then everything about the job. */
	.ticket {
		padding-top: 10px;
		border-top: 2px dashed var(--rule);
	}
	.ticket p {
		margin: 0 0 4px;
	}
	/* The waybill's spare-time bar (not the In transit rows' "min to spare" text, which is .spare). */
	/* The train it would catch, and the last moment to take it. */
	.catch {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
		margin: 0 0 10px;
		padding: 8px 10px;
		border-left: 4px solid var(--brass);
		background: var(--paper-2);
	}
	.catch dt {
		color: var(--ink-2);
	}
	.catch dd {
		margin: 0;
	}
	.catch .last dd {
		color: var(--oxblood);
	}
	.spare-bar {
		height: 7px;
		margin: 8px 0 2px;
		background: color-mix(in srgb, var(--ink) 12%, transparent);
	}
	.spare-bar span {
		display: block;
		height: 100%;
		background: var(--signal);
	}
	.spare-bar span.tight {
		background: var(--caution);
	}
	.medals {
		list-style: none;
		padding: 0;
		margin: 0 0 12px;
	}
	fieldset {
		border: 0;
		padding: 0;
		margin: 10px 0 6px;
	}
	.opt {
		display: grid;
		grid-template-columns: auto 1fr auto auto;
		align-items: center;
		gap: 4px 10px;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
		cursor: pointer;
	}
	.opt .meta {
		grid-column: 2 / -1;
		color: var(--ink-2);
	}
	.opt .meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 10px;
	}
	.gauge {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.gauge .track {
		width: 3.2em;
		height: 6px;
		border-radius: 3px;
		background: color-mix(in srgb, var(--ink) 14%, transparent);
		overflow: hidden;
	}
	.gauge .track span {
		display: block;
		height: 100%;
		background: currentColor;
	}
	.gauge em {
		font-style: normal;
		font-weight: 600;
	}
	.trains {
		display: inline-flex;
		gap: 2px;
	}
	.trains i {
		width: 7px;
		height: 10px;
		border-radius: 2px;
		background: var(--ink-2);
	}
	.meta .bad {
		color: var(--oxblood);
		font-weight: 600;
	}
	.meta .warnish {
		color: var(--caution);
	}
	.meta .good {
		color: var(--signal);
	}
	.legs {
		display: flex;
		gap: 3px;
		flex-wrap: wrap;
		align-items: center;
	}
	.cart {
		border: 1.5px dashed var(--ink-2);
		border-radius: 1em;
		padding: 0 6px;
	}
	.locked summary {
		cursor: pointer;
		color: var(--ink-2);
	}
	/* A small chevron: these rows open on a tap, and turn it when open. */
	.more {
		width: 7px;
		height: 7px;
		margin: 0 4px 0 auto;
		border-right: 1.5px solid var(--ink-2);
		border-bottom: 1.5px solid var(--ink-2);
		transform: rotate(45deg);
		flex: none;
		transition: transform 0.15s;
	}
	@media (prefers-reduced-motion: reduce) {
		.more {
			transition: none;
		}
	}
	.needs {
		display: grid;
		gap: 4px;
		margin-top: 6px;
	}
	.need {
		display: grid;
		grid-template-columns: 7.5em minmax(0, 1fr) auto;
		align-items: center;
		gap: 8px;
	}
	.pips {
		display: inline-flex;
		gap: 3px;
		margin-left: 4px;
	}
	.pips span {
		width: 9px;
		height: 9px;
		border: 1.5px solid var(--ink);
	}
	.upgrade {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: 10px 0;
		border-bottom: 1px solid var(--rule);
	}
	select {
		padding: 6px;
		border: 2px solid var(--ink);
		background: var(--paper);
	}
	.row {
		display: block;
		margin-top: 10px;
	}
	.done {
		list-style: none;
		padding-left: 0;
	}
	.objectives {
		list-style: none;
		padding: 0;
	}
	.key {
		list-style: none;
		margin: 10px 0 0;
		display: flex;
		flex-wrap: wrap;
		gap: 6px 16px;
	}
	.booking {
		margin: 0 0 12px;
		padding: 10px 14px;
		border: 1px solid var(--rule);
		border-left: 6px solid var(--ink);
	}
	.booking.held {
		border-left-color: var(--signal);
	}
	.booking p {
		margin: 0 0 6px;
	}
	.b-head {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
	}
	.b-what {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.b-what b {
		font-family: var(--display);
		font-size: 1.05rem;
	}
	.b-money {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
	}
	.b-money b {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.2rem;
		color: var(--signal);
	}
	.b-for {
		margin: 0 0 6px;
	}
	.loads {
		display: flex;
		gap: 4px;
		margin: 4px 0 6px;
	}
	.loads span {
		flex: 1;
		height: 10px;
		border: 1px solid var(--ink);
	}
	.loads span.riding {
		background: color-mix(in srgb, var(--signal) 35%, transparent);
	}
	.loads span.done {
		background: var(--signal);
	}
	.bookings-head {
		margin-top: 0.6em;
	}
	.season {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 12px;
		margin: 0 0 12px;
		padding: 8px 12px;
		border: 2px solid var(--brass);
		border-left-width: 6px;
		background: color-mix(in srgb, var(--lamp) 35%, transparent);
	}
	.would {
		margin: 12px 0 0;
		font-family: var(--body);
		font-weight: 400;
	}
	.no-way {
		margin: 10px 0 4px;
		padding: 8px 12px;
		border-left: 3px solid var(--caution);
		background: color-mix(in srgb, var(--caution) 10%, transparent);
	}
</style>
