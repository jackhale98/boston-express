<script lang="ts">
	// The map room: branch offices and the company's other cities. A tap on the map picks a station: one of the
	// company's own opens its branch in the list, any other offers a new branch there.
	import { tick } from 'svelte';
	import RailMap, { type Mark } from '#lib/components/RailMap.svelte';
	import { game } from '#lib/game/store.svelte.ts';
	import { branchCity, branchesIn, branchRents, isHeadquarters, OFFICE_PRICE, totalRent } from '#lib/game/engine.ts';
	import { BRANCH_PAY, BRANCH_ROOMS, branchCost } from '#lib/game/company.ts';
	import { cityPack, featureTier, modesFor, tierIn, unlocked } from '#lib/game/meta.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import { goToCity } from '#lib/goto.ts';
	import { jump } from '#lib/jump.svelte.ts';
	import { desk } from '../desk.svelte.ts';
	import BranchCard from './BranchCard.svelte';

	const s = $derived(desk.s!);
	const city = $derived(desk.city);
	const tier = $derived(desk.tier);
	const home = $derived(desk.home);
	const others = $derived(desk.others);
	const nextOffice = $derived(desk.nextOffice);
	const name = desk.name;
	let at = $state<string | null>(null);
	// A station's page asked to open a branch there: picked on the map.
	$effect(() => {
		const want = jump.branch;
		if (!want) return;
		jump.branch = null;
		pick(want);
	});
	/** From the map or a station's page: its branch comes into view in the list. */
	async function pick(id: string | null) {
		at = id;
		if (!id || !s.branches.some((b) => b.station === id)) return;
		await tick();
		document.getElementById(`branch-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
	}
	const marks = $derived.by(() => {
		const m: Mark[] = [];
		for (const b of s.branches) m.push({ station: b.station, kind: isHeadquarters(s, b) ? 'hq' : b.room ? 'agency' : 'branch' });
		if (at) m.push({ station: at, kind: 'here' });
		return m;
	});
	const nextBranch = $derived(branchCost(branchesIn(s, city.id).length));
	const canBranchAt = $derived(!!(at && unlocked(city, tier, 'branches') && !s.branches.some((b) => b.station === at)));
	const dateWords = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' });
</script>

<div class="room-map">
	<RailMap
		height="34vh"
		{marks}
		selected={at}
		onstation={(id) => pick(at === id ? null : id)}
		quiet
		stops
		cooperative
		withCommuter
		withBoats={modesFor(city, tier).includes('ferry')}
	/>
</div>
<ul class="key small" aria-label="Map key">
	{#if s.branches.some((b) => isHeadquarters(s, b))}
		<li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" class="k-branch k-hq" /></svg>Headquarters</li>
	{/if}
	<li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" class="k-branch" /></svg>Your branch office</li>
	{#if s.branches.some((b) => b.room && !isHeadquarters(s, b))}
		<li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="8" width="14" height="14" class="k-branch" /><rect x="5" y="3" width="14" height="5" class="k-upper" /></svg>Your agency</li>
	{/if}
</ul>
{#if canBranchAt && at}
	<p class="filter next">
		<button class="btn primary" disabled={s.cash < nextBranch} onclick={() => game.dispatch({ type: 'open-branch', station: at! })}>
			Open a branch at {name(at)} for ${nextBranch.toLocaleString('en-US')}
		</button>
		<span class="small muted">Rent ${totalRent(s).toLocaleString('en-US')} → ${totalRent(s, city.id).toLocaleString('en-US')} a day</span>
	</p>
{:else}
	<p class="next small muted">Next branch ${nextBranch.toLocaleString('en-US')}: pick its station on the map.</p>
{/if}

<h2 id="branches">Branch offices</h2>
<p class="small muted">+{Math.round(BRANCH_PAY * 100)}% pay · 1 min changes · 2 jobs a day</p>
{#if s.branches.length}
	<p class="small"><b>{s.branches.length} {s.branches.length === 1 ? 'office' : 'offices'}</b>, rent ${totalRent(s)} a working day.</p>
	<ul class="branches">
		{#each s.branches as b, i (b.station)}
			{@const open = at === b.station}
			<li id="branch-{b.station}">
				<button class="row" aria-expanded={open} onclick={() => (at = open ? null : b.station)}>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						{#if isHeadquarters(s, b)}
							<rect x="3" y="3" width="18" height="18" class="k-branch k-hq" />
						{:else}
							<rect x="5" y="8" width="14" height="14" class="k-branch" />
							{#if b.room}<rect x="5" y="3" width="14" height="5" class="k-upper" />{/if}
						{/if}
					</svg>
					<span class="who">
						<b>{name(b.station)}</b>
						<span class="small muted"
							>{isHeadquarters(s, b) ? 'Headquarters' : b.room ? `Agency · ${BRANCH_ROOMS[b.room].name.toLowerCase()}` : 'Branch office'}{branchCity(s, b) !== city.id
								? ` · ${cityPack(branchCity(s, b)).name}`
								: ''}</span
						>
					</span>
					<span class="small num">${branchRents(s)[i]} a day</span>
					<svg class="chev" class:open viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
				</button>
				{#if open}<BranchCard {b} />{/if}
			</li>
		{/each}
	</ul>
{/if}

<h2>Other cities</h2>
{#if !desk.officesOpen}
	<details class="locked-note">
		<summary class="small muted">With the {home.ladder[featureTier(home, 'offices')]?.name ?? 'Dispatcher rules'} charter</summary>
		<p class="small">
			Open an office in {others.map((c) => c.name).join(' or ')} and climb its own ladder. Cash, rules, the Telegraph office and Insurance go with you; the rest is bought
			again there, at {OFFICE_PRICE}×.
		</p>
	</details>
{:else}
	{#each others as c (c.id)}
		{@const there = s.offices[c.id]}
		<div class="upgrade">
			<div>
				<h3>{c.name}</h3>
				{#if there}<p class="small muted">{c.ladder[tierIn(s, c)].name} charter, opened {dateWords(there.openedAt)}</p>{/if}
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

<style>
	.next {
		margin: 12px 0 0;
	}
	.branches {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.branches li {
		scroll-margin-top: 84px;
		border-bottom: 1px solid var(--rule);
	}
	.row {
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
	.row svg {
		flex: none;
		width: 24px;
		height: 24px;
	}
	.row .chev {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: var(--ink-2);
		stroke-width: 2.4;
	}
	.chev.open {
		transform: rotate(180deg);
	}
	.who {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}
	.who b {
		font-family: var(--display);
		font-size: 1.1rem;
		line-height: 1.2;
	}
	.filter {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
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
	.upgrade p {
		margin: 0;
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
	.k-branch {
		fill: var(--paper);
		stroke: var(--ink);
		stroke-width: 2;
	}
	.k-upper {
		fill: var(--ink);
		stroke: var(--ink);
		stroke-width: 2;
	}
	.k-hq {
		fill: var(--brass);
	}
</style>
