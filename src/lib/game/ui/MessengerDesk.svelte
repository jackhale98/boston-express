<script lang="ts">
	// Messenger work: the player names the trip they are about to ride, takes something to carry on it,
	// and checks in at both ends (engine/messenger.ts). Kept small on the board: one line until opened.
	import StationPicker, { type PickerLine } from '#lib/components/StationPicker.svelte';
	import { goto } from '$app/navigation';
	import { ON_THE_WAY } from '#lib/hq/nav.ts';
	import { jump } from '#lib/jump.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { passport } from '#lib/passport.svelte.ts';
	import { stampStations } from '#lib/netbuild.ts';
	import { game } from '../store.svelte';
	import { cargoTitle, carrying, messengerJobs, START_WITHIN_MIN } from '../engine/messenger';
	import type { Contract } from '../engine';
	import CargoIcon from './CargoIcon.svelte';

	let {
		name,
		lines,
		payOf,
		ontaken
	}: { name: (id: string) => string; lines: PickerLine[]; payOf: (c: Contract) => number; ontaken: (said: string) => void } = $props();

	const KEY = 'bx.ride';
	const saved = (() => {
		try {
			return JSON.parse(localStorage.getItem(KEY) ?? '{}') as { from?: string; to?: string };
		} catch {
			return {};
		}
	})();
	let from = $state(saved.from ?? '');
	let to = $state(saved.to ?? '');
	$effect(() => {
		try {
			localStorage.setItem(KEY, JSON.stringify({ from, to }));
		} catch {
			/* ignore */
		}
	});

	const net = $derived(network.net);
	// Stations that take a check-in, as for a stamp.
	const stations = $derived.by(() => {
		if (!net) return [];
		return [...stampStations(net)]
			.sort((a, b) => name(a).localeCompare(name(b)));
	});
	const valid = (id: string) => !!net?.stations[id];
	const jobs = $derived.by(() => {
		const c = game.ctx();
		if (!c || !valid(from) || !valid(to) || from === to) return [];
		return messengerJobs(c.net, c.graph, game.day, from, to).filter((j) => !game.state?.taken.includes(j.id));
	});
	const busy = $derived(game.state ? carrying(game.state) : undefined);
	let error = $state('');

	// "I'm here": the start is the station the phone finds the player at. Close stations (Park Street and
	// Downtown Crossing) can both be in reach: then the player picks. Remembered for a few minutes, so taking a
	// job straight after checks them in without asking the phone again.
	const HERE_FOR_MS = 5 * 60_000;
	let here = $state<{ station: string; at: number } | null>(null);
	let near = $state<string[]>([]);
	let finding = $state(false);
	async function findMe() {
		if (!net) return;
		finding = true;
		error = '';
		near = [];
		try {
			const r = await passport.locate(net);
			if (!r.station) {
				const d = r.distanceKm < 1 ? `${Math.round(r.distanceKm * 100) * 10} m` : `${r.distanceKm.toFixed(1)} km`;
				error = r.nearest ? `Your phone puts you about ${d} from ${name(r.nearest)}. Try again at the entrance or on the platform.` : 'No station is in reach.';
				return;
			}
			if (r.near.length > 1) near = r.near;
			setHere(r.station);
		} catch (e) {
			error = (e as GeolocationPositionError).code === 1 ? 'Location permission was declined.' : 'Your location is unavailable right now. Try again in a moment.';
		} finally {
			finding = false;
		}
	}
	function setHere(id: string) {
		from = id;
		here = { station: id, at: Date.now() };
	}

	/**
	 * Check in at the start of a job just taken: at once if the phone found the player there a moment ago,
	 * otherwise by asking it now. Says what happened, for the note the board shows.
	 */
	async function checkInAtStart(c: Contract): Promise<string> {
		const start = c.from;
		const later = `Taken. Check in at ${name(start)} within ${START_WITHIN_MIN} min to start.`;
		const sh = game.state?.shipments.find((x) => x.contract.id === c.id && x.status === 'active');
		if (!sh || !net) return later;
		let ok = !!here && here.station === start && Date.now() - here.at < HERE_FOR_MS;
		if (!ok) {
			try {
				ok = (await passport.reach(net, start)).ok;
			} catch {
				ok = false;
			}
		}
		if (!ok) return later;
		if (!game.dispatch({ type: 'check-in', shipmentId: sh.id, station: start })) return game.message || later;
		passport.stamp(start);
		return `Checked in at ${name(start)}. Clock running.`;
	}

	async function take(c: Contract) {
		error = '';
		const o = game.options(c)[0];
		if (!o) {
			error = 'No route your company can plan between those two right now.';
			return;
		}
		// A refusal pops up above the tabs (Refusal.svelte).
		if (!game.accept(c, o)) return;
		ontaken(await checkInAtStart(c));
	}
</script>

<!-- One messenger, one job at a time: while it is under way, the way back to it stands here instead. -->
{#if busy}
	<button class="desk under-way" onclick={() => ((jump.job = busy.id), goto(ON_THE_WAY))}>
		<CargoIcon kind={busy.contract.kind} size={30} />
		<span class="what"><span class="lead">{cargoTitle(busy.contract)}</span><span class="small">In your hands</span></span>
		<span class="open">Open it</span>
	</button>
{:else}
<details class="desk">
	<summary>
		<span class="lead">Riding the trains yourself?</span>
		<span class="small muted">Carry it yourself, beat the clock.</span>
	</summary>
		<div class="pick">
			<button class="btn here" onclick={findMe} disabled={finding}>{finding ? 'Finding you…' : 'I’m here'}</button>
			{#if near.length > 1}
				<div class="near" role="radiogroup" aria-label="Which station">
					{#each near as id (id)}<button role="radio" aria-checked={from === id} onclick={() => setHere(id)}>{name(id)}</button>{/each}
				</div>
			{/if}
			<StationPicker label="From" bind:value={from} {stations} {lines} linesOf={(id) => net?.stations[id]?.routes ?? []} {name} />
			<StationPicker label="To" bind:value={to} {stations} {lines} linesOf={(id) => net?.stations[id]?.routes ?? []} {name} />
		</div>
		{#if valid(from) && valid(to) && from !== to}
			{#if jobs.length === 0}
				<p class="small muted">Nothing to carry on that trip today.</p>
			{/if}
			<ul class="carry">
				{#each jobs as c (c.id)}
					<li>
						<CargoIcon kind={c.kind} size={26} />
						<span class="what">
							<b>{cargoTitle(c)}</b>
							<span class="small muted">Within {c.windowMin} min of pickup</span>
						</span>
						<span class="money num">${payOf(c)}</span>
						<button class="btn small" onclick={() => take(c)}>Take it</button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if error}<p class="small err" role="status">{error}</p>{/if}
</details>
{/if}

<style>
	.desk {
		margin: 0 0 16px;
		padding: 10px 12px;
		border: 2px solid var(--ink);
		/* A touch of lamp: more, and the small grey line in its summary is too faint at night. */
		background: color-mix(in srgb, var(--lamp) 12%, var(--paper));
	}
	.under-way {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		color: var(--ink);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.under-way .what {
		display: grid;
		min-width: 0;
	}
	.under-way .open {
		margin-left: auto;
		font-family: var(--display);
		font-weight: 700;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	summary {
		cursor: pointer;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 10px;
	}
	.lead {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.1rem;
	}
	.pick {
		display: grid;
		gap: 8px;
		margin: 8px 0;
	}
	.near {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.near button {
		font: inherit;
		padding: 4px 10px;
		border: 1px solid var(--ink);
		background: var(--paper);
	}
	.near button[aria-checked='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.carry {
		list-style: none;
		margin: 8px 0 0;
		padding: 0;
	}
	.carry li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 10px;
		padding: 8px 0;
		border-top: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
	}
	.what {
		display: grid;
		min-width: 0;
	}
	.money {
		font-weight: 700;
	}
	.err {
		color: var(--oxblood);
		font-weight: 600;
	}
</style>
