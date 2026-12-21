<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { scroller, scrollPageTo } from '#lib/scroller.ts';
	import { clockWords } from '#lib/feed.ts';
	import Chip from '#lib/components/Chip.svelte';
	import RailMap, { type Mark } from '#lib/components/RailMap.svelte';
	import type { Leg } from '#lib/game/routing.ts';
	import { live } from '#lib/live.svelte.ts';
	import { network, routeById } from '#lib/network.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import ShipmentCard from '#lib/game/ui/ShipmentCard.svelte';
	import MarginChart from '#lib/game/ui/MarginChart.svelte';
	import TripStory from '#lib/game/ui/TripStory.svelte';
	import Sheet from '#lib/game/ui/Sheet.svelte';
	import RouteLadder from '#lib/components/RouteLadder.svelte';
	import StationPicker from '#lib/components/StationPicker.svelte';
	import MessengerDesk from '#lib/game/ui/MessengerDesk.svelte';
	import { cargoTitle } from '#lib/game/engine/messenger.ts';
	import CargoIcon from '#lib/game/ui/CargoIcon.svelte';
	import type { CargoKind } from '#lib/game/meta.ts';
	import type { Shipment } from '#lib/game/engine/types.ts';
	import {
		basePay,
		CARGO,
		linesFor,
		milestoneStats,
		mailSlots,
		MAIL_SIGNING_FEE,
		objectiveMet,
		objectivesFor,
		progressOf,
		slots,
		UPGRADES,
		type Contract,
		CAREER,
		careerProfit,
		careerRank,
		perks,
		type RouteOption,
		type NoRoute,
		type Rules,
		type UpgradeKey,
		whereIs,
		allowanceWhy,
		windowFor,
		atCity,
		companyWide,
		levelsIn,
		lineIn,
		shopFor,
		NO_UPGRADES,
		OFFICE_PRICE,
		missChanceOf,
		tripsOf,
		classRates,
		ECONOMY_CROWD,
		ECONOMY_CUTOFF,
		branchesIn,
		branchRents,
		totalRent,
		type Allowance,
		goodDays,
		logbookFor,
		probationOf,
		PROBATION_DAYS,
		storyLines,
		type StoryLine
	} from '#lib/game/engine.ts';
	import { chanceWords, quantile } from '#lib/game/delays.ts';
	import { clockWords as clockIn } from '#lib/game/engine/clock.ts';
	import { serverNow } from '#lib/dispatcher.svelte.ts';
	import PasskeyNudge from '#lib/components/PasskeyNudge.svelte';
	import { bostonClock, CITIES, clientById, featureTier, homeOf, kindTier, lineModesFor, modesFor, tierIn, trustBonus, unlocked, upgradeTier, levelTier } from '#lib/game/meta.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import { goToCity } from '#lib/goto.ts';
	import { nextSeason, seasonsOn } from '#lib/game/seasons.ts';
	import { bookingJobs, bookingUsed } from '#lib/game/contracts.ts';
	import { bookingSlots } from '#lib/game/engine/bookings.ts';
	import { jump } from '#lib/jump.svelte.ts';
	import { legRouteIds, plan, tradeoffWords, WALK, type RouteOption as Way } from '#lib/game/routing.ts';
	import { haversineKm } from '#lib/geo.ts';
	import { BRANCH_PAY, branchTier, branchCost, medalReward, MILESTONES, officeCost } from '#lib/game/company.ts';

	type Tab = 'transit' | 'contracts' | 'company' | 'ledger';
	let tab = $state<Tab>('contracts');

	const net = $derived(network.net!);
	const s = $derived(game.state);
	const name = (id: string) => net.stations[id]?.name ?? id;
	// Shipments ride in their own city: the office shows the city on screen's, and says where the rest are.
	const cityOf = (x: { city?: string }) => x.city ?? s?.city ?? 'boston';
	const activeAll = $derived(s?.shipments.filter((x) => x.status === 'active') ?? []);
	const active = $derived(activeAll.filter((x) => cityOf(x) === view.id));
	const elsewhere = $derived(
		Object.entries(
			activeAll
				.filter((x) => cityOf(x) !== view.id)
				.reduce<Record<string, number>>((m, x) => ((m[cityOf(x)] = (m[cityOf(x)] ?? 0) + 1), m), {})
		)
	);
	const done = $derived(s?.shipments.filter((x) => x.status === 'delivered' && cityOf(x) === view.id).slice(0, 6) ?? []);
	// Each city's depot holds its own work, as the engine counts it (the player's own messenger job takes no place).
	const boardJobs = $derived(active.filter((x) => x.contract.kind !== 'mail' && !x.carry).length);
	// Stations closed right now (some for good): jobs starting or ending there can't be done, so they're not shown.
	const closed = $derived(
		new Set(live.alerts.filter((a) => (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') && a.lifecycle !== 'UPCOMING').flatMap((a) => a.stops))
	);
	const loads = $derived(s && game.day ? bookingJobs(s, view.id, game.day) : []);
	const available = $derived(
		[...(game.starter && !s?.ledger.length ? [game.starter] : []), ...loads, ...game.rescues, ...game.rush, ...game.live, ...game.branchJobs, ...game.board].filter(
			(c) => !s?.taken.includes(c.id) && !closed.has(c.from) && !closed.has(c.to)
		)
	);
	// The city on screen: its charter ladder, jobs, branches, clients and objectives.
	const city = $derived(view.pack);
	// Whether the company has an office here (its home city always counts), and the charter it holds here.
	const office = $derived(!s || tierIn(s, city) >= 0);
	const tier = $derived(s ? Math.max(0, tierIn(s, city)) : 0);
	// The company's improvement levels in the city on screen: its own there, with the company-wide ones.
	const here = $derived(s ? levelsIn(s, city) : NO_UPGRADES);
	// The home city: Dispatcher rules, mail routes, the Telegraph office and Insurance belong to the whole company and follow its ladder.
	const home = $derived(homeOf(s ?? {}));
	const homeTier = $derived(s ? tierIn(s, home) : 0);
	const others = $derived(Object.values(CITIES).filter((c) => c.id !== home.id));
	const officesOpen = $derived(unlocked(home, homeTier, 'offices'));
	const nextOffice = $derived(s ? officeCost(Object.keys(s.offices).length) : 0);
	let at = $state<string | null>(null);
	// The contracts tab lists every job; the station filter belongs to the map on the other tabs.
	const shown = $derived(available);
	const openable = $derived(office ? shown.filter((c) => kindTier(city, c.kind) <= tier) : []);
	const locked = $derived(office ? shown.filter((c) => kindTier(city, c.kind) > tier) : shown);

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
	const remembered = <T extends string>(key: string, fallback: T, ok: readonly T[]): T => {
		try {
			const v = localStorage.getItem(key) as T | null;
			return v && ok.includes(v) ? v : fallback;
		} catch {
			return fallback;
		}
	};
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
	const special = (c: Contract) => !!(c.rescue || c.open || c.booking || c.event || c.branch || c.consignment);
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
	const tripMemo = new Map<string, { minutes: number; tariff: number } | null>();
	function rateOf(c: Contract): number | null {
		const key = `${c.id}|${network.net?.fetchedAt ?? 0}|${live.alerts.map((a) => a.id).join(',')}|${city.id}|${here.porters}|${s?.charters.join(',')}`;
		let trip = tripMemo.get(key);
		if (trip === undefined) {
			if (tripMemo.size > 400) tripMemo.clear();
			trip = game.quickTrip(c);
			tripMemo.set(key, trip);
		}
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
	function canTakeNow(c: Contract): boolean {
		if (!s) return false;
		const { hour } = bostonClock(now);
		if (c.hours && (hour < c.hours[0] || hour >= c.hours[1])) return false;
		if (c.open && (now < c.open[0] || now > c.open[1])) return false;
		if (c.needs && here[c.needs.upgrade] < c.needs.level) return false;
		return boardJobs < slots(here.depot) + (extra?.depot ?? 0);
	}
	const listed = $derived.by(() => {
		let list = openable;
		if (showOnly === 'special') list = list.filter(special);
		else if (showOnly === 'direct') list = list.filter((c) => new Set(linesOf(c)).size <= 1);
		else if (showOnly === 'now') list = list.filter(canTakeNow);
		const st = sortBy === 'near' && nearTo ? network.net?.stations[nearTo] : undefined;
		const km = (id: string) => (st && network.net?.stations[id] ? haversineKm(st.lat, st.lon, network.net.stations[id].lat, network.net.stations[id].lon) : 0);
		const key = (c: Contract): number =>
			sortBy === 'rate' ? -(rateOf(c) ?? -1e9) : sortBy === 'soon' ? closesAt(c) : sortBy === 'near' && st ? km(c.from) : -payOf(c);
		return [...list].sort((a, b) => key(a) - key(b));
	});
	const jobStations = $derived([...new Set(openable.flatMap((c) => [c.from, c.to]))].sort((a, b) => name(a).localeCompare(name(b))));
	const pickerLines = $derived(
		(network.net?.routes ?? []).filter((r) => r.mode !== 'bus').map((r) => ({ id: r.id, name: r.name, color: r.color, short: r.short }))
	);
	function tagOf(c: Contract): string | null {
		if (c.rescue) return 'Rescue';
		if (c.open) return `Rush, until ${clockWords(c.open[1])}`;
		if (c.booking) {
			const b = s?.bookings?.find((x) => x.offer.id === c.booking);
			return `Load ${Number(c.id.split('#load')[1])} of ${b?.offer.loads ?? '?'}`;
		}
		if (c.event?.type === 'season') return c.event.reason;
		if (c.event) return 'Live job';
		if (c.branch) return 'Your branch';
		if (c.consignment) return 'Big consignment';
		return null;
	}
	const frameOf = (c: Contract) =>
		c.rescue ? 'rescue' : c.open ? 'rush' : c.booking ? 'booking' : c.event?.type === 'season' ? 'season' : c.event ? 'live' : c.branch ? 'branch' : '';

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
	/** The office's own tabs swap with the same short fade as pages, keeping the section in view. */
	function switchTab(t: Tab) {
		if (t === tab) return;
		const keep = async () => {
			tab = t;
			await tick();
		};
		const vt = (document as Document & { startViewTransition?: (cb: () => Promise<void>) => unknown }).startViewTransition;
		if (!vt || matchMedia('(prefers-reduced-motion: reduce)').matches) keep();
		else vt.call(document, keep);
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

	// ---- the map: only what matters right now ----
	let follow = $state<{ vehicle?: string; station?: string } | null>(null);
	const marks = $derived.by(() => {
		const m: Mark[] = [];
		if (tab === 'company') {
			for (const b of s?.branches ?? []) m.push({ station: b.station, kind: 'branch' });
			if (at) m.push({ station: at, kind: 'here' });
			return m;
		}
		if (tab === 'contracts' && openContract) {
			m.push({ station: openContract.from, kind: 'origin' }, { station: openContract.to, kind: 'dest' });
			if (openContract.via) m.push({ station: openContract.via, kind: 'here' });
			return m;
		}
		if (tab === 'contracts') for (const c of openable) m.push({ station: c.from, kind: 'origin' });
		for (const b of s?.branches ?? []) m.push({ station: b.station, kind: 'branch' });
		for (const sh of active) {
			m.push({ station: sh.contract.from, kind: 'origin' }, { station: sh.contract.to, kind: 'dest' });
			for (const l of sh.lots) if (l.state === 'waiting' || l.state === 'handling') m.push({ station: l.at, kind: sh.stranded ? 'stranded' : 'cargo' });
		}
		return m;
	});
	// Each shipment's way across the map: the part still to ride in its line colours, the part behind it faint.
	const inTransitRoute = $derived.by(() => {
		const out: (Leg & { faded?: boolean })[] = [];
		const seen = new Set<string>();
		const push = (shId: string, l: Leg, faded: boolean) => {
			if (l.stops.length < 2) return;
			const key = `${shId}|${l.routeId}|${l.stops[0]}|${l.stops.at(-1)}|${faded}`;
			if (seen.has(key)) return;
			seen.add(key);
			out.push({ ...l, faded });
		};
		for (const sh of active)
			for (const lot of sh.lots)
				lot.legs.forEach((l, i) => {
					if (lot.state === 'delivered' || i < lot.leg) return push(sh.id, l, true);
					// The leg it is riding now: split at the train, faint behind it and bold ahead.
					const v = i === lot.leg && lot.state === 'riding' && lot.vehicleId ? live.vehicles[lot.vehicleId] : undefined;
					const k = v?.stop ? l.stops.indexOf(v.stop) : -1;
					if (k > 0) {
						push(sh.id, { ...l, stops: l.stops.slice(0, k + 1) }, true);
						push(sh.id, { ...l, stops: l.stops.slice(k) }, false);
					} else push(sh.id, l, false);
				});
		return out;
	});
	const anyWaiting = $derived(active.some((sh) => sh.lots.some((l) => l.state === 'waiting' || l.state === 'handling')));
	const mapRoute = $derived(
		tab === 'contracts' && openContract && opts[choice]
			? opts[choice].legs
			: tab === 'contracts' && openContract && why?.option
				? // The way it would go, with the part that stops it faded.
					why.option.legs.map((l, i) => ({ ...l, faded: why!.blocked?.legs.includes(i) }))
				: tab === 'transit'
					? inTransitRoute
					: []
	);
	const mapFocus = $derived(
		tab === 'transit' && active.length
			? [...new Set(inTransitRoute.flatMap((l) => l.stops))]
			: tab === 'contracts' && openContract
				? [...new Set([openContract.from, openContract.to, ...((opts[choice] ?? why?.option)?.legs.flatMap((l) => l.stops) ?? [])])]
				: []
	);
	const cargo = $derived(
		active.flatMap((sh) =>
			sh.lots.filter((l) => l.state === 'riding' && l.vehicleId && l.vehicleId !== 'cart').map((l) => ({ vehicle: l.vehicleId!, label: `${l.crates} ${sh.contract.goods}` }))
		)
	);	const anyAboard = $derived(cargo.length > 0);

	// In transit: a short list; a tap opens the full waybill with the real lines it rides.
	const projections = $derived.by(() => {
		void now;
		void live.updatedAt;
		return new Map(active.map((sh) => [sh.id, game.projection(sh)]));
	});
	/** Where the goods are now, in a few words, for the in-transit list. */
	function whereWords(sh: (typeof active)[number]) {
		void now;
		if (sh.carry?.stage === 'pickup') return `Pick it up at ${name(sh.contract.from)}`;
		if (sh.carry && !sh.lots.some((l) => l.vehicleId && l.vehicleId !== 'messenger')) return 'With you';
		const lot = sh.lots.find((l) => l.state !== 'delivered');
		if (!lot) return `Delivered to ${name(sh.contract.to)}`;
		if (lot.state === 'waiting' || lot.state === 'handling') return `Waiting at ${name(lot.at)}`;
		const w = whereIs(net, sh, lot, live.vehicles, now);
		return w.next ? `Next stop ${w.next}` : 'On a cart';
	}
	/** How long until it is delivered, in a few words. */
	function toGoWords(sh: (typeof active)[number]) {
		if (sh.carry && !projections.get(sh.id)) {
			if (sh.carry.stage === 'pickup') return `${Math.max(0, Math.round((sh.carry.deadline - now) / 60_000))} min to pick up`;
			const left = Math.round(sh.window - (now - (sh.carry.startedAt ?? sh.acceptedAt)) / 60_000);
			return left >= 0 ? `${left} min left` : `${-left} min over`;
		}
		const p = projections.get(sh.id);
		if (!p) return '';
		if (p.status === 'night') return 'Moves in the morning';
		if (p.status === 'stranded') return 'Held up';
		if (p.highMin <= 1) return 'Arriving';
		return p.lowMin === p.highMin || p.highMin - p.lowMin <= 2 ? `${Math.max(1, p.etaMin)} min to go` : `${p.lowMin} to ${p.highMin} min to go`;
	}
	function spareWords(sh: (typeof active)[number]) {
		const p = projections.get(sh.id);
		if (!p) return '';
		if (p.status === 'stranded') return 'Held';
		if (p.status === 'night') return 'Overnight';
		return p.spareMin >= 0 ? `${p.spareMin} min to spare` : `${-p.spareMin} min over`;
	}
	let openId = $state<string | null>(null);
	const opened = $derived(active.find((x) => x.id === openId) ?? null);
	// The card keeps the last shipment while the sheet closes: a check-in that delivers it drops it from `active`, and the card's
	// own deriveds run once more before the {#if} takes it down (that read a null and broke the page).
	let lastOpened: Shipment | null = null;
	const cardSh = $derived.by(() => (opened ? (lastOpened = opened) : lastOpened));
	// The legs of the lot still travelling (or the last one delivered), each a stretch of its real line.
	const openedLot = $derived(opened ? (opened.lots.find((l) => l.state !== 'delivered') ?? opened.lots[0]) : null);
	// The trip's story so far, station by station, for the marks on the route.
	const openedMarks = $derived.by(() => {
		const m: Record<string, StoryLine[]> = {};
		if (opened) for (const l of storyLines(net, opened)) if (l.code !== 'k') (m[l.station] ??= []).push(l);
		return m;
	});
	/** A finished shipment's story told again, in a sheet opened from Recently delivered or the telegraph. */
	let storyId = $state<string | null>(null);
	const storyOf = $derived(storyId ? (s?.shipments.find((x) => x.id === storyId) ?? null) : null);
	let lastStory: Shipment | null = null;
	const storySh = $derived.by(() => (storyOf ? (lastStory = storyOf) : lastStory));
	/** A delivery the telegraph reports, still kept, in the city on screen: its story can be told again. */
	const replayable = (id: string | undefined) => (id ? s?.shipments.find((x) => x.id === id && x.status === 'delivered' && cityOf(x) === view.id && !!x.story?.length) : undefined);
	let ledgerEl = $state<HTMLElement>();
	let pinned = $state(false);
	$effect(() => {
		if (!ledgerEl) return;
		const io = new IntersectionObserver(([e]) => (pinned = !e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)), { root: scroller() });
		io.observe(ledgerEl);
		return () => io.disconnect();
	});
	// With work on the move, the office opens on it; once, so a tab the player picks stays picked.
	let landed = false;
	$effect(() => {
		if (landed || !s) return;
		landed = true;
		if (active.length && tab === 'contracts') tab = 'transit';
	});
	// Another page (a car's waybill) asked for one of these jobs: show it in transit.
	$effect(() => {
		const want = jump.job;
		if (!want || !active.some((x) => x.id === want)) return;
		jump.job = null;
		tab = 'transit';
		openId = want;
	});
	// A station's page asked to open a branch there: the company tab, with that station picked.
	$effect(() => {
		const want = jump.branch;
		if (!want || !s) return;
		jump.branch = null;
		switchTab('company');
		at = want;
		// The button to open it sits with the branch offices, below the map.
		setTimeout(() => document.getElementById('branches')?.scrollIntoView({ block: 'start' }), 250);
	});

	// RailMap's newest props (quiet, withCommuter, follow, cargo) are passed through here.
	function showOnMap(f: { vehicle?: string; station?: string }) {
		follow = f;
		scrollPageTo(0, 'smooth');
	}

	let now = $state(Date.now());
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
	/** The chance this way misses full pay with `spare` minutes in hand, from how the lines really run (the engine's gauge, which the "Safest" tag follows too). */
	function chanceOf(o: Way, spare: number, c?: Contract): number {
		return missChanceOf(s && atCity(s, city), serverNow(), o, spare, live.alerts, c?.crates, city.timezone);
	}
	const objectives = $derived(s && office ? objectivesFor(city, game.day, tier).map((o) => ({ ...o, met: objectiveMet(s, o.id, game.day, city.id) })) : []);
	const week = $derived.by(() => {
		void s?.ledger.length;
		return game.weekProfit();
	});
	const seasons = $derived(game.day ? seasonsOn(city.id, game.day) : []);
	// Long contracts: the ones held here, this week's on offer, and the loads ready to take.
	const heldHere = $derived((s?.bookings ?? []).filter((b) => b.offer.city === city.id));
	const bookingRoom = $derived(s ? (s.bookings?.length ?? 0) < bookingSlots(unlocked(home, homeTier, 'rules')) : false);
	// Offers held now, or finished or lapsed this week, aren't offered again.
	const bookingOffered = $derived(game.bookingOffers.filter((o) => !s || !bookingUsed(s, o.id)));
	const clientName = (id: string | undefined) => (id ? clientById(city, id)?.name : undefined);
	const upcoming = $derived(game.day ? nextSeason(city.id, game.day) : null);
	const lifetime = $derived.by(() => {
		void s?.ledger.length;
		return s ? careerProfit(s) : 0;
	});
	const career = $derived(careerRank(lifetime));
	const extra = $derived(s ? perks(s) : null);
	const prog = $derived(s ? progressOf(s, city.id) : null);
	const nextTier = $derived(city.ladder[tier + 1]);
	const good = $derived(s ? goodDays(s, city.id) : 0);
	/** A kind on probation already has a job on its way in this city: no second one yet. */
	const probationBusy = (k: CargoKind) =>
		!!s && !!probationOf(s, city.id, k) && s.shipments.some((x) => x.status === 'active' && !x.carry && x.contract.kind === k && (x.city ?? s!.city) === city.id);
	const needWords: Record<string, string> = {
		deliveries: 'deliveries',
		onTime: 'on time',
		repTotal: 'reputation points',
		lines: 'lines used',
		mailRuns: 'mail runs',
		rescues: 'rescue jobs',
		medals: 'line medals'
	};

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

	const allUpgrades = Object.keys(UPGRADES) as UpgradeKey[];

	// ---- the long game ----
	const medalRows = $derived.by(() => {
		if (!s) return [];
		const served = new Set(s.served);
		const won = new Map(s.medals.map((m) => [m.routeId, m.t]));
		return linesFor(net).map((l) => ({ ...l, have: l.stations.filter((x) => served.has(x)).length, won: won.get(l.id) }));
	});
	const history = $derived.by(() => {
		if (!s) return { done: [], next: [] };
		const x = milestoneStats(s, net);
		const at = new Map(s.milestones.map((m) => [m.id, m.t]));
		return {
			done: MILESTONES.filter((m) => at.has(m.id)).map((m) => ({ ...m, t: at.get(m.id)! })).sort((a, b) => b.t - a.t),
			next: MILESTONES.filter((m) => !at.has(m.id))
				.slice(0, 3)
				.map((m) => ({ ...m, p: m.progress?.(x) }))
		};
	});
	const dateWords = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' });
	const nextBranch = $derived(s ? branchCost(branchesIn(s, city.id).length) : 0);
	const canBranchAt = $derived(!!(s && at && unlocked(city, tier, 'branches') && !s.branches.some((b) => b.station === at)));
	// Lines the company can charter: in Boston, Commuter Rail, buses and boats come with their charters.
	const lines = $derived(net.routes.filter((r) => (lineModesFor(city, tier) as string[]).includes(r.mode)));
	let rules = $state<Rules>({ reroute: false, liftOut: false, crowdLimit: null });
	$effect(() => {
		if (s) rules = { ...s.rules };
	});

	let notifyState = $state(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
	async function askNotify() {
		if (typeof Notification === 'undefined') return;
		notifyState = await Notification.requestPermission();
	}
	const tabs: { id: Tab; label: string }[] = [
		{ id: 'transit', label: 'In transit' },
		{ id: 'contracts', label: 'Contracts' },
		{ id: 'company', label: 'Company' },
		{ id: 'ledger', label: 'Ledger' }
	];
</script>

{#if !s}
	<section class="pad"><p class="muted">Opening the express office…</p></section>
{:else}
	<!-- Once the ledger scrolls away, cash and depot space ride along at the top of the page. -->
	<div class="pin">
		<div class="pinbar" class:show={pinned} aria-hidden={!pinned}>
			<span><b class="num">${s.cash}</b> cash</span>
			<span><b class="num">{boardJobs}/{slots(here.depot) + (extra?.depot ?? 0)}</b> depot in use</span>
		</div>
	</div>
	<section class="pad head">
		<h1>The Express Office</h1>
		<div class="ledger" bind:this={ledgerEl}>
			<div><span class="big num">${s.cash}</span><span class="small muted">cash</span></div>
			<div><span class="big num">{boardJobs}/{slots(here.depot) + (extra?.depot ?? 0)}</span><span class="small muted">depot in use</span></div>
			<div><span class="big">{office ? city.ladder[tier].name : 'No office'}</span><span class="small muted">{others.length && view.id !== home.id ? `in ${city.name}` : 'charter'}</span></div>
		</div>
		{#each conds as c (c.id)}<p class="cond small">{c.label}</p>{/each}
		<PasskeyNudge deliveries={progressOf(s).deliveries} />
		<div class="subtabs" role="tablist" aria-label="Express office">
			{#each tabs as t (t.id)}
				<button role="tab" aria-selected={tab === t.id} onclick={() => switchTab(t.id)}>
					{t.label}{#if t.id === 'transit' && active.length} <span class="count num">{active.length}</span>{/if}
				</button>
			{/each}
		</div>
	</section>

	{#if tab === 'transit' || tab === 'company'}
		<RailMap
			height="38vh"
			{marks}
			route={mapRoute}
			focus={mapFocus}
			selected={at}
			onstation={(id) => {
				// On the company tab a tap picks a station for a branch; anywhere else it opens the station.
				if (tab === 'company') at = at === id ? null : id;
				else location.hash = `#/station/${id}`;
			}}
			quiet
			cooperative
			withCommuter
			withBoats={modesFor(city, tier).includes('ferry')}
			{follow}
			{cargo}
		/>
		<!-- A key to the map, drawn with the map's own marks, naming only what this view shows. -->
		<ul class="key small pad-x" aria-label="Map key">
			{#if tab === 'company'}
				<li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" class="k-branch" /></svg>Your branch office</li>
				<li class="muted">Tap a station to open one there</li>
			{:else if active.length}
				<li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" class="k-ring k-from" /></svg>Picked up</li>
				<li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" class="k-ring k-to" /><circle cx="12" cy="12" r="10" class="k-ring k-to k-outer" /></svg>Delivering to</li>
				<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h20" class="k-line" /></svg>Still to ride</li>
				{#if anyAboard}<li>
					<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="14" r="5" class="k-lamp" /><rect x="13" y="3" width="8" height="8" class="k-crate" /></svg>Your cargo aboard
				</li>{/if}
				{#if anyWaiting}
					<li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" class="k-ring k-wait" stroke-dasharray="4 2.6" /></svg>Waiting to board</li>
				{/if}
			{:else}
				<li class="muted">Take a job and its route across the city shows here.</li>
			{/if}
		</ul>
	{/if}

	<section class="pad">
		{#if tab === 'transit'}
			{#each elsewhere as [c, n] (c)}
				<p class="elsewhere">
					{n}
					{n === 1 ? 'shipment is' : 'shipments are'} riding in {CITIES[c]?.name ?? c}.
					<button class="btn small" onclick={() => goToCity(c)}>Go to {CITIES[c]?.name ?? c}</button>
				</p>
			{/each}
			{#if active.length === 0}
				<p class="muted">Nothing on the rails. Take a contract and your goods ride the next real train.</p>
				<button class="btn" onclick={() => switchTab('contracts')}>See today’s contracts</button>
			{/if}
			{#if active.length}
				<ul class="transit">
					{#each active as sh (sh.id)}
						{@const p = projections.get(sh.id)}
						<li>
							<button class="transit-row {p?.status ?? 'ontrack'}" onclick={() => (openId = sh.id)} aria-haspopup="dialog">
								<span class="flag" aria-hidden="true"></span>
								<CargoIcon kind={sh.contract.kind} size={26} />
								<span class="what">
									<b>{cargoTitle(sh.contract)}</b>
									<span class="small">To {name(sh.contract.to)}</span>
									<span class="small muted">{whereWords(sh)}</span>
								</span>
								<span class="side">
									<span class="small num">{toGoWords(sh)}</span>
									<span class="spark"><MarginChart points={sh.margin ?? []} /></span>
									<span class="spare small muted num">{spareWords(sh)}</span>
								</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			<Sheet open={!!opened} onclose={() => (openId = null)} label={opened ? cargoTitle(opened.contract) : 'Shipment'}>
				{#if opened}
					<ShipmentCard
						sh={cardSh ?? opened}
						{now}
						onfollow={(f) => {
							openId = null;
							showOnMap(f);
						}}
					/>
					{#if openedLot}
						<h3 class="sheet-route">The route</h3>
						{@const miss = projections.get(opened.id)?.missed}
						<RouteLadder
							legs={openedLot.legs}
							cargo={openedLot.state === 'delivered' ? null : { leg: openedLot.leg, at: openedLot.at, vehicleId: openedLot.state === 'riding' ? openedLot.vehicleId : undefined }}
							blocked={miss && miss.lot === openedLot.id ? { legs: [miss.leg], stations: [], tag: `Next ${clockWords(miss.resumesAt)}` } : null}
							marks={openedMarks}
						/>
					{/if}
				{/if}
			</Sheet>
			{#if done.length}
				<h2>Recently delivered</h2>
				<ul class="done">
					{#each done as sh (sh.id)}
						<li>
							<button class="done-row" onclick={() => (storyId = sh.id)} aria-haspopup="dialog" disabled={!sh.story?.length}>
								{@render delivered(sh)}
								{#if sh.story?.length}<span class="the-trip small">The trip</span>{/if}
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		{:else if tab === 'contracts'}
			{#if !office}
				<div class="notice">
					<p><b>No office in {city.name} yet.</b> Here’s today’s board; to take these jobs the company needs an office here.</p>
					{#if officesOpen}
						<button class="btn primary" disabled={s.cash < nextOffice} onclick={() => game.dispatch({ type: 'open-office', at: city.id })}>Open an office here for ${nextOffice.toLocaleString('en-US')}</button>
					{:else}
						<p class="small muted">Offices in other cities come with the {home.ladder[featureTier(home, 'offices')]?.name ?? 'Dispatcher rules'} charter in {home.name}.</p>
					{/if}
				</div>
			{/if}
			{#if office}
				<MessengerDesk {name} lines={pickerLines} {payOf} ontaken={(said) => {
					tookNote = { id: '', text: said };
					clearTimeout(tookTimer);
					tookTimer = setTimeout(() => (tookNote = null), 6000);
				}} />
			{/if}
			{#each seasons as se (se.id)}
				<div class="season">
					<p><b>{se.name}.</b> {se.blurb}</p>
				</div>
			{/each}
			{#if !seasons.length && upcoming}
				<p class="small muted">Coming up: {upcoming.season.name}, from {dayWords(upcoming.from)}.</p>
			{/if}
			{#if office && (heldHere.length || bookingOffered.length)}
				<h2 class="bookings-head">Long contracts</h2>
				<details class="explain">
					<summary>How long contracts work</summary>
					<p>
						A client books a run of loads between two stations. Each load is an ordinary job that pays as usual, one at a time: the next is posted once the last is delivered.
						Deliver them all within the contract’s days for a bonus on top; it’s halved if fewer than three in four were on time.
					</p>
					<p>
						Let the days run out and there’s no bonus, and the client trusts you less. You can hold one contract at a time, two once you have the
						Dispatcher rules charter. New contracts are posted every Monday.
					</p>
				</details>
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
						<details class="explain">
							<summary>For {clientName(o.client) ?? 'a client'}, {o.purpose}</summary>
							<p class="small">
								Take the loads one at a time from {name(o.from)} to {name(o.to)}. Each pays as a job. Finish all {o.loads} within {o.days} days of
								signing and {clientName(o.client) ?? 'the client'} adds <span class="num">${o.bonus}</span>.
							</p>
						</details>
						{#if !kindOk}
							<p class="small">{CARGO[o.kind].label} needs the {city.ladder[kindTier(city, o.kind)]?.name} charter.</p>
						{:else if !bookingRoom}
							<p class="small muted">You already hold {unlocked(home, homeTier, 'rules') ? 'two long contracts' : 'a long contract'}.</p>
						{:else}
							<button class="btn small" onclick={() => game.dispatch({ type: 'sign-booking', offer: o })}>Sign the contract</button>
						{/if}
					</div>
				{/each}
				<h2 class="bookings-head">Today’s jobs</h2>
			{/if}
			<p class="small muted">Every company sees the same board for {dayWords(game.day)}. Pay shown is the most you can earn, on time.</p>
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
				{#if listed.length === 0}<p class="muted">No jobs match. Try showing every job.</p>{/if}
			{/if}
			<div class="jobs">
				{#each listed as c (c.id)}
					<article class="job {frameOf(c)}" data-job={c.id}>
						<button class="row" onclick={() => planFor(c)} aria-haspopup="dialog">{@render jobRow(c)}</button>
					</article>
				{/each}
			</div>
			<Sheet open={!!openContract} onclose={() => (open = null)} label={sheetJob ? `${sheetJob.crates} ${sheetJob.goods}` : 'Job'}>
				{#snippet head()}{#if sheetJob}<div class="sheet-job">{@render jobRow(sheetJob)}</div>{/if}{/snippet}
				{#if sheetJob}
					{@const c = sheetJob}
					{@const client = c.client ? clientById(city, c.client) : undefined}
					{@const trust = c.client ? (s.clients[c.client]?.trust ?? 0) : 0}
					{@const win = Math.round(windowOn(c, opts[choice]) + (allowed?.minutes ?? 0))}
					<div class="sheet-map">
						<RailMap
							height="30vh"
							{marks}
							route={mapRoute}
							focus={mapFocus}
							onstation={(id) => goto(`#/station/${id}`)}
							quiet
							cooperative
							withCommuter
							withBoats={modesFor(city, tier).includes('ferry')}
						/>
					</div>
					<div class="ticket">
						<p>
							<a class="stn" href="#/station/{c.from}">{name(c.from)}</a> to <b><a class="stn" href="#/station/{c.to}">{name(c.to)}</a></b>{#if c.via}, first drop at
								<a class="stn" href="#/station/{c.via}">{name(c.via)}</a>{/if}.
							<span class="muted">{CARGO[c.kind].label}, full pay within {win} min.</span>
						</p>
						{#if allowed}<p class="small">Includes {allowed.minutes} extra minutes for {allowanceWhy({ net: network.net! }, allowed, Date.now())}.</p>{/if}
						{#if opts[choice]}
							{@const spare = Math.round(win - opts[choice].minutes)}
							<div class="spare-bar" role="img" aria-label={spare >= 0 ? `${spare} min to spare` : `${-spare} min over`}><span class:tight={spare < 5} style:width="{Math.min(100, (opts[choice].minutes / win) * 100)}%"></span></div>
							{#if classRates()}<p class="small num">{arrivesOf(opts[choice], c, win)}</p>{/if}
						{/if}
						{#if client}<p class="small muted">For {client.name}, {client.trade}. {trustWords(trust)}.</p>{/if}
						{#if c.event && c.event.type !== 'season'}<p class="small">Live job: {c.event.reason}.</p>{/if}
						{#if c.open}<p class="small">Rush job: take it by {clockWords(c.open[1])}. Pays 25% more, on a tight deadline.</p>{/if}
						{#if c.branch}<p class="small">Posted by your {name(c.branch)} branch{c.id.includes(':canvass:') ? ': a station you’ve never served' : ''}.</p>{/if}
						{#if c.hours}<p class="small">Can only start from {hoursWords(c.hours)}.</p>{/if}
						{#if c.kind === 'heavy'}<p class="small muted">Needs a working elevator wherever it’s loaded or changes trains.</p>{/if}
						{#if probationOf(s, city.id, c.kind)}
							{@const p = probationOf(s, city.id, c.kind)!}
							<p class="small">On probation: one at a time · {p[0]} of {PROBATION_DAYS} good days.{probationBusy(c.kind) ? ` One is on its way already.` : ''}</p>
						{/if}

						{#if c.kind === 'vip'}<p class="small muted">Double pay, but the window is tight and late pay falls fast.</p>{/if}
						{#if c.kind === 'mainline'}<p class="small muted">{city.commuterName ?? 'Commuter Rail'} trains run far apart. Check the departures before you commit.</p>{/if}
						{#if c.rescue}<p class="small muted">A line is down. Pays {unlocked(city, tier, 'rescue') ? '2.2' : '1.8'} times the usual rate, routed around the trouble.</p>{/if}
						{#if c.needs && here[c.needs.upgrade] < c.needs.level}
							<p class="small">Needs {UPGRADES[c.needs.upgrade].name.toLowerCase()} at level {c.needs.level}.</p>
						{/if}
						{#if opts.length === 0}
							<p class="no-way">{why?.text || 'No way through right now. A line may be suspended or an elevator out.'}</p>
							{#if why?.option}
								<h3 class="small muted would">The way it would go</h3>
								<RouteLadder legs={why.option.legs} blocked={why.blocked} />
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
												><span class="track"><span style:width="{Math.max(4, Math.min(100, miss.pct))}%"></span></span><em class="num">{miss.pct < 3 ? 'safe' : `${Math.min(99, miss.pct)}%`}</em></span
											>
											{#if (o.trainloads ?? 1) > 1}
												<span class="trains" role="img" aria-label="{o.trainloads} trains"
													>{#each Array(Math.min(6, o.trainloads ?? 1)) as _, i (i)}<i></i>{/each}</span
												>
											{/if}
											{#if o.surcharge}<span class="num">${o.surcharge} back if {classRates() ? 'new trouble makes it late' : 'late'}</span>{/if}
											{#if flag === 'Too slow for full pay'}<span class="bad">too slow</span>{:else if flag}<span class="good">early bonus</span>{/if}
											{#if o.lastCall}
												<span class={o.lastCall.status === 'miss' ? 'bad' : 'warnish'}
													>{o.lastCall.status === 'miss' ? 'misses last train' : `last train, ${Math.max(0, Math.round(o.lastCall.minutesLeft))} min spare`}</span
												>
											{/if}
										</span>
									</label>
								{/each}
							</fieldset>
							<details class="explain">
								<summary>What these mean</summary>
								<p>The bar by each way is its chance of missing full pay, from how the trains have really run. The bar above the ways shows how much of the full-pay window the chosen one uses.</p>
								{#if opts.some((o) => (o.trainloads ?? 1) > 1)}<p>Each block is a train: a load too big for one goes on the next, and the time counts them all.</p>{/if}
								{#if classRates()}
									<p>The tariff is a class rate: a share of what the job pays, by how dear the way is to ship by. Railroads and boats cost more to board, buses less, and a roundabout way more than a direct one.</p>
									<p>Economy costs half, but lets trains fuller than {ECONOMY_CROWD.pct}% go by and must be on a railroad or boat platform {ECONOMY_CUTOFF} minutes before it leaves. Priority costs a fifth more: railroads and boats are held for it, it boards packed trains and changes trains in half the time.</p>
									{#if opts.some((o) => o.surcharge)}<p>Priority's surcharge comes back if it misses full pay through trouble that began after you took the job.</p>{/if}
								{:else if opts.some((o) => o.surcharge)}<p>Priority loading's surcharge comes back if the delivery misses full pay.</p>{/if}
								{#if opts.some((o) => tradeoffWords(o, windowOn(c, o) + (allowed?.minutes ?? 0)))}<p>Too slow means it arrives after the full-pay window; early bonus means it arrives well inside it, for extra pay.</p>{/if}
								{#if opts.some((o) => o.lastCall)}<p>Late at night, a way that misses the last connection waits for the morning trains.</p>{/if}
								{#if c.kind === 'fragile'}<p>Fragile crates may crack at each change; fewer changes, better porters and priority loading crack fewer.</p>{/if}
							</details>
							{#if opts[choice]}
								<RouteLadder legs={opts[choice].legs} />
							{/if}
							<button class="btn primary" onclick={() => take(c)} disabled={!opts[choice] || s.cash < opts[choice].tariff || probationBusy(c.kind)}>
								Take it for ${opts[choice]?.tariff ?? 0} {classRates() ? 'class rate' : 'tariff'}
							</button>
						{/if}
					</div>
				{/if}
			</Sheet>
			{#if tookNote}
				<div class="took" role="status">
					<span>{tookNote.text}</span>
					<button class="btn small" onclick={() => ((tookNote = null), switchTab('transit'))}>Follow it</button>
				</div>
			{/if}
			{#if locked.length}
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
		{:else if tab === 'company'}
			<h2>{others.length && (view.id !== home.id || Object.keys(s.offices).length) ? `Charters in ${city.name}` : 'Charters'}</h2>
			{#if !office}<p class="small muted">The company has no office in {city.name} yet; its charters start once it opens one.</p>{/if}
			<!-- Each charter a line: done, next (with what it still needs) or ahead; a tap shows what it brings. -->
			<ol class="tiers">
				{#each city.ladder as t, i (t.name)}
					{@const done = office && i <= tier}
					{@const next = office ? i === tier + 1 : i === 0}
					<li class:done class:next>
						<details>
							<summary>
								<span class="t-mark" aria-hidden="true"></span>
								<span class="t-text">
									<b>{t.name}</b>{#if done && i === tier}<span class="small muted"> held</span>{/if}
									{#if t.blurb}<span class="small muted t-blurb">{t.blurb}</span>{/if}
								</span>
								<span class="more" aria-hidden="true"></span>
							</summary>
							<p class="small">{t.rule}</p>
						</details>
						{#if office && next && prog}
							<div class="needs">
								{#each Object.entries(t.need) as [k, v] (k)}
									{@const have = Math.min(prog[k as keyof typeof prog], v as number)}
									<div class="need" aria-label="{have} of {v} {needWords[k]}">
										<span class="small">{needWords[k]}</span>
										<span class="bar" aria-hidden="true"><span style:width="{(100 * have) / (v as number)}%"></span></span>
										<span class="small num">{have}/{v}</span>
									</div>
								{/each}
								{#if t.days}
									{@const have = Math.min(good, t.days)}
									<div class="need" aria-label="{have} of {t.days} good days">
										<span class="small">good days</span>
										<span class="bar" aria-hidden="true"><span style:width="{(100 * have) / t.days}%"></span></span>
										<span class="small num">{have} of {t.days}</span>
									</div>
								{/if}
							</div>
							{#if t.days}<p class="small muted lb-note">A good day is a service day with at least one delivery on time here. They needn’t run in a row.</p>{/if}
							{#if t.logbook?.length}
								<!-- The Commission's logbook: each entry met in person or at the desk. -->
								<h3 class="small lb-head">The Commission’s logbook</h3>
								<ul class="logbook">
									{#each logbookFor(s, city, i) as e (e.id)}
										<li class:done={e.done}>
											<span class="lb-mark" aria-hidden="true"></span>
											<span class="lb-text">
												<span class="lb-top"><b class="small">{e.name}</b><span class="small num">{e.done ? 'entered' : `${e.have} of ${e.need} ${e.unit}`}</span></span>
												{#if !e.done}
													{#if e.each}<span class="small">{e.each}:</span>{/if}
													{#if e.field}<span class="small">In person: {e.field}.</span>{/if}
													<span class="small">{e.field ? 'Or at the desk' : 'At the desk'}: {e.desk}.</span>
													{#if e.best}<span class="small muted">Furthest so far: {routeById(network.net!, e.best.route)?.name ?? e.best.route}, {e.best.days} of {e.best.of} days.</span>{/if}
												{/if}
											</span>
										</li>
									{/each}
								</ul>
							{/if}
						{/if}
					</li>
				{/each}
			</ol>

			<h2>Other cities</h2>
			{#if !officesOpen}
				<details class="locked-note">
					<summary class="small muted">With the {home.ladder[featureTier(home, 'offices')]?.name ?? 'Dispatcher rules'} charter</summary>
					<p class="small">
						Open an office in {others.map((c) => c.name).join(' or ')} and climb its own ladder. Cash, rules, the Telegraph office and Insurance go with you; the rest is bought
						again there, at {OFFICE_PRICE}×.
					</p>
				</details>
			{:else}
				<details class="locked-note">
					<summary class="small muted">How offices work</summary>
					<p class="small">
						Each office climbs its city’s own ladder. Cash, rules, the Telegraph office and Insurance go with you; the rest is bought again there, at {OFFICE_PRICE}×.
					</p>
				</details>
				{#each others as c (c.id)}
					{@const there = s.offices[c.id]}
					<div class="upgrade">
						<div>
							<h3>{c.name}</h3>
							<p class="small muted">{there ? `${c.ladder[tierIn(s, c)].name} charter, opened ${dateWords(there.openedAt)}` : `An office costs $${nextOffice.toLocaleString('en-US')}.`}</p>
						</div>
						{#if there}
							{#if view.id !== c.id}<button class="btn small" onclick={() => goToCity(c.id)}>Go to {c.name}</button>{/if}
						{:else}
							<button class="btn small" disabled={s.cash < nextOffice} onclick={() => game.dispatch({ type: 'open-office', at: c.id }) && goToCity(c.id)}>Open for ${nextOffice.toLocaleString('en-US')}</button>
						{/if}
					</div>
				{/each}
				{#if view.id !== home.id}<p class="filter"><button class="btn small" onclick={() => goToCity(home.id)}>Back to {home.name}</button></p>{/if}
			{/if}

			<!-- A company in more than one city: the levels and prices shown are the city on screen's. -->
			{@const cities = Object.keys(s.offices).length > 0 || view.id !== home.id}
			<h2>{cities ? `Upgrades in ${city.name}` : 'Upgrades'}</h2>
			<!-- Each upgrade: its level as pips and the price of the next; a tap on the name says what it does. -->
			{#each allUpgrades as key (key)}
				{@const shop = shopFor(s, city, key)}
				{@const lvl = shop.lvl}
				{@const u = UPGRADES[key]}
				{@const lockedAt = upgradeTier(shop.city, key)}
				{@const nextAt = lvl < u.max ? levelTier(shop.city, key, lvl) : 0}
				{@const ladder = shop.city.id === city.id ? '' : ` in ${shop.city.name}`}
				<div class="upgrade" class:dim={shop.tier < 0 || lockedAt > shop.tier}>
					<details class="u-what">
						<summary>
							<b>{u.name}</b>
							<span class="pips" aria-label="Level {lvl} of {u.max}">{#each Array(u.max) as _, i (i)}<span class:on={i < lvl}></span>{/each}</span>
							{#if cities && companyWide(key)}<span class="u-wide small muted">all cities</span>{/if}
							<span class="more" aria-hidden="true"></span>
						</summary>
						{#if shop.tier < 0 || lockedAt > shop.tier}
							<p class="small">{u.blurb(1)}.</p>
						{:else}
							<p class="small">Now: {u.blurb(lvl)}.</p>
							{#if lvl < u.max}<p class="small muted">Next: {u.blurb(lvl + 1)}.</p>{/if}
						{/if}
					</details>
					{#if shop.tier < 0}
						<span class="muted small">With an office here</span>
					{:else if lockedAt > shop.tier}
						<span class="muted small">With {shop.city.ladder[lockedAt].name}{ladder}</span>
					{:else if lvl < u.max && nextAt > shop.tier}
						<span class="muted small">Next with {shop.city.ladder[nextAt].name}{ladder}</span>
					{:else if lvl < u.max}
						<button class="btn small" disabled={s.cash < shop.cost} onclick={() => game.dispatch({ type: 'buy', upgrade: key })}>
							${shop.cost.toLocaleString('en-US')}
						</button>
					{:else}
						<span class="muted small">Top level</span>
					{/if}
				</div>
			{/each}
			{#if here.charters}
				<label class="row small" for="charter">Leased line{cities ? ` in ${city.name}` : ''}</label>
				<select
					id="charter"
					value={lineIn(s, city) ?? ''}
					onchange={(e) => game.dispatch({ type: 'charter', routeId: (e.currentTarget as HTMLSelectElement).value })}
				>
					<option value="" disabled>Choose a line</option>
					{#each lines as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
				</select>
			{/if}

			<h2 id="branches">Branch offices</h2>
			{#if !unlocked(city, tier, 'branches')}
				<details class="locked-note">
					<summary class="small muted">With the {city.ladder[branchTier(city)].name} charter</summary>
					<p class="small">A branch posts its own jobs every day, pays {Math.round(BRANCH_PAY * 100)}% more on work that starts or ends there, and its clerks change trains in a minute, broken elevator or not.</p>
				</details>
			{:else}
				<details class="locked-note">
					<summary class="small muted">How branches work</summary>
					<p class="small">
						A branch posts two jobs a day: one local consignment and one to the nearest station on its lines you’ve never served. Work through it pays
						{Math.round(BRANCH_PAY * 100)}% more, and changes there take a minute. Each costs more than the last, and rent is due on each day you do business; days away cost nothing.
					</p>
				</details>
				{#if s.branches.length}
					<p class="small"><b>{s.branches.length} {s.branches.length === 1 ? 'office' : 'offices'}</b>, rent ${totalRent(s)} a day.</p>
					{#each s.branches as b, i (b.station)}
						<div class="upgrade">
							<div>
								<h3>{name(b.station)}</h3>
								<p class="small muted">Opened {dateWords(b.openedAt)}. Rent ${branchRents(s)[i]} a day.</p>
							</div>
							<button class="btn small" onclick={() => game.dispatch({ type: 'close-branch', station: b.station })}>Close</button>
						</div>
					{/each}
				{/if}
				{#if canBranchAt && at}
					<p class="filter">
						<button class="btn primary" disabled={s.cash < nextBranch} onclick={() => game.dispatch({ type: 'open-branch', station: at! })}>
							Open a branch at {name(at)} for ${nextBranch}
						</button>
					</p>
					<p class="small muted">Rent would rise to ${totalRent(s, city.id)} a day.</p>
				{:else}
					<p class="small muted">Tap a station on the map to open your next branch there, for ${nextBranch}.</p>
				{/if}
			{/if}

			<h2>Line medals</h2>
			<details class="locked-note">
				<summary class="small muted">Serve every station on a line to win its medal</summary>
				<p class="small">Picking up or delivering counts. A medal pays its bonus once, and 5% more on every job that rides the line after.</p>
			</details>
			{#snippet medalList(rows: typeof medalRows)}
				<ul class="medals">
					{#each rows as l (l.id)}
						{@const color = routeById(network.net!, l.id)?.color ?? 'var(--ink)'}
						<li class:won={l.won} aria-label="{l.name}: {l.won ? `medal won ${dateWords(l.won)}` : `${l.have} of ${l.stations.length} stations`}">
							<Chip id={l.id} link={false} />
							<span class="bar" aria-hidden="true"><span style:width="{(100 * l.have) / l.stations.length}%" style:background={color}></span></span>
							{#if l.won}
								<span class="medal" aria-hidden="true"></span>
							{:else}
								<span class="small num m-left">{l.have}/{l.stations.length}<span class="muted m-pay">${medalReward(l.stations.length)}</span></span>
							{/if}
						</li>
					{/each}
				</ul>
			{/snippet}
			{@render medalList(medalRows.filter((l) => !l.commuter))}
			{#if lineModesFor(city, tier).includes('commuter')}
				<details class="locked">
					<summary>{city.commuterName ?? 'Commuter Rail'} medals</summary>
					{@render medalList(medalRows.filter((l) => l.commuter))}
				</details>
			{/if}

			<h2>Dispatcher rules</h2>
			{#if !unlocked(home, homeTier, 'rules')}
				<details class="locked-note">
					<summary class="small muted">With the {home.ladder[featureTier(home, 'rules')]?.name ?? 'Dispatcher rules'} charter</summary>
					<p class="small">Standing orders your dispatcher acts on while you’re away: reroute around closures, keep heavy freight from broken elevators, skip packed trains.</p>
				</details>
			{:else}
				<label class="rule"><input type="checkbox" bind:checked={rules.reroute} /> Reroute around suspensions and closures by myself</label>
				<label class="rule"><input type="checkbox" bind:checked={rules.liftOut} /> Keep heavy freight away from stations whose elevator fails</label>
				<label class="rule">
					Skip trains fuller than
					<select bind:value={rules.crowdLimit}>
						<option value={null}>never skip</option>
						<option value={50}>50%</option>
						<option value={70}>70%</option>
						<option value={85}>85%</option>
					</select>
				</label>
				<button class="btn small" onclick={() => game.dispatch({ type: 'rules', rules: $state.snapshot(rules) as Rules })}>Save rules</button>
			{/if}

			<h2>Mail routes</h2>
			{#if !unlocked(home, homeTier, 'mail')}
				<details class="locked-note">
					<summary class="small muted">With the {home.ladder[featureTier(home, 'mail')]?.name ?? 'Mail routes'} charter</summary>
					<p class="small">Standing routes that run every few hours and pay while you’re away.</p>
				</details>
			{:else if view.id !== home.id}
				<p class="muted small">Mail routes run in {home.name}, where the company was founded.</p>
			{:else}
				<p class="small">You can run {mailSlots(s)} route{mailSlots(s) === 1 ? '' : 's'}; a bigger depot adds more. Signing costs ${MAIL_SIGNING_FEE}.</p>
				{#each s.mail as m (m.id)}
					<div class="upgrade">
						<div>
							<h3>{name(m.from)} to {name(m.to)}</h3>
							<p class="small">{m.crates} sacks every {Math.round(m.everyMin / 60)} hours. {m.runs} runs so far. Next run {new Date(m.nextAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })}.</p>
						</div>
						<button class="btn small" onclick={() => game.dispatch({ type: 'drop-mail', id: m.id })}>Give it up</button>
					</div>
				{/each}
				{#each game.offers.filter((o) => !s.mail.some((m) => m.id === o.id)) as o (o.id)}
					<div class="upgrade">
						<div>
							<h3>{name(o.from)} to {name(o.to)}</h3>
							<p class="small muted">{o.crates} sacks every {Math.round(o.everyMin / 60)} hours, this week’s offer.</p>
						</div>
						<button class="btn small" disabled={s.mail.length >= mailSlots(s) || s.cash < MAIL_SIGNING_FEE} onclick={() => game.dispatch({ type: 'sign-mail', offer: o })}>Sign</button>
					</div>
				{/each}
			{/if}

			<h2>Clients</h2>
			<!-- Each client's trust as a ten-step meter: the steps where it starts paying more are marked. -->
			<ul class="client-list">
				{#each city.clients.filter((c) => s.clients[c.id]).sort((a, b) => s.clients[b.id].trust - s.clients[a.id].trust) as c (c.id)}
					{@const rec = s.clients[c.id]}
					{@const t = rec?.trust ?? 0}
					<li>
						<CargoIcon kind={c.kinds[0] as CargoKind} size={24} />
						<div class="c-who">
							<b>{c.name}</b>
							<span class="small muted">{c.trade}{rec ? `, ${rec.delivered} ${rec.delivered === 1 ? 'delivery' : 'deliveries'}` : ''}</span>
						</div>
						<div class="c-trust" aria-label={rec ? `Trust ${t} of 10: ${trustWords(t)}` : 'Not met yet'}>
							{#if rec}
								<span class="meter" aria-hidden="true">
									{#each Array(10) as _, i (i)}<span class:on={i < t} class:step={i === 2 || i === 5}></span>{/each}
								</span>
								<span class="c-perk small" class:paid={t >= 3}>{t >= 6 ? '+20%' : t >= 3 ? '+10%' : '–'}</span>
							{:else}
								<span class="small muted">Not met</span>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
			{@const unmet = city.clients.filter((c) => !s.clients[c.id])}
			{#if unmet.length}
				<p class="unmet-row">
					<span class="small muted">{unmet.length === city.clients.length ? 'Clients to meet' : `${unmet.length} more to meet`}</span>
					{#each unmet as c (c.id)}<span class="unmet-icon" title="{c.name}, {c.trade}"><CargoIcon kind={c.kinds[0] as CargoKind} size={22} /></span>{/each}
				</p>
			{/if}
			<p class="small muted c-key">On time builds trust, late costs it. From the third step a client pays 10% more, from the sixth 20% and gives more time.</p>
		{:else}
			<h2>Today’s objectives</h2>
			<ul class="objectives">
				{#each objectives as o (o.id)}
					<li class:met={o.met}><span class="tick" aria-hidden="true">{o.met ? '✓' : ''}</span> {o.text}. <span class="muted">Bonus ${o.reward}{o.met ? ', paid' : ''}.</span></li>
				{/each}
			</ul>

			<h2>Your rank</h2>
			<p>
				<b>{career.rank.name}</b>, on <span class="num">${lifetime.toLocaleString('en-US')}</span> of profit since the company opened{#if career.next}. <span class="num"
						>${career.toNext.toLocaleString('en-US')}</span
					> more makes {career.next.name}{/if}.
			</p>
			<ol class="tiers ranks">
				{#each CAREER as r, i (r.name)}
					<li class:done={i <= career.index} class:next={i === career.index + 1}>
						<b>{r.name}</b>
						<span class="small">{r.min ? `$${r.min.toLocaleString('en-US')} lifetime profit` : 'Where every company starts'}{r.perk ? `. ${r.perk}` : ''}.</span>
					</li>
				{/each}
			</ol>

			<h2>This week</h2>
			<p>
				<span class="big num">${week.toLocaleString('en-US')}</span> profit since Monday.{#if s.bestWeek} Your best week so far made <span class="num"
						>${s.bestWeek.toLocaleString('en-US')}</span
					>.{/if}
			</p>

			<h2>Company history</h2>
			{#if history.next.length}
				<ul class="objectives">
					{#each history.next as m (m.id)}
						<li><span class="tick" aria-hidden="true"></span> {m.text}{#if m.p}: {m.p[0]} of {m.p[1]}{/if}. <span class="muted">{m.reward ? `Bonus $${m.reward}.` : ''}</span></li>
					{/each}
				</ul>
			{/if}
			{#if history.done.length}
				<ol class="history">
					{#each history.done as m (m.id)}
						<li><span class="t num">{dateWords(m.t)}</span> {m.text}.</li>
					{/each}
				</ol>
			{:else}
				<p class="muted small">Your company’s history starts with its first delivery.</p>
			{/if}

			<h2>The telegraph</h2>
			{#if notifyState === 'default'}
				<p><button class="btn small" onclick={askNotify}>Telegraph me when cargo is held, late or delivered</button></p>
			{/if}
			<ol class="wirelog">
				{#each s.log.slice(0, 20) as m, i (i)}
					{@const trip = m.code === 'delivered' || m.code === 'delivered-late' ? replayable(m.shipment) : undefined}
					<li class={m.kind}>
						<span class="t num">{new Date(m.t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })}</span>
						{m.text}
						{#if trip}
							<button class="wire-trip" onclick={() => (storyId = trip.id)} aria-haspopup="dialog">The trip</button>
						{/if}
					</li>
				{/each}
			</ol>
		{/if}
	</section>
	<Sheet open={!!storyOf} onclose={() => (storyId = null)} label={storySh ? `The trip: ${cargoTitle(storySh.contract)}` : 'The trip'}>
		{#snippet head()}{#if storySh}<span class="story-head">{@render delivered(storySh)}</span>{/if}{/snippet}
		{#if storySh}<TripStory sh={storySh} />{/if}
	</Sheet>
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
		{:else}
			{@const rate = rateOf(c)}
			{#if rate !== null}<span class="small muted num">{rate < 0 ? '−' : ''}${Math.abs(rate).toFixed(2)} a min</span>{/if}
		{/if}
	</span>
{/snippet}

{#snippet delivered(sh: Shipment)}
	<CargoIcon kind={sh.contract.kind} size={20} />
	<span>{sh.contract.goods} to {name(sh.contract.to)}: <b class="num">${sh.payout}</b> <span class="muted">{sh.onTime ? 'on time' : 'late'}</span></span>
{/snippet}

<style>
	.pad {
		padding: 16px;
	}
	.head {
		padding-bottom: 8px;
	}
	/* A sticky line with no height of its own: the bar overlays the page, so showing it moves nothing. */
	.pin {
		position: sticky;
		top: 0;
		height: 0;
		z-index: 5;
	}
	.pinbar {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 6px 16px;
		background: var(--paper);
		border-bottom: 2px solid var(--ink);
		font-size: 0.95rem;
		transform: translateY(-100%);
		opacity: 0;
		pointer-events: none;
		transition:
			transform 0.15s ease-out,
			opacity 0.15s ease-out;
	}
	.pinbar.show {
		transform: none;
		opacity: 1;
	}
	.pinbar b {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.1rem;
	}
	@media (prefers-reduced-motion: reduce) {
		.pinbar {
			transition: none;
		}
	}
	.pad-x {
		padding: 6px 16px 0;
		margin: 0;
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
	.big {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.6rem;
		line-height: 1.1;
	}
	.ledger .big:not(.num) {
		font-size: 1.15rem;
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
	.error {
		color: var(--oxblood);
		font-weight: 600;
	}
	.subtabs {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		border: 2px solid var(--ink);
		border-radius: 3px;
		overflow: hidden;
		margin-top: 8px;
	}
	.subtabs button {
		border: 0;
		background: transparent;
		padding: 8px 4px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1rem;
		cursor: pointer;
	}
	.subtabs button + button {
		border-left: 1px solid var(--ink);
	}
	.subtabs button[aria-selected='true'] {
		background: var(--ink);
		color: var(--paper);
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
		color: var(--slate);
		font-size: 0.85rem;
	}
	.filter {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	.elsewhere {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 10px;
		margin: 0 0 12px;
		padding: 8px 12px;
		border: 1px solid var(--rule);
	}
	/* Lists with a cargo stamp at the start of each line. */
	.done li,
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
	.story-head {
		display: flex;
		align-items: center;
		gap: 8px;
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
	.lastcall {
		display: block;
		color: var(--oxblood);
		font-weight: 600;
	}
	.medals {
		list-style: none;
		padding: 0;
		margin: 0 0 12px;
	}
	.medals li {
		display: grid;
		grid-template-columns: 3.2em minmax(0, 1fr) 6.5em;
		align-items: center;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--rule);
	}
	.medals .bar {
		height: 10px;
	}
	.m-left {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
	.m-pay {
		min-width: 3em;
		text-align: right;
	}
	/* A won medal: a brass diamond. */
	.medal {
		justify-self: end;
		width: 14px;
		height: 14px;
		margin-right: 6px;
		background: var(--brass);
		border: 1.5px solid var(--ink);
		transform: rotate(45deg);
	}
	.history {
		list-style: none;
		padding: 0;
		margin: 0 0 12px;
	}
	.history li {
		padding: 4px 0;
		border-bottom: 1px solid var(--rule);
	}
	.history .t {
		display: inline-block;
		min-width: 8.5em;
		color: var(--ink-2);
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
	.gauge.r0 {
		color: var(--signal);
	}
	.gauge.r1 {
		color: var(--caution);
	}
	.gauge.r2 {
		color: var(--oxblood);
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
	.risk.r0 {
		color: var(--signal);
	}
	.risk.r1 {
		color: var(--caution);
	}
	.risk.r2 {
		color: var(--oxblood);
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
	.tiers {
		list-style: none;
		padding: 0;
		margin: 0;
		counter-reset: t;
	}
	.tiers > li {
		display: flex;
		flex-direction: column;
		padding: 8px 0 8px 14px;
		border-left: 4px solid var(--rule);
		margin-bottom: 4px;
		color: var(--ink-2);
	}
	.tiers > li.done {
		border-left-color: var(--signal);
		color: var(--ink);
	}
	.tiers > li.next {
		border-left-color: var(--brass);
		color: var(--ink);
	}
	.tiers summary,
	.u-what summary {
		display: flex;
		align-items: center;
		min-height: 32px;
		gap: 8px;
		cursor: pointer;
		list-style: none;
	}
	.tiers summary::-webkit-details-marker,
	.u-what summary::-webkit-details-marker {
		display: none;
	}
	.tiers details p,
	.u-what p {
		margin: 4px 0 0;
	}
	.t-text {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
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
	details[open] > summary .more {
		transform: rotate(225deg);
	}
	@media (prefers-reduced-motion: reduce) {
		.more {
			transition: none;
		}
	}
	/* Done: filled; next: ringed in brass; ahead: an empty ring. */
	.t-mark {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		border: 2px solid var(--rule);
		flex: none;
	}
	.tiers li.done .t-mark {
		background: var(--signal);
		border-color: var(--signal);
	}
	.tiers li.next .t-mark {
		border-color: var(--brass);
	}
	.lb-note {
		margin: 4px 0 0;
	}
	.lb-head {
		margin: 10px 0 4px;
		font-weight: 600;
	}
	.logbook {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 6px;
	}
	.logbook li {
		display: flex;
		gap: 8px;
		align-items: flex-start;
	}
	.lb-text {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}
	.lb-top {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	/* An empty box, ticked when the entry is made. */
	.lb-mark {
		width: 10px;
		height: 10px;
		margin-top: 4px;
		border: 2px solid var(--brass);
		flex: none;
	}
	.logbook li.done .lb-mark {
		background: var(--signal);
		border-color: var(--signal);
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
	.bar {
		display: block;
		height: 8px;
		background: color-mix(in srgb, var(--ink) 12%, transparent);
	}
	.bar > span {
		display: block;
		height: 100%;
		background: var(--brass);
	}
	.u-what {
		flex: 1;
		min-width: 0;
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
	.pips span.on {
		background: var(--signal);
		border-color: var(--signal);
	}
	.locked-note {
		margin: 0 0 8px;
	}
	.locked-note summary {
		cursor: pointer;
	}
	.locked-note p {
		margin: 4px 0 0;
	}
	.upgrade {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: 10px 0;
		border-bottom: 1px solid var(--rule);
	}
	.upgrade.dim {
		opacity: 0.6;
	}
	/* A company-wide improvement, where the company works in more than one city. */
	.u-wide {
		white-space: nowrap;
	}
	.upgrade p {
		margin: 0;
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
	.rule {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 0;
	}
	.client-list {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.client-list li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
	}
	.unmet-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 8px 0 0;
	}
	.unmet-icon {
		opacity: 0.4;
		line-height: 0;
	}
	.c-who {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.c-trust {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.meter {
		display: flex;
		gap: 2px;
	}
	.meter span {
		width: 7px;
		height: 14px;
		border: 1px solid var(--ink);
	}
	/* The steps where a client starts paying more stand a little taller. */
	.meter span.step {
		height: 18px;
	}
	.meter span.on {
		background: var(--signal);
	}
	.c-perk {
		min-width: 3.2em;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.c-perk.paid {
		color: var(--signal);
		font-weight: 700;
	}
	.c-key {
		margin-top: 6px;
	}
	.done {
		list-style: none;
		padding-left: 0;
	}
	.done li {
		display: block;
		border-bottom: 1px solid var(--rule);
	}
	.done-row:disabled {
		cursor: default;
		opacity: 1;
	}
	.done-row {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 6px 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.the-trip,
	.wire-trip {
		margin-left: auto;
		white-space: nowrap;
		text-decoration: underline;
		text-decoration-color: var(--brass);
		text-underline-offset: 3px;
	}
	.wire-trip {
		margin-left: 6px;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.objectives {
		list-style: none;
		padding: 0;
	}
	.objectives li {
		padding: 6px 0;
		border-bottom: 1px solid var(--rule);
	}
	.objectives .tick {
		display: inline-block;
		width: 1.2em;
		color: var(--signal);
		font-weight: 700;
	}
	.objectives li.met {
		color: var(--ink-2);
	}
	.wirelog {
		list-style: none;
		padding: 10px 12px;
		margin: 0;
		background: var(--lamp);
		color: #2a2410;
		font-size: 0.88rem;
	}
	.wirelog li {
		padding: 3px 0;
		border-bottom: 1px dashed #c9b471;
	}
	.wirelog li.bad {
		color: #7d2121;
	}
	.wirelog li.warn {
		color: #6b4310;
	}
	.wirelog .t {
		margin-right: 6px;
		opacity: 0.7;
	}
	.key {
		list-style: none;
		margin: 10px 0 0;
		display: flex;
		flex-wrap: wrap;
		gap: 6px 16px;
	}
	.key li {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.key svg {
		width: 24px;
		height: 24px;
		flex: none;
		overflow: visible;
	}
	.k-ring {
		fill: none;
		stroke-width: 2.6;
	}
	.k-from {
		stroke: var(--signal);
	}
	.k-to {
		stroke: var(--brass);
	}
	.k-wait {
		stroke: var(--ink);
	}
	.k-outer {
		stroke-width: 1.6;
	}
	/* The route takes each line's own colour on the map, so the key shows the stroke in ink. */
	.k-line {
		stroke: var(--ink);
		stroke-width: 5;
		stroke-linecap: round;
	}
	.k-lamp {
		fill: var(--lamp);
		stroke: var(--signal);
		stroke-width: 2.4;
	}
	.k-crate {
		fill: var(--brass);
		stroke: var(--slate);
		stroke-width: 1.2;
	}
	.k-branch {
		fill: var(--paper);
		stroke: var(--ink);
		stroke-width: 2;
	}
	.transit {
		list-style: none;
		margin: 0 0 16px;
		padding: 0;
		border-top: 2px solid var(--ink);
	}
	.transit-row {
		display: grid;
		grid-template-columns: 10px auto minmax(0, 1fr) minmax(104px, auto);
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 12px 2px;
		border: 0;
		border-bottom: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
		background: transparent;
		color: var(--ink);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.transit-row .flag {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--signal);
	}
	.transit-row.close .flag,
	.transit-row.lastcall .flag {
		background: var(--caution);
	}
	.transit-row.late .flag,
	.transit-row.stranded .flag {
		background: var(--oxblood);
	}
	.transit-row.night .flag {
		background: var(--slate);
	}
	.transit-row .what {
		display: grid;
		min-width: 0;
	}
	.transit-row .what b,
	.transit-row .what span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.transit-row .side {
		display: grid;
		gap: 2px;
		justify-items: end;
	}
	.transit-row .side > span:not(.spark) {
		white-space: nowrap;
	}
	.transit-row .spark {
		width: 100%;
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
	.explain {
		margin: 4px 0 8px;
	}
	.explain summary {
		cursor: pointer;
		color: var(--ink-2);
		font-size: 0.9rem;
	}
	.explain p {
		margin: 6px 0 0;
		font-size: 0.92rem;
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
		margin: 0 0 12px;
		padding: 10px 14px;
		border: 2px solid var(--brass);
		border-left-width: 6px;
		background: color-mix(in srgb, var(--lamp) 35%, transparent);
	}
	.season p {
		margin: 0;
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
	.sheet-route {
		margin: 16px 0 0;
		padding-top: 12px;
		border-top: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
	}
</style>
