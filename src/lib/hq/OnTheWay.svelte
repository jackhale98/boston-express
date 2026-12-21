<script lang="ts">
	// The loading dock: the work under way, what was delivered lately, and the telegraph's log. Moved from the
	// Office's old In transit tab (and the Ledger's telegraph). On a wide screen the list and the map sit side by side.
	import { MediaQuery } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { clockWords } from '#lib/feed.ts';
	import RailMap, { type Mark } from '#lib/components/RailMap.svelte';
	import type { Leg } from '#lib/game/routing.ts';
	import { live } from '#lib/live.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import ShipmentCard from '#lib/game/ui/ShipmentCard.svelte';
	import MarginChart from '#lib/game/ui/MarginChart.svelte';
	import TripStory from '#lib/game/ui/TripStory.svelte';
	import Sheet from '#lib/game/ui/Sheet.svelte';
	import RouteLadder from '#lib/components/RouteLadder.svelte';
	import CargoIcon from '#lib/game/ui/CargoIcon.svelte';
	import { cargoTitle } from '#lib/game/engine/messenger.ts';
	import type { Shipment } from '#lib/game/engine/types.ts';
	import { storyLines, whereIs, type StoryLine } from '#lib/game/engine.ts';
	import { CITIES, modesFor } from '#lib/game/meta.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import { goToCity } from '#lib/goto.ts';
	import { jump } from '#lib/jump.svelte.ts';
	import { scrollPageTo } from '#lib/scroller.ts';
	import { WIDE } from '#lib/wide.ts';
	import { desk } from './desk.svelte.ts';
	import { JOBS } from './nav.ts';
	import ScreenHead from './ScreenHead.svelte';

	const net = $derived(desk.net!);
	const s = $derived(desk.s);
	const name = desk.name;
	const city = $derived(desk.city);
	const tier = $derived(desk.tier);
	const active = $derived(desk.active);
	const elsewhere = $derived(desk.elsewhere);
	const done = $derived(desk.done);
	const cityOf = desk.cityOf;
	const wide = new MediaQuery(WIDE, false);

	// ---- the map: the work under way ----
	let follow = $state<{ vehicle?: string; station?: string } | null>(null);
	const marks = $derived.by(() => {
		const m: Mark[] = [];
		for (const b of s?.branches ?? []) m.push({ station: b.station, kind: 'branch' });
		for (const sh of active) {
			m.push({ station: sh.contract.from, kind: 'origin' }, { station: sh.contract.to, kind: 'dest' });
			for (const l of sh.lots) if (l.state === 'waiting' || l.state === 'handling') m.push({ station: l.at, kind: sh.stranded ? 'stranded' : 'cargo' });
		}
		return m;
	});
	// Each shipment's way across the map: the part still to ride in its line colours, the part behind it faint.
	const inTransitRoute = $derived(transitLegs(active));
	function transitLegs(list: typeof active) {
		const out: (Leg & { faded?: boolean })[] = [];
		const seen = new Set<string>();
		const push = (shId: string, l: Leg, faded: boolean) => {
			if (l.stops.length < 2) return;
			const key = `${shId}|${l.routeId}|${l.stops[0]}|${l.stops.at(-1)}|${faded}`;
			if (seen.has(key)) return;
			seen.add(key);
			out.push({ ...l, faded });
		};
		for (const sh of list)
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
	}
	const anyWaiting = $derived(active.some((sh) => sh.lots.some((l) => l.state === 'waiting' || l.state === 'handling')));
	const mapFocus = $derived(active.length ? [...new Set(inTransitRoute.flatMap((l) => l.stops))] : []);
	const cargoOf = (list: typeof active) =>
		list.flatMap((sh) =>
			sh.lots.filter((l) => l.state === 'riding' && l.vehicleId && l.vehicleId !== 'cart').map((l) => ({ vehicle: l.vehicleId!, label: `${l.crates} ${sh.contract.goods}` }))
		);
	const cargo = $derived(cargoOf(active));
	const anyAboard = $derived(cargo.length > 0);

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
	// The open shipment alone on the sheet's map: its way in line colours, where it starts and ends, any lot waiting
	// at a station, and its cargo aboard a train.
	const openedRoute = $derived(cardSh ? transitLegs([cardSh]) : []);
	const openedMapMarks = $derived.by(() => {
		const m: Mark[] = [];
		const sh = cardSh;
		if (!sh) return m;
		m.push({ station: sh.contract.from, kind: 'origin' }, { station: sh.contract.to, kind: 'dest' });
		if (sh.contract.via) m.push({ station: sh.contract.via, kind: 'here' });
		for (const l of sh.lots) if (l.state === 'waiting' || l.state === 'handling') m.push({ station: l.at, kind: sh.stranded ? 'stranded' : 'cargo' });
		return m;
	});
	const openedFocus = $derived(cardSh ? [...new Set([cardSh.contract.from, cardSh.contract.to, ...openedRoute.flatMap((l) => l.stops)])] : []);
	const openedCargo = $derived(cardSh ? cargoOf([cardSh]) : []);
	/** A finished shipment's story told again, in a sheet opened from Recently delivered or the telegraph. */
	let storyId = $state<string | null>(null);
	const storyOf = $derived(storyId ? (s?.shipments.find((x) => x.id === storyId) ?? null) : null);
	let lastStory: Shipment | null = null;
	const storySh = $derived.by(() => (storyOf ? (lastStory = storyOf) : lastStory));
	/** A delivery the telegraph reports, still kept, in the city on screen: its story can be told again. */
	const replayable = (id: string | undefined) => (id ? s?.shipments.find((x) => x.id === id && x.status === 'delivered' && cityOf(x) === view.id && !!x.story?.length) : undefined);
	// Another page (a car's waybill) asked for one of these jobs: open its waybill.
	$effect(() => {
		const want = jump.job;
		if (!want || !active.some((x) => x.id === want)) return;
		jump.job = null;
		openId = want;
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

	let notifyState = $state(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
	async function askNotify() {
		if (typeof Notification === 'undefined') return;
		notifyState = await Notification.requestPermission();
	}
</script>

<ScreenHead title="On the way">
	{#if s}<span class="num">{active.length}</span><span class="small">on the way</span>{/if}
</ScreenHead>

{#if !s}
	<section class="pad"><p class="muted">Opening the express office…</p></section>
{:else}
	<div class="otw" class:wide={wide.current}>
		<div class="otw-map">
			<RailMap
				height={wide.current ? 'calc(100dvh - var(--mast-h, 60px) - var(--nav-h) - 120px)' : '38vh'}
				{marks}
				route={inTransitRoute}
				focus={mapFocus}
				onstation={(id) => goto(`#/station/${id}`)}
				quiet
				cooperative
				withCommuter
				withBoats={modesFor(city, tier).includes('ferry')}
				{follow}
				{cargo}
			/>
			<!-- A key to the map, drawn with the map's own marks, naming only what this view shows. -->
			<ul class="key small pad-x" aria-label="Map key">
				{#if active.length}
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
		</div>
		<section class="pad otw-list">
			{#each elsewhere as [c, n] (c)}
				<p class="elsewhere">
					{n}
					{n === 1 ? 'shipment is' : 'shipments are'} riding in {CITIES[c]?.name ?? c}.
					<button class="btn small" onclick={() => goToCity(c)}>Go to {CITIES[c]?.name ?? c}</button>
				</p>
			{/each}
			{#if active.length === 0}
				<p class="muted">Nothing on the rails.</p>
				<a class="btn" href={JOBS}>See today’s jobs</a>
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
					<div class="sheet-map">
						<RailMap
							height="30vh"
							marks={openedMapMarks}
							route={openedRoute}
							focus={openedFocus}
							onstation={(id) => goto(`#/station/${id}`)}
							quiet
							cooperative
							withCommuter
							withBoats={modesFor(city, tier).includes('ferry')}
							cargo={openedCargo}
						/>
					</div>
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
							zone={city.timezone}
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
		</section>
	</div>
	<Sheet open={!!storyOf} onclose={() => (storyId = null)} label={storySh ? `The trip: ${cargoTitle(storySh.contract)}` : 'The trip'}>
		{#snippet head()}{#if storySh}<span class="story-head">{@render delivered(storySh)}</span>{/if}{/snippet}
		{#if storySh}<TripStory sh={storySh} />{/if}
	</Sheet>
{/if}

{#snippet delivered(sh: Shipment)}
	<CargoIcon kind={sh.contract.kind} size={20} />
	<span>{sh.contract.goods} to {name(sh.contract.to)}: <b class="num">${sh.payout}</b> <span class="muted">{sh.onTime ? 'on time' : 'late'}</span></span>
{/snippet}

<style>
	/* Tablet landscape and desktop: the list on the left, the map beside it. */
	.sheet-map {
		margin: 0 -16px 10px;
		/* The map's layers stay under the sheet's header. */
		position: relative;
		z-index: 0;
		isolation: isolate;
	}
	.otw.wide {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
		align-items: start;
	}
	.otw.wide .otw-map {
		position: sticky;
		top: 56px;
		order: 2;
		padding-top: 12px;
	}
	.pad {
		padding: 16px;
	}
	.head {
		padding-bottom: 8px;
	}
	.pad-x {
		padding: 6px 16px 0;
		margin: 0;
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
	.done li {
		display: flex;
		align-items: center;
		gap: 8px;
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
	.story-head {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.what {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.job.live {
		border-color: var(--harbor);
		border-left-width: 8px;
	}
	.job.branch {
		border-style: double;
		border-width: 4px;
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
	.sheet-route {
		margin: 16px 0 0;
		padding-top: 12px;
		border-top: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
	}
</style>
