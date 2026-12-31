<script lang="ts">
	// Which train the player carrying a job is on, and the one they change to: a button for each line of the trip, then
	// that line's trains. Saying so lets the job be followed like any other (engine/messenger.ts, boardTrain).
	import Chip from '#lib/components/Chip.svelte';
	import { haversineKm } from '../../geo';
	import { live } from '../../live.svelte';
	import { network } from '../../network.svelte';
	import { placeWords } from '../../trainplace.ts';
	import type { Vehicle } from '../../feed.ts';
	import type { Shipment } from '../engine';
	import { game } from '../store.svelte';
	import { otherTrains, plannedLines, type AboardTrain } from './aboard.ts';

	let { sh, now }: { sh: Shipment; now: number } = $props();

	const net = $derived(network.net!);
	const name = (id: string) => net.stations[id]?.name ?? id;
	const lineOf = (id: string) => net.routes.find((r) => r.id === id);
	const lot = $derived(sh.lots[0]);
	/** The train said to be ridden; `on` is what the feed knows of it now. */
	const said = $derived(!!lot.vehicleId && lot.vehicleId !== 'messenger');
	const on = $derived.by(() => (void live.updatedAt, said ? live.vehicles[lot.vehicleId!] : undefined));
	const vehicles = $derived.by(() => (void live.updatedAt, Object.values(live.vehicles)));
	const lines = $derived(plannedLines(lot, vehicles));
	const others = $derived(otherTrains(net, lot, vehicles));
	/** Aboard already, or on a later leg: the line lit. */
	const lit = $derived(said || lot.leg > 0 ? lot.leg : -1);

	/** The line whose trains are listed: a leg's number, the others, or none. Before a train is named, the first line's. */
	let picked = $state<number | 'other' | null>(null);
	const open = $derived(picked ?? (said ? null : (lines.find((l) => l.leg! >= lot.leg)?.leg ?? null)));
	const listed = $derived<AboardTrain[]>(open === 'other' ? others : open === null ? [] : (lines.find((l) => l.leg === open)?.trains ?? []));
	let all = $state(false);
	const FEW = 5;
	const shown = $derived(all ? listed : listed.slice(0, FEW));
	let note = $state('');

	function pick(x: number | 'other') {
		picked = open === x && said ? null : x;
		all = false;
		note = '';
	}
	function board(t: AboardTrain) {
		if (game.dispatch({ type: 'board', shipmentId: sh.id, vehicleId: t.v.id, label: t.v.label, routeId: t.v.routeId, ...(t.at ? { at: t.at } : {}) })) {
			picked = null;
			all = false;
			note = '';
		} else note = game.message;
	}

	// Where a train is, as a rider sees it. A train held just past a platform still reports itself on its way to the
	// next one, so one within a platform's length of a station is said to be at it; an old report says its age.
	function where(v: Vehicle): string {
		const near = () => Object.entries(net.stations).find(([, st]) => st.routes.includes(v.routeId) && haversineKm(st.lat, st.lon, v.lat, v.lon) < 0.3)?.[0];
		const age = Math.round((Date.now() - v.updatedAt) / 60_000);
		const st = v.stop ? null : near();
		const place = (v.stop ? placeWords(net, v, now) : st ? `at ${name(st)}` : null) ?? 'on the line';
		return `${place.charAt(0).toUpperCase()}${place.slice(1)}${age >= 3 ? `, heard ${age} min ago` : ''}`;
	}
</script>

<div class="aboard">
	<b class="ask" id="ask-{sh.id}">{said ? 'You’re on' : 'Which train are you on?'}</b>
	{#if said}
		<p class="on">
			<Chip id={on?.routeId ?? lot.legs[lot.leg].routeId} link={false} />
			<span>
				<b>{on?.headsign ? `To ${on.headsign}` : lineOf(lot.legs[lot.leg].routeId)?.name}</b>
				{#if on}<span class="small muted">{where(on)}</span>{/if}
			</span>
		</p>
	{/if}
	<div class="lines" role="group" aria-label={said ? 'Changed trains' : 'Your line'}>
		{#if said}<span class="small muted changed">Changed?</span>{/if}
		{#each lines as l (l.leg)}
			<button type="button" class="line" class:lit={l.leg === lit} aria-expanded={open === l.leg} onclick={() => pick(l.leg!)}>
				<Chip id={l.routeId} link={false} />{lineOf(l.routeId)?.name ?? l.routeId}
			</button>
		{/each}
		{#if others.length}<button type="button" class="line" aria-expanded={open === 'other'} onclick={() => pick('other')}>Other</button>{/if}
	</div>
	{#if open !== null}
		<ul class="trains">
			{#each shown as t (t.v.id)}
				<li>
					<button type="button" onclick={() => board(t)}>
						<Chip id={t.v.routeId} link={false} />
						<span><b>{t.v.headsign ? `To ${t.v.headsign}` : lineOf(t.v.routeId)?.name}</b><span class="small muted">{where(t.v)}</span></span>
						<span class="get">I’m on it</span>
					</button>
				</li>
			{:else}
				<li class="small muted none">None in sight yet.</li>
			{/each}
		</ul>
		{#if listed.length > shown.length}<button type="button" class="btn small" onclick={() => (all = true)}>{listed.length - shown.length} more</button>{/if}
	{/if}
	{#if note}<p class="small note" role="status">{note}</p>{/if}
</div>

<style>
	.aboard {
		display: grid;
		gap: 8px;
		margin: 0 0 12px;
	}
	.on {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 0;
	}
	.on > span:last-child,
	.trains button > span:nth-child(2) {
		display: grid;
		min-width: 0;
		line-height: 1.25;
	}
	.lines {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	.changed {
		flex-basis: 100%;
	}
	.line {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		padding: 4px 12px 4px 6px;
		border: 2px solid color-mix(in srgb, var(--ink) 35%, transparent);
		border-radius: 3px;
		background: transparent;
		color: var(--ink);
		font-family: var(--display);
		font-weight: 700;
		font-size: 1rem;
		cursor: pointer;
	}
	.line:last-child {
		padding-left: 12px;
	}
	.line.lit {
		border-color: var(--ink);
	}
	.line[aria-expanded='true'] {
		border-color: var(--ink);
		background: color-mix(in srgb, var(--lamp) 30%, var(--paper));
	}
	.trains {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--rule);
	}
	.trains li {
		border-bottom: 1px solid var(--rule);
	}
	.trains .none {
		padding: 10px 0;
	}
	.trains button {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 52px;
		padding: 6px 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.get {
		flex: none;
		margin-left: auto;
		font-family: var(--display);
		font-weight: 700;
		text-decoration: underline;
		text-decoration-color: var(--brass);
		text-underline-offset: 3px;
	}
	.note {
		margin: 0;
		color: var(--oxblood);
		font-weight: 600;
	}
</style>
