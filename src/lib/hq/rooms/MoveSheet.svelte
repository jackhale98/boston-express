<script lang="ts">
	// The next move, opened from the scaffold over the roof: the building it goes to, what brings it and what it
	// costs, with the city's own fronts for moving day. The move downtown is bought here, into one of the company's
	// branches in the city.
	import { game } from '#lib/game/store.svelte.ts';
	import { branchesIn } from '#lib/game/engine.ts';
	import { desk } from '../desk.svelte.ts';
	import type { NextMove } from '../move.ts';
	import Front from '../art/Front.svelte';
	import { FRONT_HEIGHT } from '../art/scene.ts';
	import { artFor, frameFor } from '#lib/game/hq/frames.ts';

	let { move, onladder, onmoved }: { move: NextMove; onladder: () => void; onmoved: () => void } = $props();
	const s = $derived(desk.s!);
	const branches = $derived(branchesIn(s, desk.city.id));
	let at = $state<string | null>(null);
	const station = $derived(at ?? branches[0]?.station ?? null);
	const short = $derived(Math.max(0, move.price - s.cash));
	const theme = $derived(frameFor(desk.city, move.to).theme);
	// The two fronts to scale, the old one stepped back. One scale for every move, so a building is the same size in
	// the picture it's moved into and the one it's moved out of, and the picture grows with the next.
	const from = $derived(artFor(desk.city, move.from));
	const to = $derived(artFor(desk.city, move.to));
	const tall = $derived(Math.max(FRONT_HEIGHT[from], FRONT_HEIGHT[to]));
</script>

<div class="fronts" class:nyc={theme === 'nyc'} aria-hidden="true" style:--h="{tall * 1.7}px">
	<div class="f from" style:height="{(100 * FRONT_HEIGHT[from]) / tall}%"><Front kind={from} /></div>
	<svg class="arrow" viewBox="0 0 24 24"><path d="M3 12h16M13 6l6 6-6 6" /></svg>
	<div class="f to" style:height="{(100 * FRONT_HEIGHT[to]) / tall}%"><Front kind={to} /></div>
</div>
<div class="near" role="meter" aria-label="Scaffold" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(move.near * 100)}>
	<span style:width="{Math.round(move.near * 100)}%"></span>
</div>
<dl class="needs-list">
	<div>
		<dt>Comes with</dt>
		<dd>{move.charter} charter{move.held ? ', held' : ''}</dd>
	</div>
	<div>
		<dt>{move.to === 2 ? 'Cost' : 'Price'}</dt>
		<dd class="num">{move.price ? `$${move.price.toLocaleString('en-US')}` : 'Free'}</dd>
	</div>
	{#if move.to === 2}
		<div>
			<dt>The old room</dt>
			<dd>Your first branch</dd>
		</div>
	{:else}
		<div>
			<dt>Cash</dt>
			<dd class="num">${s.cash.toLocaleString('en-US')}</dd>
		</div>
	{/if}
</dl>
{#if move.open}
	{#if branches.length > 1}
		<fieldset class="where">
			<legend>Into the branch at</legend>
			{#each branches as b (b.station)}
				<label><input type="radio" name="hq-at" value={b.station} checked={station === b.station} onchange={() => (at = b.station)} />{desk.name(b.station)}</label>
			{/each}
		</fieldset>
	{:else if station}
		<p class="small muted">Into the branch at {desk.name(station)}</p>
	{/if}
	<button class="btn primary go" disabled={short > 0} onclick={() => game.dispatch({ type: 'move', ...(station ? { station } : {}) }) && onmoved()}>
		{short > 0 ? `$${short.toLocaleString('en-US')} short` : `Move downtown for $${move.price.toLocaleString('en-US')}`}
	</button>
{:else}
	<button class="btn go" onclick={onladder}>See the charter ladder</button>
{/if}

<style>
	.fronts {
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: 10px;
		box-sizing: content-box;
		height: var(--h);
		margin-bottom: 10px;
		padding: 8px 0 0;
		border-bottom: 6px solid #8e4a3a;
	}
	.fronts.nyc {
		border-bottom-color: #7d8790;
	}
	.f {
		height: 100%;
		display: flex;
		align-items: flex-end;
	}
	.f.from {
		opacity: 0.7;
	}
	.arrow {
		width: 28px;
		align-self: center;
		fill: none;
		stroke: var(--ink);
		stroke-width: 2.4;
	}
	.near {
		height: 10px;
		margin: 0 0 12px;
		border: 1px solid var(--ink);
		background: var(--paper-2);
	}
	.near span {
		display: block;
		height: 100%;
		background: var(--brass);
	}
	.needs-list {
		margin: 0 0 14px;
	}
	.needs-list div {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
	}
	.needs-list dt {
		color: var(--ink-2);
	}
	.needs-list dd {
		margin: 0;
		font-weight: 600;
		text-align: right;
	}
	.where {
		margin: 0 0 12px;
		padding: 0;
		border: 0;
	}
	.where legend {
		padding: 0 0 4px;
		color: var(--ink-2);
	}
	.where label {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		border-bottom: 1px solid var(--rule);
	}
	.go {
		width: 100%;
		justify-content: center;
		min-height: 48px;
	}
</style>
