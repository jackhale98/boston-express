<script lang="ts">
	// What is kept about a player, where, and until when. Keep it true: the server's side is worker/src/keep.ts
	// (copies, deletion), worker/src/dispatcher.ts (IDLE_KEEP_MS) and docs/DATA.md; the phone's is sync.svelte.ts.
	const KEPT: { what: string; held: string; until: string }[] = [
		{ what: 'Your company', held: 'Its money, offices and jobs. A messenger job includes the stations you checked in at and when.', until: 'Until you delete it' },
		{ what: 'Your stamps', held: 'Each station, the day you first stamped it, your visits, and the last 20 trains you logged there with their days.', until: 'Until you delete them' },
		{ what: 'Your devices', held: 'A random number for the company and a scrambled key for each device. No name or email.', until: 'Until you sign them out' },
		{ what: 'Passkeys', held: 'The public half only. The secret half stays in your password manager.', until: 'Until you remove them' },
		{ what: 'Notifications', held: 'The address your browser gives for sending them.', until: 'Until you turn them off' },
		{ what: 'Daily copies', held: 'Your company and stamps as they were each day, in case a save is damaged.', until: '7 days, and always the latest' }
	];
	const OTHERS: { who: string; why: string; sees: string }[] = [
		{ who: 'Cloudflare', why: 'Runs the site and the server, and counts visits', sees: 'Your internet address. Visits are counted without cookies: the page, the country, the kind of browser and the site that linked here. Request logs last up to 7 days, and the database’s history 30 days, after you delete too.' },
		{ who: 'Google Fonts', why: 'The lettering', sees: 'Your internet address, when the fonts first load.' },
		{ who: 'Apple, Google, Mozilla or Microsoft', why: 'Carries notifications, if you turn them on', sees: 'That one was sent. The words are encrypted.' }
	];
</script>

{#snippet cross()}<svg viewBox="0 0 12 12" width="13" height="13" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" fill="none" stroke="var(--oxblood)" stroke-width="2.4" stroke-linecap="round" /></svg>{/snippet}

<svelte:head><title>Privacy · Stand Clear</title></svelte:head>

<section class="pad">
	<h1>Privacy</h1>

	<section class="never" aria-labelledby="never">
		<h2 id="never">Never kept</h2>
		<ul>
			<li>{@render cross()}Your position</li>
			<li>{@render cross()}Your name or email</li>
			<li>{@render cross()}Ads or tracking cookies</li>
		</ul>
		<p>When you check in, your phone works out the station itself. Only the station and the day are saved.</p>
	</section>

	<section aria-labelledby="kept">
		<h2 id="kept">Kept on your device and our server</h2>
		<dl>
			{#each KEPT as k (k.what)}
				<div class="row">
					<dt>{k.what}</dt>
					<dd>{k.held}</dd>
					<dd class="until">{k.until}</dd>
				</div>
			{/each}
		</dl>
		<p class="small">A company with no passkey is deleted after 180 days without a visit, or 14 days if it was only tried for a day. After a deletion we keep a scrambled form of its random number for about a year, so your other devices know to clear it.</p>
	</section>

	<section aria-labelledby="others">
		<h2 id="others">Who else is involved</h2>
		<dl>
			{#each OTHERS as o (o.who)}
				<div class="row">
					<dt>{o.who}</dt>
					<dd>{o.sees}</dd>
					<dd class="until">{o.why}</dd>
				</div>
			{/each}
		</dl>
	</section>

	<p class="links">
		<a class="btn small" href="#/settings">Delete or sign out in Settings</a>
		<a class="btn small" href="https://github.com/jackhale98/boston-express/issues" target="_blank" rel="noopener">Ask a question on GitHub</a>
	</p>
	<p class="small muted">Questions on GitHub are public. December 2026.</p>
</section>

<style>
	.pad {
		padding: 16px;
		max-width: 44rem;
	}
	h2 {
		margin: 28px 0 8px;
	}
	.never {
		margin-top: 16px;
		padding: 14px 16px;
		border: 2px solid var(--ink);
		border-radius: 3px;
	}
	.never h2 {
		margin: 0 0 8px;
	}
	.never ul {
		list-style: none;
		margin: 0 0 8px;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 6px 22px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.25rem;
	}
	.never li {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	p {
		margin: 0;
		line-height: 1.5;
	}
	dl {
		margin: 0 0 12px;
		border-top: 2px solid var(--ink);
	}
	.row {
		display: grid;
		grid-template-columns: 9.5rem minmax(0, 1fr) 9rem;
		gap: 4px 16px;
		padding: 10px 0;
		border-bottom: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
		line-height: 1.45;
	}
	dt {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.1rem;
		line-height: 1.25;
	}
	dd {
		margin: 0;
	}
	.until {
		color: var(--ink-2);
		font-size: 0.92rem;
	}
	@media (max-width: 600px) {
		.row {
			grid-template-columns: minmax(0, 1fr);
			gap: 2px;
		}
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin: 24px 0 10px;
	}
</style>
