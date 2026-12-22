<script lang="ts">
	// One branch, opened in the map room's list: its building, what it brought in lately against its rent, and the
	// room that makes it an agency (or the other one, to change to). The price and what it adds are on the button's
	// own lines, so nothing here needs explaining.
	import { game } from '#lib/game/store.svelte.ts';
	import { branchCity, branchRents, dayOf, fittings, isHeadquarters } from '#lib/game/engine.ts';
	import { AGENCY, BRANCH_ROOMS, type Branch, type BranchRoom } from '#lib/game/company.ts';
	import { cityPack } from '#lib/game/meta.ts';
	import { artFor, frameFor } from '#lib/game/hq/frames.ts';
	import { goToCity } from '#lib/goto.ts';
	import { desk } from '../desk.svelte.ts';
	import BranchArt from '../art/BranchArt.svelte';
	import Front from '../art/Front.svelte';
	import { isDusk } from '../art/sun.ts';

	let { b }: { b: Branch } = $props();
	const s = $derived(desk.s!);
	const pack = $derived(cityPack(branchCity(s, b)));
	const hq = $derived(isHeadquarters(s, b));
	const here = $derived(pack.id === desk.city.id);
	const theme = $derived(frameFor(pack, 2).theme);
	const dusk = $derived(isDusk(Date.now(), pack.center));
	const rent = $derived(branchRents(s)[s.branches.findIndex((x) => x.station === b.station)] ?? 0);
	/** The jobs this branch posted, delivered in the last seven days. */
	const week = $derived.by(() => {
		const since = dayOf(Date.now() - 6 * 86_400_000, pack.timezone);
		const own = s.ledger.filter((l) => l.day >= since && l.contractId.startsWith(`branch:${b.station}:`));
		return { jobs: own.length, profit: own.reduce((a, l) => a + l.payout - l.tariff, 0) };
	});
	let picked = $state<BranchRoom | null>(null);
	const room = $derived(picked ?? b.room ?? null);
	const change = $derived(room && room !== b.room ? room : null);
	const price = $derived(b.room ? AGENCY.change : AGENCY.price);
	const back = $derived(fittings({ ...s, branches: s.branches.filter((x) => x.station !== b.station) }, b, pack.id));
	let sure = $state(false);
	const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
	const rooms = Object.entries(BRANCH_ROOMS) as [BranchRoom, (typeof BRANCH_ROOMS)[BranchRoom]][];
</script>

<div class="card">
	{#if hq}
		<div class="front" aria-hidden="true"><Front kind={artFor(pack, 3)} /></div>
	{:else}
		<BranchArt name={desk.name(b.station)} {room} plan={!!change} {theme} {dusk} />
	{/if}
	<dl class="fig">
		<div><dd class="num">{week.jobs}</dd><dt>{week.jobs === 1 ? 'job' : 'jobs'} in 7 days</dt></div>
		<div><dd class="num">{money(week.profit)}</dd><dt>brought in</dt></div>
		<div><dd class="num">{money(rent)}</dd><dt>rent a day</dt></div>
	</dl>
	{#if !here}
		<button class="btn" onclick={() => goToCity(pack.id)}>Go to {pack.name}</button>
	{:else if !hq || b.room}
		<fieldset>
			<legend>{b.room ? 'Upstairs' : 'Add a floor'}</legend>
			{#each rooms as [id, r] (id)}
				<label class="pick" class:on={room === id}>
					<input type="radio" name="room-{b.station}" value={id} checked={room === id} onchange={() => (picked = id)} />
					<BranchArt name="" room={id} only {theme} {dusk} />
					<b>{r.name}</b>
					<span class="small">{r.does}</span>
					{#if b.room === id}<span class="now small">Here now</span>{/if}
				</label>
			{/each}
		</fieldset>
		{#if !b.room}
			<ul class="adds small">
				<li><b class="num">2 → 3</b> jobs a day</li>
				<li><b class="num">{money(rent)} → {money(rent + AGENCY.rent)}</b> rent a day</li>
			</ul>
		{/if}
		{#if change || !b.room}
			<button
				class="btn primary go"
				disabled={!change || s.cash < price}
				onclick={() => change && game.dispatch({ type: 'branch-room', station: b.station, room: change }) && (picked = null)}
			>
				{#if s.cash < price}
					{money(price - s.cash)} short of {money(price)}
				{:else if !change}
					Pick a room · {money(price)}
				{:else if b.room}
					Change to a {BRANCH_ROOMS[change].name.toLowerCase()} for {money(price)}
				{:else}
					Make it an agency for {money(price)}
				{/if}
			</button>
		{/if}
	{/if}
	<div class="foot">
		<a class="small" href="#/station/{b.station}">Station page</a>
		{#if !hq}
			{#if sure}
				<span class="sure">
					<button class="btn small" onclick={() => (sure = false)}>Keep it</button>
					<button class="btn small shut" onclick={() => game.dispatch({ type: 'close-branch', station: b.station })}>Close it{back ? `, ${money(back)} back` : ''}</button>
				</span>
			{:else}
				<button class="btn small" onclick={() => (sure = true)}>Close branch</button>
			{/if}
		{/if}
	</div>
</div>

<style>
	.card {
		display: grid;
		gap: 12px;
		padding: 10px 0 14px;
	}
	.front {
		display: flex;
		justify-content: center;
		height: 190px;
		border-bottom: 6px solid var(--ink-2);
	}
	.fig {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		margin: 0;
		border: solid var(--ink);
		border-width: 2px 0;
	}
	.fig div {
		display: flex;
		flex-direction: column;
		padding: 5px 8px;
	}
	.fig div + div {
		border-left: 1px solid var(--rule);
	}
	.fig dd {
		margin: 0;
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.25rem;
		line-height: 1.15;
	}
	.fig dt {
		color: var(--ink-2);
		font-size: 0.82rem;
	}
	fieldset {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0 0 6px;
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.1rem;
	}
	.pick {
		position: relative;
		display: grid;
		align-content: start;
		border: 2px solid var(--ink);
		background: var(--paper-2);
		cursor: pointer;
	}
	.pick input {
		position: absolute;
		opacity: 0;
	}
	.pick.on {
		outline: 3px solid var(--brass);
		outline-offset: 1px;
	}
	.pick:has(:focus-visible) {
		outline: 3px solid var(--signal);
		outline-offset: 2px;
	}
	.pick b {
		padding: 6px 8px 0;
		border-top: 2px solid var(--ink);
		font-family: var(--display);
		line-height: 1.15;
	}
	.pick span {
		padding: 1px 8px 7px;
		line-height: 1.3;
	}
	.pick .now {
		position: absolute;
		top: 0;
		right: 0;
		padding: 1px 6px;
		background: var(--signal);
		color: var(--paper);
		font-family: var(--display);
		font-weight: 700;
	}
	.adds {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 18px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.go {
		width: 100%;
		min-height: 48px;
		justify-content: center;
	}
	.foot,
	.sure {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.shut {
		border-color: var(--oxblood);
		color: var(--oxblood);
	}
</style>
