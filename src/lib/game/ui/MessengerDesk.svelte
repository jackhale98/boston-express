<script lang="ts">
	// Messenger work: the player names the trip they are about to ride, takes something to carry on it,
	// and checks in at both ends (engine/messenger.ts). Kept small on the board: one line until opened.
	import StationPicker, { type PickerLine } from '#lib/components/StationPicker.svelte';
	import { network } from '#lib/network.svelte.ts';
	import { stampRoutes } from '#lib/passport.svelte.ts';
	import { game } from '../store.svelte';
	import { cargoTitle, carrying, messengerJobs, START_WITHIN_MIN } from '../engine/messenger';
	import type { Contract } from '../engine';
	import CargoIcon from './CargoIcon.svelte';

	let {
		name,
		lines,
		payOf,
		ontaken
	}: { name: (id: string) => string; lines: PickerLine[]; payOf: (c: Contract) => number; ontaken: () => void } = $props();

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
	// Stations that take a check-in: railway stations and ferry landings in this city.
	const stations = $derived.by(() => {
		if (!net) return [];
		const ok = stampRoutes(net);
		return Object.values(net.stations)
			.filter((s) => s.routes.some((r) => ok.has(r)))
			.map((s) => s.id)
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

	function take(c: Contract) {
		error = '';
		const o = game.options(c)[0];
		if (!o) {
			error = 'No route your company can plan between those two right now.';
			return;
		}
		if (game.accept(c, o)) ontaken();
		else error = game.message;
	}
</script>

<details class="desk">
	<summary>
		<span class="lead">Riding the trains yourself?</span>
		<span class="small muted">Carry something along and race the clock.</span>
	</summary>
	<p class="small">
		Say where you’re starting and where you’re going. Take a job, check in at the first station to pick it up, and the clock starts. Check in at the
		last station to hand it over. You have {START_WITHIN_MIN} min to pick it up.
	</p>
	{#if busy}
		<p class="small"><b>You’re carrying {busy.contract.goods}</b> from {name(busy.contract.from)} to {name(busy.contract.to)}. Check in from its waybill under In transit.</p>
	{:else}
		<div class="pick">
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
	{/if}
</details>

<style>
	.desk {
		margin: 0 0 16px;
		padding: 10px 12px;
		border: 2px solid var(--ink);
		background: color-mix(in srgb, var(--lamp) 25%, var(--paper));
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
