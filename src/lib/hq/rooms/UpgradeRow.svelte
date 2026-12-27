<script lang="ts">
	// One improvement: its level as pips and the price of the next; a tap on the name says what it does (open in
	// its own room). Moved from the Office's old Company tab.
	import { companyWide, shopFor, UPGRADES, type UpgradeKey } from '#lib/game/engine.ts';
	import { upgradeTier, levelTier } from '#lib/game/meta.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import { desk } from '../desk.svelte.ts';
	import { guide } from '#lib/guide.svelte.ts';

	let { key, open = false }: { key: UpgradeKey; open?: boolean } = $props();

	const s = $derived(desk.s!);
	const city = $derived(desk.city);
	// A company in more than one city: the levels and prices shown are the city on screen's.
	const cities = $derived(Object.keys(s.offices).length > 0 || view.id !== desk.home.id);
	const shop = $derived(shopFor(s, city, key));
	const lvl = $derived(shop.lvl);
	const u = $derived(UPGRADES[key]);
	const lockedAt = $derived(upgradeTier(shop.city, key));
	const nextAt = $derived(lvl < u.max ? levelTier(shop.city, key, lvl) : 0);
	const ladder = $derived(shop.city.id === city.id ? '' : ` in ${shop.city.name}`);
</script>

<div class="upgrade" class:dim={shop.tier < 0 || lockedAt > shop.tier}>
	<details class="u-what" {open}>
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
		<button class="btn small" data-point={key === 'porters' ? guide.at('hire') : undefined} disabled={s.cash < shop.cost} onclick={() => game.dispatch({ type: 'buy', upgrade: key })}>
			${shop.cost.toLocaleString('en-US')}
		</button>
	{:else}
		<span class="muted small">Top level</span>
	{/if}
</div>

<style>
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
	.u-what summary {
		display: flex;
		align-items: center;
		min-height: 32px;
		gap: 8px;
		cursor: pointer;
		list-style: none;
	}
	.u-what summary::-webkit-details-marker {
		display: none;
	}
	.u-what p {
		margin: 4px 0 0;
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
</style>
