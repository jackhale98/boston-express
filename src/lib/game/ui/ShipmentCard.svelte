<script lang="ts">
	// One waybill: where every crate is right now, whether it will make its window, and what to do.
	import { live } from '../../live.svelte';
	import { network } from '../../network.svelte';
	import { passport } from '../../passport.svelte';
	import { game } from '../store.svelte';
	import { activeMinutes, beatClock, projection, storyLines, trackWords, whereIs, type Shipment } from '../engine';
	import { cityPack, clientById } from '../meta';
	import { carryLeft as minutesLeft } from '#lib/hq/togo.ts';
	import Aboard from './Aboard.svelte';
	import MarginChart from './MarginChart.svelte';
	import { TONE_INK } from './storyInk';
	import StoryStrip, { placeLines } from './StoryStrip.svelte';

	let { sh, now, onfollow }: { sh: Shipment; now: number; onfollow: (f: { vehicle?: string; station?: string }) => void } = $props();

	const net = $derived(network.net!);
	const name = (id: string) => net.stations[id]?.name ?? id;
	const p = $derived.by(() => {
		void now;
		void live.updatedAt;
		return game.projection(sh);
	});
	const lots = $derived.by(() => {
		void now;
		return sh.lots.map((l) => ({ lot: l, w: whereIs(net, sh, l, live.vehicles, now) }));
	});
	const route = $derived(lots[0]?.w.stations ?? []);
	// The trip's story so far, marked on the route where each thing happened. A reroute lays a new way from where
	// the cargo was: the stations of the story before it come first.
	const story = $derived(storyLines(net, sh));
	const zone = $derived(cityPack(sh.city ?? game.state?.city).timezone);
	const before = $derived.by(() => {
		const out: string[] = [];
		for (const l of story) if (!route.includes(l.station) && !out.includes(l.station)) out.push(l.station);
		return out;
	});
	const path = $derived([...before, ...route]);
	const placed = $derived(placeLines(path, story));
	let picked = $state<number | null>(null);
	const pickedLines = $derived(picked === null ? [] : story.filter((l, k) => placed[k] === picked && l.code !== 'k'));
	const client = $derived(sh.contract.client ? clientById(cityPack(sh.city ?? game.state?.city), sh.contract.client) : undefined);
	const elapsed = $derived(Math.round(activeMinutes(sh, now)));
	const strandedRoutes = $derived([...new Set(sh.lots.filter((l) => l.state === 'waiting' || l.state === 'handling').map((l) => l.legs[l.leg].routeId))]);
	const statusClass = $derived(p ? p.status : 'ontrack');
	/** What happened when the player asked for another way: said right here, not somewhere off screen. */
	let rerouteNote = $state('');
	// The price of another way, worked out before the player commits: half the new route's tariff.
	const canReroute = $derived(!!sh.stranded || (p?.status === 'late' && sh.lots.some((l) => l.state === 'waiting' || l.state === 'handling')));
	// And for cargo only running late, how much sooner the other way gets there: none quicker, no button.
	const rerouteOffer = $derived.by(() => {
		if (!canReroute) return null;
		void live.vehicles;
		const after = game.preview({ type: 'reroute', shipmentId: sh.id, avoidRoutes: strandedRoutes });
		const then = after?.shipments.find((x) => x.id === sh.id);
		if (!after || !then) return null;
		// Both ways by the timetable: the predicted next train belongs to the way it's on now.
		const was = game.state ? projection(game.state, sh, Date.now(), live.vehicles).spareMin : undefined;
		const will = projection(after, then, Date.now(), live.vehicles).spareMin;
		return { price: Math.max(0, then.tariff - sh.tariff), saves: was === undefined ? 0 : Math.round(will - was) };
	});
	const reroutePrice = $derived(rerouteOffer?.price ?? null);
	// A messenger job: the player's own check-ins move it (engine/messenger.ts).
	const carryAt = $derived(sh.carry ? (sh.carry.stage === 'pickup' ? sh.contract.from : sh.contract.to) : null);
	const carryLeft = $derived((void now, minutesLeft(sh, now)));
	let checking = $state(false);
	let quitting = $state(false);
	let checkNote = $state('');
	async function checkInHere() {
		if (!carryAt) return;
		checking = true;
		checkNote = '';
		try {
			const r = await passport.reach(net, carryAt);
			if (!r.ok) {
				checkNote = `Your phone puts you about ${r.distanceKm < 1 ? `${Math.round(r.distanceKm * 100) * 10} m` : `${r.distanceKm.toFixed(1)} km`} from ${name(carryAt)}. Check in on the platform or at the entrance.`;
				return;
			}
			if (game.dispatch({ type: 'check-in', shipmentId: sh.id, station: carryAt })) passport.stamp(carryAt);
			else checkNote = game.message;
		} catch (e) {
			checkNote = (e as GeolocationPositionError).code === 1 ? 'Location permission was declined.' : 'Your location is unavailable right now. Try again in a moment.';
		} finally {
			checking = false;
		}
	}
	function tryReroute() {
		rerouteNote = game.dispatch({ type: 'reroute', shipmentId: sh.id, avoidRoutes: strandedRoutes })
			? ''
			: game.message || 'No other way round right now. Wait it out.';
	}
</script>

<article class="waybill {statusClass}">
	<p class="trip">
		<a class="stn" href="#/station/{sh.contract.from}">{name(sh.contract.from)}</a> to <b><a class="stn" href="#/station/{sh.contract.to}">{name(sh.contract.to)}</a></b>{#if sh.contract.via}, dropping first at <a class="stn" href="#/station/{sh.contract.via}">{name(sh.contract.via)}</a>{/if}.
		{#if client}<span class="muted">For {client.name}.</span>{/if}
	</p>
	{#if p}
		<p class="pays">
			{#if p.pay >= p.fullPay}Pays <b class="num">${p.pay}</b> on time{#if p.latePay !== undefined}, <span class="num">${p.latePay}</span> if late{/if}.{:else}Pays about <b class="num">${p.pay}</b> the way it’s going, <span class="num">${p.fullPay}</span> on time.{/if}
			{#if !sh.carry}<span class="small muted"><span class="num">${sh.tariff}</span> tariff already paid.</span>{/if}
		</p>
	{:else if !sh.carry}
		<p class="pays small muted"><span class="num">${sh.tariff}</span> tariff already paid.</p>
	{/if}
	{#if sh.cracked}
		<p class="small cracked">{sh.cracked === 1 ? 'One crate' : `${sh.cracked} crates`} of {sh.contract.crates} cracked on the way, and won’t be paid for.</p>
	{/if}

	{#if sh.carry && carryAt}
		<div class="carry-box">
			{#if sh.carry.stage === 'pickup'}
				<p><b>Waiting for you at {name(carryAt)}.</b> <span class="small">Pick it up within {carryLeft} min; the {sh.window} min start when you check in.</span></p>
			{:else}
				<p>
					<b>With you, bound for {name(carryAt)}.</b>
					<span class="small">{carryLeft >= 0 ? `${carryLeft} of ${sh.window} min left.` : `${-carryLeft} min over; it still pays, a little less each minute.`}</span>
				</p>
			{/if}
			{#if sh.carry.stage === 'riding'}
				<Aboard {sh} {now} />
			{/if}
			<button class="btn primary" onclick={checkInHere} disabled={checking}>{checking ? 'Finding you…' : `Check in at ${name(carryAt)}`}</button>
			{#if checkNote}<p class="small note" role="status">{checkNote}</p>{/if}
			<p class="quit">
				{#if quitting}
					<span class="small">Give it back unpaid?</span>
					<button class="btn small" onclick={() => game.dispatch({ type: 'give-up', shipmentId: sh.id })}>Give it up</button>
					<button class="btn small" onclick={() => (quitting = false)}>Keep it</button>
				{:else}
					<button class="linkish small" onclick={() => (quitting = true)}>Give up this job</button>
				{/if}
			</p>
		</div>
	{/if}

	{#if p}
		<p class="track {p.status}" role="status">
			<span class="flag" aria-hidden="true"></span>
			<b>{trackWords(p)}.</b>
			{#if p.status === 'night' || p.status === 'silent'}
				<span class="small">{elapsed} of {sh.window} min used.</span>
			{:else if p.status !== 'stranded'}
				<span class="small">
					Arrives in {p.lowMin === p.highMin ? `about ${p.etaMin}` : `${p.lowMin} to ${p.highMin}`} min{p.live ? ', from live predictions' : ''}.
					{elapsed} of {sh.window} min used.
				</span>
			{/if}
		</p>
	{/if}

	<MarginChart points={sh.margin ?? []} size="card" />

	<!-- The route as a row of stations, with each lot where it is and the trip's story marked where it happened. -->
	{#if path.length > 1 && !sh.carry}
		<StoryStrip
			stations={path}
			{name}
			lines={story}
			crates={lots.map(({ lot, w }) => ({ index: before.length + w.index, moving: lot.state === 'riding', title: `${lot.crates} crates` }))}
			via={sh.contract.via}
			{picked}
			onpick={(i) => (picked = picked === i ? null : i)}
			label="Route progress: {lots.map((x) => x.w.text).join('. ')}"
		/>
		{#if pickedLines.length}
			<ul class="told" aria-live="polite">
				{#each pickedLines as l, k (k)}
					<li title={l.text} style:--tone={TONE_INK[l.tone]} class={l.tone}><span class="pip" aria-hidden="true"></span><b>{l.short}</b><span class="num muted">{beatClock(l, zone)}</span></li>
				{/each}
			</ul>
		{/if}
	{/if}

	<ul class="lots" hidden={!!sh.carry}>
		{#each lots as { lot, w } (lot.id)}
			<li>
				<span>{lots.length > 1 ? `${lot.crates} crates: ` : ''}{w.text}.{#if w.next && lot.state === 'riding'}{' '}Next stop {w.next}{w.stopsLeft > 1 ? `, ${w.stopsLeft} stops to go` : ''}.{/if}</span>
				{#if lot.state !== 'delivered'}
					<button class="link" onclick={() => onfollow(w.follow)}>Show on map</button>
				{/if}
			</li>
		{/each}
	</ul>

	{#if sh.stranded}
		<p class="held">{sh.stranded}</p>
		<button class="btn small" onclick={tryReroute}>Reroute around it{#if reroutePrice !== null} for ${reroutePrice}{/if}</button>
	{:else if p?.status === 'late' && rerouteOffer && rerouteOffer.saves > 0}
		<button class="btn small" onclick={tryReroute}>Another way, about {rerouteOffer.saves} min sooner, for ${rerouteOffer.price}</button>
	{/if}
	{#if rerouteNote}<p class="reroute-note" role="status">{rerouteNote}</p>{/if}
</article>

<style>
	.carry-box {
		margin: 8px 0;
	}
	.carry-box p {
		margin: 0 0 8px;
	}
	.quit {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 10px !important;
	}
	.linkish {
		background: none;
		border: 0;
		padding: 0;
		color: inherit;
		text-decoration: underline;
		cursor: pointer;
		font: inherit;
	}
	.note {
		color: var(--oxblood);
		font-weight: 600;
	}
	.reroute-note {
		margin: 8px 0 0;
		color: var(--oxblood);
		font-weight: 600;
	}
	.waybill {
		border: 2px solid var(--ink);
		padding: 10px 12px 12px;
		margin-bottom: 12px;
		background: var(--paper);
		border-left-width: 6px;
	}
	.waybill.ontrack {
		border-left-color: var(--signal);
	}
	.waybill.close,
	.waybill.lastcall {
		border-left-color: var(--caution);
	}
	.waybill.night,
	.waybill.silent {
		border-left-color: var(--slate);
	}
	.waybill.late,
	.cracked {
		color: var(--caution);
		margin-top: 0.15rem;
	}
	.waybill.stranded {
		border-left-color: var(--oxblood);
	}
	.trip {
		margin-bottom: 6px;
	}
	.pays {
		margin: 0 0 8px;
	}
	.track {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 8px;
		margin: 6px 0 8px;
	}
	.track .flag {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		flex: none;
		align-self: center;
	}
	.track.ontrack {
		color: var(--signal);
	}
	.track.ontrack .flag {
		background: var(--signal);
	}
	.track.close {
		color: var(--caution);
	}
	.track.close .flag {
		background: var(--caution);
		border-radius: 1px;
	}
	.track.lastcall {
		color: var(--caution);
	}
	.track.lastcall .flag {
		background: var(--caution);
		border-radius: 50% 50% 0 0;
	}
	.track.silent .flag {
		background: var(--slate);
	}
	.track.night .flag {
		background: var(--slate);
		border-radius: 50% 50% 50% 0;
	}
	.track.late,
	.track.stranded {
		color: var(--oxblood);
	}
	.track.late .flag,
	.track.stranded .flag {
		background: var(--oxblood);
		border-radius: 0;
		transform: rotate(45deg);
	}
	.track .small {
		color: var(--ink-2);
	}
	/* A mark tapped: what happened there, a label each, with the time. */
	.told {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: 2px 14px;
		padding: 0;
		margin: 2px 0 4px;
	}
	.told li {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 0.85rem;
	}
	.told b {
		font-weight: 600;
	}
	.told li:not(.info) b {
		color: var(--tone);
	}
	.told .pip {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		border: 2px solid var(--tone);
		background: var(--tone);
	}
	.told li.info .pip {
		background: var(--paper);
	}
	.lots {
		list-style: none;
		padding: 0;
		margin: 6px 0;
	}
	.lots li {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 10px;
		padding: 4px 0;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		color: var(--ink);
		text-decoration: underline;
		text-decoration-color: var(--brass);
		text-underline-offset: 3px;
		cursor: pointer;
		white-space: nowrap;
		font: inherit;
		font-size: 0.9rem;
	}
	.held {
		color: var(--oxblood);
		font-style: italic;
	}
</style>
