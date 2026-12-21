<script lang="ts">
	// The trophy case: line medals (serve every station of a line) and the milestones still to win. Moved from
	// the Office's old Company and Ledger tabs.
	import Chip from '#lib/components/Chip.svelte';
	import { linesFor, milestoneStats } from '#lib/game/engine.ts';
	import { medalReward, MILESTONES } from '#lib/game/company.ts';
	import { lineModesFor } from '#lib/game/meta.ts';
	import { network, routeById } from '#lib/network.svelte.ts';
	import { desk } from '../desk.svelte.ts';

	const s = $derived(desk.s!);
	const net = $derived(network.net!);
	const city = $derived(desk.city);
	const tier = $derived(desk.tier);
	const medalRows = $derived.by(() => {
		const served = new Set(s.served);
		const won = new Map(s.medals.map((m) => [m.routeId, m.t]));
		return linesFor(net).map((l) => ({ ...l, have: l.stations.filter((x) => served.has(x)).length, won: won.get(l.id) }));
	});
	const history = $derived.by(() => {
		const x = milestoneStats(s, net);
		const at = new Map(s.milestones.map((m) => [m.id, m.t]));
		return {
			next: MILESTONES.filter((m) => !at.has(m.id))
				.slice(0, 3)
				.map((m) => ({ ...m, p: m.progress?.(x) })),
			won: MILESTONES.filter((m) => at.has(m.id))
				.map((m) => ({ ...m, t: at.get(m.id)! }))
				.sort((a, b) => b.t - a.t)
		};
	});
	const dateWords = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' });
</script>

<h2>Line medals</h2>
<p class="small muted">Serve every station · then +5% on the line</p>
{#snippet medalList(rows: typeof medalRows)}
	<ul class="medals">
		{#each rows as l (l.id)}
			{@const color = routeById(net, l.id)?.color ?? 'var(--ink)'}
			<li class:won={l.won} aria-label="{l.name}: {l.won ? `medal won ${dateWords(l.won)}` : `${l.have} of ${l.stations.length} stations`}">
				<Chip id={l.id} link={false} />
				<span class="bar" aria-hidden="true"><span style:width="{(100 * l.have) / l.stations.length}%" style:background={color}></span></span>
				{#if l.won}
					<span class="medal" aria-hidden="true"></span>
				{:else}
					<span class="small num m-left">{l.have}/{l.stations.length}<span class="muted m-pay">${medalReward(l.stations.length)}</span></span>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}
{@render medalList(medalRows.filter((l) => !l.commuter))}
{#if lineModesFor(city, tier).includes('commuter')}
	<details class="locked">
		<summary>{city.commuterName ?? 'Commuter Rail'} medals</summary>
		{@render medalList(medalRows.filter((l) => l.commuter))}
	</details>
{/if}

<h2>Milestones</h2>
{#if history.next.length}
	<!-- The next three to win: what, how far, the bonus. -->
	<ul class="milestones">
		{#each history.next as m (m.id)}
			<li aria-label="{m.text}{m.p ? `: ${m.p[0]} of ${m.p[1]}` : ''}{m.reward ? `, bonus $${m.reward.toLocaleString('en-US')}` : ''}">
				<span class="ms-name">{m.text}</span>
				<span class="ms-pay num" aria-hidden="true">{m.reward ? `$${m.reward.toLocaleString('en-US')}` : ''}</span>
				{#if m.p}
					<span class="bar" aria-hidden="true"><span style:width="{(100 * m.p[0]) / Math.max(1, m.p[1])}%"></span></span>
					<span class="small num ms-count" aria-hidden="true">{m.p[0].toLocaleString('en-US')}/{m.p[1].toLocaleString('en-US')}</span>
				{/if}
			</li>
		{/each}
	</ul>
{:else}
	<p class="muted small">Every milestone won.</p>
{/if}
{#if history.won.length}
	<details class="locked">
		<summary>Won · {history.won.length}</summary>
		<ul class="won-list">
			{#each history.won as m (m.id)}
				<li><span class="medal" aria-hidden="true"></span><span class="ms-name">{m.text}</span><span class="small muted num">{dateWords(m.t)}</span></li>
			{/each}
		</ul>
	</details>
{/if}

<style>
	/* Lists with a cargo stamp at the start of each line. */
	.locked li {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.medals {
		list-style: none;
		padding: 0;
		margin: 0 0 12px;
	}
	.medals li {
		display: grid;
		grid-template-columns: 3.2em minmax(0, 1fr) 6.5em;
		align-items: center;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--rule);
	}
	.medals .bar {
		height: 10px;
	}
	.m-left {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
	.m-pay {
		min-width: 3em;
		text-align: right;
	}
	/* A won medal: a brass diamond. */
	.medal {
		justify-self: end;
		width: 14px;
		height: 14px;
		margin-right: 6px;
		background: var(--brass);
		border: 1.5px solid var(--ink);
		transform: rotate(45deg);
	}
	.locked summary {
		cursor: pointer;
		color: var(--ink-2);
	}
	.bar {
		display: block;
		height: 8px;
		background: color-mix(in srgb, var(--ink) 12%, transparent);
	}
	.bar > span {
		display: block;
		height: 100%;
		background: var(--brass);
	}
	.milestones,
	.won-list {
		list-style: none;
		padding: 0;
		margin: 0 0 12px;
	}
	.milestones li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 5.5em;
		align-items: center;
		gap: 4px 12px;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
	}
	.ms-name {
		min-width: 0;
		font-weight: 600;
	}
	.ms-pay {
		text-align: right;
		font-family: var(--display);
		font-weight: 700;
		color: var(--signal);
	}
	.ms-count {
		text-align: right;
	}
	.won-list li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--rule);
	}
	.won-list .medal {
		width: 10px;
		height: 10px;
		margin: 0 4px;
	}
	.won-list .ms-name {
		font-weight: 400;
	}
</style>
