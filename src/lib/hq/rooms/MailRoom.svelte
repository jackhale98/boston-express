<script lang="ts">
	// The mail room: standing routes that run every few hours and pay while the player is away. Moved from the
	// Office's old Company tab.
	import { game } from '#lib/game/store.svelte.ts';
	import { mailSlots, mailTerms, MAIL_SIGNING_FEE } from '#lib/game/engine.ts';
	import { featureTier } from '#lib/game/meta.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import { desk } from '../desk.svelte.ts';

	const s = $derived(desk.s!);
	const home = $derived(desk.home);
	const name = desk.name;
	const places = $derived(s ? mailSlots(s) : 0);
	/** Until the Mail routes charter: the one small route, and the charter that brings the rest. */
	const more = $derived(home.ladder[featureTier(home, 'mailroutes')]);
	const early = $derived(!!more && !s.charters.includes(more.id));
</script>

<h2>Mail routes</h2>
{#if view.id !== home.id}
	<p class="muted small">Mail routes run in {home.name}, where the company was founded.</p>
{:else}
	<p class="small muted">{s.mail.length} of {places} route{places === 1 ? '' : 's'} · signing ${MAIL_SIGNING_FEE}{early ? ` · up to four with the ${more.name} charter` : ''}</p>
	{#each s.mail as m (m.id)}
		<div class="upgrade">
			<div>
				<h3>{name(m.from)} to {name(m.to)}</h3>
				<p class="small">{m.crates} sacks every {Math.round(m.everyMin / 60)} hours. {m.runs} runs so far. Next run {new Date(m.nextAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })}.</p>
			</div>
			<button class="btn small" onclick={() => game.dispatch({ type: 'drop-mail', id: m.id })}>Give it up</button>
		</div>
	{/each}
	{#each game.offers.filter((o) => !s.mail.some((m) => m.id === o.id)).map((o) => mailTerms(s, o)) as o (o.id)}
		<div class="upgrade">
			<div>
				<h3>{name(o.from)} to {name(o.to)}</h3>
				<p class="small muted">{o.crates} sacks every {Math.round(o.everyMin / 60)} hours, this week’s offer.</p>
			</div>
			<button class="btn small" disabled={s.mail.length >= places || s.cash < MAIL_SIGNING_FEE} onclick={() => game.dispatch({ type: 'sign-mail', offer: o })}>Sign</button>
		</div>
	{/each}
{/if}

<style>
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
</style>
