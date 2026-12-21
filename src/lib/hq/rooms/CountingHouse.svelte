<script lang="ts">
	// The counting house: the charter ladder (with the Commission's logbook), Insurance, the company's rank, this
	// week and its history. Moved from the Office's old Company and Ledger tabs.
	import { CAREER, careerProfit, careerRank, goodDays, logbookFor, progressOf } from '#lib/game/engine.ts';
	import { MILESTONES } from '#lib/game/company.ts';
	import { routeById, network } from '#lib/network.svelte.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import { desk } from '../desk.svelte.ts';
	import UpgradeRow from './UpgradeRow.svelte';

	const s = $derived(desk.s!);
	const city = $derived(desk.city);
	const office = $derived(desk.office);
	const tier = $derived(desk.tier);
	const others = $derived(desk.others);
	const home = $derived(desk.home);
	const prog = $derived(progressOf(s, city.id));
	const good = $derived(goodDays(s, city.id));
	const needWords: Record<string, string> = {
		deliveries: 'deliveries',
		onTime: 'on time',
		repTotal: 'reputation points',
		lines: 'lines used',
		mailRuns: 'mail runs',
		rescues: 'rescue jobs',
		medals: 'line medals'
	};
	const week = $derived(desk.week);
	const lifetime = $derived.by(() => {
		void s.ledger.length;
		return careerProfit(s);
	});
	const career = $derived(careerRank(lifetime));
	// The milestones won, newest first (those still to win are in the trophy case).
	const history = $derived.by(() => {
		const at = new Map(s.milestones.map((m) => [m.id, m.t]));
		return { done: MILESTONES.filter((m) => at.has(m.id)).map((m) => ({ ...m, t: at.get(m.id)! })).sort((a, b) => b.t - a.t) };
	});
	const dateWords = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' });
</script>

<h2>{others.length && (view.id !== home.id || Object.keys(s.offices).length) ? `Charters in ${city.name}` : 'Charters'}</h2>
{#if !office}<p class="small muted">No office in {city.name} yet.</p>{/if}
<!-- Each charter a line: done, next (with what it still needs) or ahead; a tap shows what it brings. -->
<ol class="tiers" id="charters">
	{#each city.ladder as t, i (t.name)}
		{@const done = office && i <= tier}
		{@const next = office ? i === tier + 1 : i === 0}
		<li class:done class:next>
			<details>
				<summary>
					<span class="t-mark" aria-hidden="true"></span>
					<span class="t-text">
						<b>{t.name}</b>{#if done && i === tier}<span class="small muted"> held</span>{/if}
						{#if t.blurb}<span class="small muted t-blurb">{t.blurb}</span>{/if}
					</span>
					<span class="more" aria-hidden="true"></span>
				</summary>
				<p class="small">{t.rule}</p>
			</details>
			{#if office && next && prog}
				<div class="needs">
					{#each Object.entries(t.need) as [k, v] (k)}
						{@const have = Math.min(prog[k as keyof typeof prog], v as number)}
						<div class="need" aria-label="{have} of {v} {needWords[k]}">
							<span class="small">{needWords[k]}</span>
							<span class="bar" aria-hidden="true"><span style:width="{(100 * have) / (v as number)}%"></span></span>
							<span class="small num">{have}/{v}</span>
						</div>
					{/each}
					{#if t.days}
						{@const have = Math.min(good, t.days)}
						<div class="need" aria-label="{have} of {t.days} good days">
							<span class="small">good days</span>
							<span class="bar" aria-hidden="true"><span style:width="{(100 * have) / t.days}%"></span></span>
							<span class="small num">{have} of {t.days}</span>
						</div>
					{/if}
				</div>
				{#if t.days}<p class="small muted lb-note">Good day: a delivery on time here.</p>{/if}
				{#if t.logbook?.length}
					<!-- The Commission's logbook: each entry met in person or at the desk. -->
					<h3 class="small lb-head">The Commission’s logbook</h3>
					<ul class="logbook">
						{#each logbookFor(s, city, i) as e (e.id)}
							<li class:done={e.done}>
								<span class="lb-mark" aria-hidden="true"></span>
								<span class="lb-text">
									<span class="lb-top"><b class="small">{e.name}</b><span class="small num">{e.done ? 'entered' : `${e.have} of ${e.need} ${e.unit}`}</span></span>
									{#if !e.done}
										{#if e.each}<span class="small">{e.each}:</span>{/if}
										{#if e.field}<span class="small">In person: {e.field}.</span>{/if}
										<span class="small">{e.field ? 'Or at the desk' : 'At the desk'}: {e.desk}.</span>
										{#if e.best}<span class="small muted">Furthest so far: {routeById(network.net!, e.best.route)?.name ?? e.best.route}, {e.best.days} of {e.best.of} days.</span>{/if}
									{/if}
								</span>
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</li>
	{/each}
</ol>

<h2>Insurance</h2>
<UpgradeRow key="insurance" />

<h2>Your rank</h2>
<p>
	<b>{career.rank.name}</b>, on <span class="num">${lifetime.toLocaleString('en-US')}</span> of profit since the company opened{#if career.next}. <span class="num"
			>${career.toNext.toLocaleString('en-US')}</span
		> more makes {career.next.name}{/if}.
</p>
<ol class="tiers ranks">
	{#each CAREER as r, i (r.name)}
		<li class:done={i <= career.index} class:next={i === career.index + 1}>
			<b>{r.name}</b>
			<span class="small">{r.min ? `$${r.min.toLocaleString('en-US')} lifetime profit` : 'Where every company starts'}{r.perk ? `. ${r.perk}` : ''}.</span>
		</li>
	{/each}
</ol>

<h2>This week</h2>
<p>
	<span class="big num">${week.toLocaleString('en-US')}</span> profit since Monday.{#if s.bestWeek} Your best week so far made <span class="num"
			>${s.bestWeek.toLocaleString('en-US')}</span
		>.{/if}
</p>

<h2>Company history</h2>
{#if history.done.length}
	<ol class="history">
		{#each history.done as m (m.id)}
			<li><span class="t num">{dateWords(m.t)}</span> {m.text}.</li>
		{/each}
	</ol>
{:else}
	<p class="muted small">Your company’s history starts with its first delivery.</p>
{/if}

<style>
	.big {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.6rem;
		line-height: 1.1;
	}
	/* Lists with a cargo stamp at the start of each line. */
	.done li {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.history {
		list-style: none;
		padding: 0;
		margin: 0 0 12px;
	}
	.history li {
		padding: 4px 0;
		border-bottom: 1px solid var(--rule);
	}
	.history .t {
		display: inline-block;
		min-width: 8.5em;
		color: var(--ink-2);
	}
	.tiers {
		list-style: none;
		padding: 0;
		margin: 0;
		counter-reset: t;
	}
	.tiers > li {
		display: flex;
		flex-direction: column;
		padding: 8px 0 8px 14px;
		border-left: 4px solid var(--rule);
		margin-bottom: 4px;
		color: var(--ink-2);
	}
	.tiers > li.done {
		border-left-color: var(--signal);
		color: var(--ink);
	}
	.tiers > li.next {
		border-left-color: var(--brass);
		color: var(--ink);
	}
	.tiers summary {
		display: flex;
		align-items: center;
		min-height: 32px;
		gap: 8px;
		cursor: pointer;
		list-style: none;
	}
	.tiers summary::-webkit-details-marker {
		display: none;
	}
	.tiers details p {
		margin: 4px 0 0;
	}
	.t-text {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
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
	/* Done: filled; next: ringed in brass; ahead: an empty ring. */
	.t-mark {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		border: 2px solid var(--rule);
		flex: none;
	}
	.tiers li.done .t-mark {
		background: var(--signal);
		border-color: var(--signal);
	}
	.tiers li.next .t-mark {
		border-color: var(--brass);
	}
	.lb-note {
		margin: 4px 0 0;
	}
	.lb-head {
		margin: 10px 0 4px;
		font-weight: 600;
	}
	.logbook {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 6px;
	}
	.logbook li {
		display: flex;
		gap: 8px;
		align-items: flex-start;
	}
	.lb-text {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}
	.lb-top {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	/* An empty box, ticked when the entry is made. */
	.lb-mark {
		width: 10px;
		height: 10px;
		margin-top: 4px;
		border: 2px solid var(--brass);
		flex: none;
	}
	.logbook li.done .lb-mark {
		background: var(--signal);
		border-color: var(--signal);
	}
	.needs {
		display: grid;
		gap: 4px;
		margin-top: 6px;
	}
	.need {
		display: grid;
		grid-template-columns: 7.5em minmax(0, 1fr) auto;
		align-items: center;
		gap: 8px;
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
	.done {
		list-style: none;
		padding-left: 0;
	}
	.done li {
		display: block;
		border-bottom: 1px solid var(--rule);
	}
</style>
