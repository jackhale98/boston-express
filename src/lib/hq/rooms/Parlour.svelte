<script lang="ts">
	// The parlour: the city's clients, each with its trust as a ten-step meter. Moved from the Office's old
	// Company tab.
	import CargoIcon from '#lib/game/ui/CargoIcon.svelte';
	import type { CargoKind } from '#lib/game/meta.ts';
	import { desk } from '../desk.svelte.ts';

	const s = $derived(desk.s!);
	const city = $derived(desk.city);
	function trustWords(t: number) {
		return t >= 6 ? 'Trusted: 20% premium and roomier windows' : t >= 3 ? 'Regular: 10% premium' : t > 0 ? 'Getting to know you' : 'New';
	}
	const unmet = $derived(city.clients.filter((c) => !s.clients[c.id]));
	// Each client's jobs on today's board.
	const onBoard = $derived(
		desk.openable.reduce<Record<string, number>>((m, c) => (c.client ? ((m[c.client] = (m[c.client] ?? 0) + 1), m) : m), {})
	);
</script>

<h2>Clients</h2>
<!-- Each client's trust as a ten-step meter: the steps where it starts paying more are marked. -->
<ul class="client-list">
	{#each city.clients.filter((c) => s.clients[c.id]).sort((a, b) => s.clients[b.id].trust - s.clients[a.id].trust) as c (c.id)}
		{@const rec = s.clients[c.id]}
		{@const t = rec?.trust ?? 0}
		<li>
			<CargoIcon kind={c.kinds[0] as CargoKind} size={24} />
			<div class="c-who">
				<b>{c.name}</b>
				<span class="small muted">{c.trade}{rec ? `, ${rec.delivered} ${rec.delivered === 1 ? 'delivery' : 'deliveries'}` : ''}</span>
				{#if onBoard[c.id]}<a class="c-jobs small" href="#/jobs">{onBoard[c.id]} on the board</a>{/if}
			</div>
			<div class="c-trust" aria-label={rec ? `Trust ${t} of 10: ${trustWords(t)}` : 'Not met yet'}>
				{#if rec}
					<span class="meter" aria-hidden="true">
						{#each Array(10) as _, i (i)}<span class:on={i < t} class:step={i === 2 || i === 5}></span>{/each}
					</span>
					<span class="c-perk small" class:paid={t >= 3}>{t >= 6 ? '+20%, more time' : t >= 3 ? '+10%' : '–'}</span>
				{:else}
					<span class="small muted">Not met</span>
				{/if}
			</div>
		</li>
	{/each}
</ul>
{#if unmet.length}
	<p class="unmet-row">
		<span class="small muted">{unmet.length === city.clients.length ? 'Clients to meet' : `${unmet.length} more to meet`}</span>
		{#each unmet as c (c.id)}<span class="unmet-icon" title="{c.name}, {c.trade}"><CargoIcon kind={c.kinds[0] as CargoKind} size={22} /></span>{/each}
	</p>
{/if}

<style>
	.client-list {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.client-list li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
	}
	.unmet-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 8px 0 0;
	}
	.unmet-icon {
		opacity: 0.4;
		line-height: 0;
	}
	.c-who {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.c-jobs {
		align-self: flex-start;
		color: var(--signal);
		font-weight: 700;
	}
	.c-trust {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.meter {
		display: flex;
		gap: 2px;
	}
	.meter span {
		width: 7px;
		height: 14px;
		border: 1px solid var(--ink);
	}
	/* The steps where a client starts paying more stand a little taller. */
	.meter span.step {
		height: 18px;
	}
	.meter span.on {
		background: var(--signal);
	}
	.c-perk {
		min-width: 3.2em;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.c-perk.paid {
		color: var(--signal);
		font-weight: 700;
	}
</style>
