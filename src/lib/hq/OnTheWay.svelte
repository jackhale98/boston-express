<script lang="ts">
	// The loading dock: the work under way and what was delivered lately (the telegraph's log is in its room). Moved
	// from the Office's old In transit tab. On a wide screen the list and the map sit side by side.
	import { onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { clockWords } from '#lib/feed.ts';
	import { clockWords as clockAt } from '#lib/game/engine/clock.ts';
	import RailMap, { type Mark, type MapLeg } from '#lib/components/RailMap.svelte';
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
	import { CARGO, SERVICE, storyLines, whereIs, type StoryLine } from '#lib/game/engine.ts';
	import { CITIES, modesFor } from '#lib/game/meta.ts';
	import { goToCity } from '#lib/goto.ts';
	import { jump } from '#lib/jump.svelte.ts';
	import { scrollPageTo } from '#lib/scroller.ts';
	import { WIDE } from '#lib/wide.ts';
	import { desk } from './desk.svelte.ts';
	import { carryLeft, toGo } from './togo.ts';
	import { guide } from '#lib/guide.svelte.ts';
	import { jobOf, JOBS, ON_THE_WAY, TELEGRAPH } from './nav.ts';
	import ScreenHead from './ScreenHead.svelte';

	const net = $derived(desk.net!);
	const s = $derived(desk.s);
	const name = desk.name;
	const city = $derived(desk.city);
	const tier = $derived(desk.tier);
	const active = $derived(desk.active);
	const elsewhere = $derived(desk.elsewhere);
	const done = $derived(desk.done);
	const wide = new MediaQuery(WIDE, false);

	// ---- the map: the work under way ----
	let follow = $state<{ vehicle?: string; station?: string } | null>(null);
	const marks = $derived.by(() => {
		const m: Mark[] = [];
		for (const b of s?.branches ?? []) m.push({ station: b.station, kind: b.room ? 'agency' : 'branch' });
		for (const sh of active) {
			m.push({ station: sh.contract.from, kind: 'origin' }, { station: sh.contract.to, kind: 'dest' });
			for (const l of sh.lots) if (l.state === 'waiting' || l.state === 'handling') m.push({ station: l.at, kind: sh.stranded ? 'stranded' : 'cargo' });
		}
		return m;
	});
	// Each shipment's way across the map: the part still to ride in its line colours, the part behind it faint. The leg
	// under way carries what rides it, and the map splits it there.
	const inTransitRoute = $derived(transitLegs(active));
	function transitLegs(list: typeof active) {
		const out: MapLeg[] = [];
		const seen = new Set<string>();
		for (const sh of list)
			for (const lot of sh.lots)
				lot.legs.forEach((l, i) => {
					if (l.stops.length < 2) return;
					const faded = lot.state === 'delivered' || i < lot.leg;
					const v = i === lot.leg && lot.state === 'riding' && lot.vehicleId !== 'messenger' ? lot.vehicleId : undefined;
					const key = `${sh.id}|${l.routeId}|${l.stops[0]}|${l.stops.at(-1)}|${faded}|${v === 'cart' ? lot.id : v}`;
					if (seen.has(key)) return;
					seen.add(key);
					const label = sh.carry ? cargoTitle(sh.contract) : `${lot.crates} ${sh.contract.goods}`;
					out.push({
						...l,
						faded,
						ride: !v
							? undefined
							: v === 'cart'
								? { id: `${sh.id}|${lot.id}`, label, done: Math.max(0, Math.min(1, (now - (lot.boardedAt ?? now)) / 60_000 / Math.max(1, lot.rideMinutes ?? l.minutes))) }
								: { id: v, vehicle: v, label, seen: lot.seen?.at(-1) }
					});
				});
		return out;
	}
	const anyWaiting = $derived(active.some((sh) => sh.lots.some((l) => l.state === 'waiting' || l.state === 'handling')));
	const mapFocus = $derived(active.length ? [...new Set(inTransitRoute.flatMap((l) => l.stops))] : []);
	const anyAboard = $derived(inTransitRoute.some((l) => l.ride));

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
			const left = carryLeft(sh, now);
			if (sh.carry.stage === 'pickup') return `${left} min to pick up`;
			return left >= 0 ? `${left} min left` : `${-left} min over`;
		}
		return toGo(projections.get(sh.id));
	}
	function spareWords(sh: (typeof active)[number]) {
		const p = projections.get(sh.id);
		if (!p || p.status === 'silent') return '';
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
	$effect(() => {
		guide.waybill = !!opened;
		jump.shown = opened?.id ?? null;
		if (opened) guide.saw();
		return () => {
			guide.waybill = false;
			jump.shown = null;
		};
	});
	/** On a wide screen the shipment opens over the list and the map beside it turns to it alone. */
	const alone = $derived(wide.current && !!opened);
	let listEl = $state<HTMLElement>();
	$effect(() => {
		if (opened) follow = null;
	});
	/** A finished shipment's story told again, in a sheet opened from Recently delivered. */
	let storyId = $state<string | null>(null);
	const storyOf = $derived(storyId ? (s?.shipments.find((x) => x.id === storyId) ?? null) : null);
	let lastStory: Shipment | null = null;
	const storySh = $derived.by(() => (storyOf ? (lastStory = storyOf) : lastStory));
	// Another page (a car's waybill) or a notification asked for one of these jobs: open its waybill, or the trip's story
	// once it is delivered, in whichever city it rides.
	$effect(() => {
		const want = jump.job;
		const sh = want ? s?.shipments.find((x) => x.id === want) : undefined;
		if (!sh) return;
		if (desk.cityOf(sh) !== city.id) return void untrack(() => goToCity(desk.cityOf(sh)));
		jump.job = null;
		asked = sh.id;
		if (sh.status === 'active') openId = sh.id;
	});
	/** Asked for by a notification that may be ahead of this device: when the save catches up and it's in, its story opens. */
	let asked = $state<string | null>(null);
	$effect(() => {
		const sh = asked ? s?.shipments.find((x) => x.id === asked) : undefined;
		if (!sh || sh.status === 'active') return;
		asked = null;
		openId = null;
		if (sh.story?.length) storyId = sh.id;
	});
	// The address with a shipment in it goes back to the screen's own first, so Close or back leaves the list.
	function fromAddress() {
		const want = jobOf(location.hash);
		if (want) goto(ON_THE_WAY, { shallow: true, replace: true, state: {} }).then(() => (jump.job = want));
	}
	onMount(() => {
		fromAddress();
		addEventListener('hashchange', fromAddress);
		return () => removeEventListener('hashchange', fromAddress);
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
				marks={alone ? openedMapMarks : marks}
				route={alone ? openedRoute : inTransitRoute}
				focus={alone ? openedFocus : mapFocus}
				{alone}
				onstation={(id) => goto(`#/station/${id}`)}
				quiet
				cooperative
				withCommuter
				withBoats={modesFor(city, tier).includes('ferry')}
				{follow}
			/>
			<!-- A key to the map, drawn with the map's own marks, naming only what this view shows. -->
			<ul class="key small pad-x" aria-label="Map key">
				{#if active.length}
					<li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" class="k-ring k-from" /></svg>Picked up</li>
					<li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" class="k-ring k-to" /><circle cx="12" cy="12" r="10" class="k-ring k-to k-outer" /></svg>Delivering to</li>
					<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h20" class="k-line" /></svg>Still to ride</li>
					{#if anyAboard}<li>
						<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" class="k-lamp" /><rect x="8" y="8" width="8" height="8" class="k-crate" /></svg>Your cargo aboard
					</li>{/if}
					{#if anyWaiting}
						<li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" class="k-ring k-wait" stroke-dasharray="4 2.6" /></svg>Waiting to board</li>
					{/if}
				{/if}
			</ul>
		</div>
		<section class="pad otw-list" bind:this={listEl}>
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
					{#each active as sh, i (sh.id)}
						{@const p = projections.get(sh.id)}
						<li>
							<button class="transit-row {p?.status ?? 'ontrack'}" class:hand={!!sh.carry} data-point={i ? undefined : guide.at('waybill')} onclick={() => (openId = sh.id)} aria-haspopup="dialog">
								<span class="flag" aria-hidden="true"></span>
								<CargoIcon kind={sh.contract.kind} size={26} />
								<span class="what">
									{#if sh.carry}<span class="yours">In your hands</span>{/if}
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
			<Sheet open={!!opened} onclose={() => ((openId = null), (asked = null))} label={opened ? cargoTitle(opened.contract) : 'Shipment'} over={listEl}>
				{#snippet head()}{#if cardSh}
					<span class="way-head">
						<CargoIcon kind={cardSh.contract.kind} size={28} />
						<span class="what">
							<b>{cargoTitle(cardSh.contract)}</b>
							<span class="small muted">{CARGO[cardSh.contract.kind].label}{cardSh.service && cardSh.service !== 'standard' ? `, ${SERVICE[cardSh.service].name.toLowerCase()}` : ''}</span>
						</span>
						<span class="side num"><b>{toGoWords(cardSh)}</b><span class="small muted">{spareWords(cardSh)}</span></span>
					</span>
				{/if}{/snippet}
				{#if opened}
					{#if !wide.current}<div class="sheet-map">
						<RailMap
							height="30vh"
							marks={openedMapMarks}
							route={openedRoute}
							focus={openedFocus}
							alone
							onstation={(id) => goto(`#/station/${id}`)}
							quiet
							cooperative
							withCommuter
							withBoats={modesFor(city, tier).includes('ferry')}
						/>
					</div>{/if}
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
							drop={opened.contract.via}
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
			{#if s.log[0]}
				<!-- The latest from the wire; the whole log is in the telegraph room. -->
				<a class="wire" class:bad={s.log[0].kind === 'bad'} href={TELEGRAPH}>
					<span class="t num">{clockAt(s.log[0].t, city.timezone)}</span>
					<span class="w-text">{s.log[0].text}</span>
					<span class="w-more">The wire</span>
				</a>
			{/if}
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
	/* The open shipment's name and time to go, beside Close. */
	.way-head {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		flex: 1;
		line-height: 1.25;
	}
	.way-head .side {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		margin-left: auto;
		padding-right: 10px;
		white-space: nowrap;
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
	/* The telegraph strip, as under the building: the latest line, a tap to the log. */
	.wire {
		display: flex;
		align-items: baseline;
		gap: 10px;
		min-height: 44px;
		margin-top: 20px;
		padding: 10px 12px;
		background: var(--slate);
		color: var(--lamp);
		text-decoration: none;
		font-size: 0.92rem;
		line-height: 1.3;
	}
	.wire.bad {
		border-left: 5px solid var(--oxblood);
	}
	.wire .t,
	.w-more {
		flex: none;
		font-family: var(--display);
		font-weight: 700;
		color: color-mix(in srgb, var(--brass) 50%, var(--lamp));
	}
	.w-more {
		margin-left: auto;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.w-text {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.the-trip {
		margin-left: auto;
		white-space: nowrap;
		text-decoration: underline;
		text-decoration-color: var(--brass);
		text-underline-offset: 3px;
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
	/* The job the player carries: the one that needs them. */
	.transit-row.hand {
		padding: 12px 8px;
		border: 2px solid var(--brass);
		background: color-mix(in srgb, var(--lamp) 30%, var(--paper));
	}
	.yours {
		font-family: var(--display);
		font-weight: 800;
		font-size: 0.85rem;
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
	.transit-row.night .flag,
	.transit-row.silent .flag {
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
