<script lang="ts">
	import { SOUND_KEY, soundOn } from '#lib/components/Fanfare.svelte';
	import { music } from '#lib/music.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { passport } from '#lib/passport.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import {
		accountSummary,
		addPasskey,
		disablePush,
		enablePush,
		makeLinkCode,
		passkeySignIn,
		passkeysSupported,
		redeemLinkCode,
		refreshPushState,
		signOutOthers,
		testPush,
		server,
		SERVER_URL,
		type AccountSummary,
		type Player
	} from '#lib/dispatcher.svelte.ts';
	import { guide } from '#lib/guide.svelte.ts';
	import { deleteEverything, disableSync, enableSync, joinCompany, sync, syncWanted } from '#lib/sync.svelte.ts';
	import { onMount } from 'svelte';
	import { city } from '#lib/city.svelte.ts';
	import { goToCity } from '#lib/goto.ts';
	import { CITIES } from '#lib/game/meta.ts';

	// ---- runs while the app is closed, and notifications ----
	const running = $derived(sync.on || syncWanted());
	const canPush = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
	const onApple = typeof navigator !== 'undefined' && /iPhone|iPad/.test(navigator.userAgent);
	let syncBusy = $state(false);
	let syncNote = $state('');
	let confirmStop = $state(false);
	onMount(() => {
		if (SERVER_URL) refreshPushState();
	});
	async function setRunning(on: boolean) {
		if (!on && !confirmStop) {
			confirmStop = true;
			return;
		}
		confirmStop = false;
		syncBusy = true;
		syncNote = '';
		try {
			if (on) await enableSync();
			else {
				await disablePush();
				disableSync();
			}
		} catch (e) {
			syncNote = (e as Error).message;
		} finally {
			syncBusy = false;
		}
	}
	let pushNote = $state('');
	let pushBusy = $state(false);
	async function setPush(on: boolean) {
		pushBusy = true;
		pushNote = '';
		try {
			if (on) await enablePush();
			else await disablePush();
		} catch (e) {
			pushNote = (e as Error).message;
		} finally {
			pushBusy = false;
		}
	}
	async function sendTest() {
		pushBusy = true;
		pushNote = 'Sending…';
		try {
			const r = await testPush();
			const ok = r.results.filter((x) => x.status < 300).length;
			const bad = r.results.find((x) => x.status >= 300);
			pushNote = !r.configured
				? 'The server isn’t set up to send notifications.'
				: !r.devices
					? 'This device isn’t registered. Turn notifications off and on again.'
					: ok
						? `Sent to ${ok} device${ok === 1 ? '' : 's'}.`
						: `The push service refused it (${bad?.status}${bad?.error ? `: ${bad.error}` : ''}).`;
		} catch (e) {
			pushNote = (e as Error).message;
		} finally {
			pushBusy = false;
		}
	}

	// ---- the company on other devices ----
	let acct = $state<AccountSummary | null>(null);
	let devBusy = $state(false);
	let devNote = $state('');
	let link = $state<{ code: string; expires: number } | null>(null);
	let codeIn = $state('');
	/** The ways in from another device, open from the start where there is no company yet. */
	let bringing = $state(false);
	const hasProgress = $derived(Boolean(game.state && (game.state.ledger.length || game.state.shipments.length)));
	$effect(() => {
		if (SERVER_URL && sync.on && server.player) accountSummary().then((a) => (acct = a)).catch(() => {});
	});
	async function savePasskey() {
		devBusy = true;
		devNote = '';
		try {
			const r = await addPasskey();
			acct = r;
			devNote = r.synced
				? 'Saved to your password manager.'
				: 'Saved on this device only. A synced password manager carries it to your others.';
		} catch (e) {
			devNote = (e as Error).name === 'NotAllowedError' ? 'No passkey was saved.' : (e as Error).message;
		} finally {
			devBusy = false;
		}
	}
	let confirmOut = $state(false);
	let outKeys = $state(false);
	async function signOut() {
		devBusy = true;
		devNote = '';
		try {
			acct = await signOutOthers(outKeys);
			link = null;
			devNote = 'Signed out. Only this device has the company now.';
			confirmOut = outKeys = false;
		} catch (e) {
			devNote = (e as Error).message;
		} finally {
			devBusy = false;
		}
	}
	async function showCode() {
		devBusy = true;
		devNote = '';
		try {
			link = await makeLinkCode();
		} catch (e) {
			devNote = (e as Error).message;
		} finally {
			devBusy = false;
		}
	}
	async function join(get: () => Promise<Player>) {
		devBusy = true;
		devNote = '';
		try {
			await joinCompany(await get());
			codeIn = '';
			bringing = false;
			acct = await accountSummary().catch(() => null);
			devNote = 'Signed in.';
		} catch (e) {
			devNote = (e as Error).name === 'NotAllowedError' ? 'Sign-in was cancelled.' : (e as Error).message;
		} finally {
			devBusy = false;
		}
	}

	let theme = $state((() => {
		try {
			return localStorage.getItem('bx.theme') ?? 'auto';
		} catch {
			return 'auto';
		}
	})());

	function setTheme(t: string) {
		theme = t;
		try {
			if (t === 'auto') {
				localStorage.removeItem('bx.theme');
				delete document.documentElement.dataset.theme;
			} else {
				localStorage.setItem('bx.theme', t);
				document.documentElement.dataset.theme = t;
			}
		} catch {
			/* ignore */
		}
	}
	// Set before the first paint in app.html; the drawings' movements read it (hq/art/motion.css).
	let moving = $state(typeof document === 'undefined' || document.documentElement.dataset.still === undefined);
	function setMoving(on: boolean) {
		moving = on;
		if (on) delete document.documentElement.dataset.still;
		else document.documentElement.dataset.still = '';
		try {
			if (on) localStorage.removeItem('bx.still');
			else localStorage.setItem('bx.still', 'on');
		} catch {
			/* ignore */
		}
	}
	let sound = $state(soundOn());
	function setSound(on: boolean) {
		sound = on;
		try {
			localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
		} catch {
			/* ignore */
		}
	}
	// The same switch as the top bar's note button.
	const tune = $derived(music.on);
	const setTune = (on: boolean) => music.set(on);
	let confirmDelete = $state(false);
	let deleting = $state(false);
	let deleteNote = $state('');
	async function deleteAll() {
		deleting = true;
		deleteNote = '';
		try {
			// The app opens afresh once it is done.
			await deleteEverything();
		} catch (e) {
			deleteNote = `Nothing was deleted. ${(e as Error).message}`;
			deleting = false;
		}
	}
	let confirmReset = $state(false);
	/** Where a new company is founded: the city on screen unless the player picks another. */
	let newHome = $state(city.id);
	async function startOver() {
		game.reset(newHome);
		confirmReset = false;
		await goToCity(newHome);
	}
</script>

{#snippet toggle(label: string, on: boolean, set: (on: boolean) => void, disabled = false)}
	<button class="switch" type="button" role="switch" aria-checked={on} aria-label={label} {disabled} onclick={() => set(!on)}><span class="knob"></span></button>
{/snippet}

<section class="pad">
	<h1>Settings</h1>

	<section class="group" aria-labelledby="g-device">
		<h2 id="g-device">This device</h2>
		<div class="row">
			<div class="what"><b>Colours</b></div>
			<div class="seg" role="group" aria-label="Colours">
				{#each [['auto', 'Auto'], ['day', 'Day'], ['night', 'Night']] as [v, l] (v)}
					<button aria-pressed={theme === v} onclick={() => setTheme(v)}>{l}</button>
				{/each}
			</div>
		</div>
		<div class="row">
			<div class="what"><b>Moving pictures</b><span>People and things in the building</span></div>
			{@render toggle('Moving pictures', moving, setMoving)}
		</div>
		<div class="row">
			<div class="what"><b>Station bell</b><span>Charters, promotions and medals</span></div>
			{@render toggle('Station bell', sound, setSound)}
		</div>
		<div class="row">
			<div class="what"><b>Music</b><span>Plays softly while the app is open</span></div>
			{@render toggle('Music', tune, setTune)}
		</div>
		{#if guide.fresh}
			<div class="row">
				<div class="what"><b>First steps</b><span>What to do next, over the tabs</span></div>
				{@render toggle('First steps', guide.on, (on) => (on ? guide.open() : guide.close()))}
			</div>
		{/if}
	</section>

	{#if SERVER_URL}
		<section class="group" aria-labelledby="g-company">
			<h2 id="g-company">Your company</h2>
			{#if game.state}
				<div class="row">
					<div class="what">
						<b>Runs while the app is closed</b>
						{#if sync.on && sync.error}<span>Last problem: {sync.error}</span>
						{:else if sync.on && sync.at}<span>Synced <span class="num">{new Date(sync.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span></span>
						{:else if !running}<span>Cargo stops when you close the app</span>{/if}
					</div>
					{@render toggle('Runs while the app is closed', running, setRunning, syncBusy)}
					{#if confirmStop}
						<div class="confirm">
							<p>Turn it back on later and your company returns to how it is now. Anything you do in between is lost.</p>
							<div class="actions">
								<button class="btn small danger" onclick={() => setRunning(false)}>Turn it off</button>
								<button class="btn small" onclick={() => (confirmStop = false)}>Keep it running</button>
							</div>
						</div>
					{/if}
					{#if syncNote}<p class="note" role="status">{syncNote}</p>{/if}
				</div>
				<div class="row">
					<div class="what">
						<b>Notifications</b>
						<span>{canPush ? 'Late, held and delivered cargo' : onApple ? 'Add the app to your Home Screen first' : 'Not available in this browser'}</span>
					</div>
					{@render toggle('Notifications', server.pushOn, setPush, pushBusy || !canPush || !sync.on)}
					{#if server.pushOn}<div class="actions"><button class="btn small" disabled={pushBusy} onclick={sendTest}>Send a test</button></div>{/if}
					{#if pushNote}<p class="note" role="status">{pushNote}</p>{/if}
				</div>
			{/if}
			{#if sync.on}
				<div class="row">
					<div class="what">
						<b>Devices</b>
						<span>{!acct ? '…' : acct.devices === 1 ? 'Only this one' : `This one and ${acct.devices - 1} other${acct.devices === 2 ? '' : 's'}`}</span>
					</div>
					<div class="actions side">
						<button class="btn small" disabled={devBusy} onclick={showCode}>Link a device</button>
						{#if acct && acct.devices > 1 && !confirmOut}<button class="btn small" disabled={devBusy} onclick={() => (confirmOut = true)}>Sign out the other{acct.devices === 2 ? '' : 's'}</button>{/if}
					</div>
					{#if link}
						<div class="linked">
							<p class="code num" aria-live="polite">{link.code}</p>
							<p>Enter it in Settings on the other device by <span class="num">{new Date(link.expires).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>.</p>
						</div>
					{/if}
					{#if confirmOut && acct}
						<div class="confirm">
							<p>The company is cleared from {acct.devices === 2 ? 'the other device' : `the other ${acct.devices - 1} devices`} and stays here.</p>
							{#if acct.passkeys}
								<label class="check"><input type="checkbox" bind:checked={outKeys} /> Also remove the saved passkey{acct.passkeys === 1 ? '' : 's'}, so {acct.passkeys === 1 ? 'it' : 'they'} can’t sign back in</label>
							{/if}
							<div class="actions">
								<button class="btn small danger" disabled={devBusy} onclick={signOut}>Sign {acct.devices === 2 ? 'it' : 'them'} out</button>
								<button class="btn small" disabled={devBusy} onclick={() => (confirmOut = false)}>Leave signed in</button>
							</div>
						</div>
					{/if}
				</div>
				{#if passkeysSupported()}
					<div class="row">
						<div class="what">
							<b>Passkey</b>
							<span>{acct?.passkeys ? `${acct.passkeys} saved` : 'Your way back in if this device is lost'}</span>
						</div>
						<div class="actions side"><button class="btn small" disabled={devBusy} onclick={savePasskey}>{acct?.passkeys ? 'Save another' : 'Save a passkey'}</button></div>
					</div>
				{/if}
			{/if}
			<div class="row">
				<div class="what">
					<b>Bring in a company</b>
					<span>{hasProgress ? 'Replaces this one, keeps both sets of stamps' : 'From another device'}</span>
				</div>
				{#if game.state}<div class="actions side"><button class="btn small" aria-expanded={bringing} onclick={() => (bringing = !bringing)}>{bringing ? 'Cancel' : 'Sign in'}</button></div>{/if}
				{#if bringing || !game.state}
					<div class="ways">
						{#if passkeysSupported()}<button class="btn small" disabled={devBusy} onclick={() => join(passkeySignIn)}>Use a passkey</button>{/if}
						<form class="code-row" onsubmit={(e) => (e.preventDefault(), codeIn.trim() && join(() => redeemLinkCode(codeIn)))}>
							<label class="sr-only" for="linkcode">Link code</label>
							<input id="linkcode" bind:value={codeIn} placeholder="Link code, like K7MP-3QXR" autocomplete="off" autocapitalize="characters" spellcheck="false" />
							<button class="btn small" disabled={devBusy || !codeIn.trim()}>Use code</button>
						</form>
					</div>
				{/if}
			</div>
			{#if devNote}<p class="note" role="status">{devNote}</p>{/if}
		</section>
	{/if}

	{#if game.state || Object.keys(passport.stamps).length}
		<section class="group" aria-labelledby="g-erase">
			<h2 id="g-erase">Erase</h2>
			<div class="erase" role="table" aria-label="What each one erases">
				<div class="erow ehead" role="row">
					<span role="columnheader"><span class="sr-only">Choice</span></span>
					<span role="columnheader">Company</span>
					<span role="columnheader">Stamps</span>
					<span role="columnheader">Sign-ins</span>
				</div>
				{#if game.state}
					<div class="erow" role="row">
						<span role="cell"><button class="btn small" aria-expanded={confirmReset} onclick={() => ((confirmReset = !confirmReset), (confirmDelete = false))}>Start over</button></span>
						<span role="cell">{@render erased(true)}</span>
						<span role="cell">{@render erased(false)}</span>
						<span role="cell">{@render erased(false)}</span>
					</div>
				{/if}
				<div class="erow" role="row">
					<span role="cell"><button class="btn small danger" aria-expanded={confirmDelete} onclick={() => ((confirmDelete = !confirmDelete), (confirmReset = false))}>Delete everything</button></span>
					<span role="cell">{@render erased(true)}</span>
					<span role="cell">{@render erased(true)}</span>
					<span role="cell">{@render erased(true)}</span>
				</div>
			</div>
			{#if confirmReset}
				<div class="confirm">
					<p>Where does the new company start?</p>
					<div class="seg" role="group" aria-label="Found the new company in">
						{#each Object.values(CITIES) as c (c.id)}
							<button aria-pressed={newHome === c.id} onclick={() => (newHome = c.id)}>{c.name}</button>
						{/each}
					</div>
					<div class="actions">
						<button class="btn small danger" onclick={startOver}>Erase and start over</button>
						<button class="btn small" onclick={() => (confirmReset = false)}>Keep my company</button>
					</div>
				</div>
			{/if}
			{#if confirmDelete}
				<div class="confirm">
					<p>Gone from every device and the server. This can’t be undone.</p>
					<div class="actions">
						<button class="btn small danger" disabled={deleting} onclick={deleteAll}>{deleting ? 'Deleting…' : 'Delete it all'}</button>
						<button class="btn small" disabled={deleting} onclick={() => (confirmDelete = false)}>Keep it</button>
					</div>
				</div>
			{/if}
			{#if deleteNote}<p class="note" role="status">{deleteNote}</p>{/if}
		</section>
	{/if}

	<section class="group" aria-labelledby="g-about">
		<h2 id="g-about">About</h2>
		<div class="row">
			<div class="what">
				<b>{city.pack.name} map and timetable</b>
				<span>{network.net ? `Fetched ${new Date(network.net.fetchedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Not fetched yet'}</span>
			</div>
			<div class="actions side"><button class="btn small" onclick={() => network.load(true)} disabled={network.loading}>{network.loading ? 'Fetching…' : 'Fetch again'}</button></div>
		</div>
		<p class="links"><a href="#/privacy">Privacy</a><a href="welcome/">Front page</a><a href="https://github.com/jackhale98/boston-express" target="_blank" rel="noopener">Source code</a></p>
		<p class="small">Unofficial: not affiliated with or endorsed by the MBTA or the MTA. Train data can lag or be wrong, so check official sources before you travel.</p>
		<details class="small">
			<summary>Credits</summary>
			<dl>
				<dt>Trains</dt>
				<dd>MBTA V3 API, under the MassDOT Developers License Agreement; the MTA’s open data feeds</dd>
				<dt>Water</dt>
				<dd>© OpenStreetMap contributors; New York’s from the U.S. Census Bureau</dd>
				<dt>Old maps</dt>
				<dd>U.S. Geological Survey, 1890s and 1900s, public domain</dd>
				<dt>Music</dt>
				<dd>Samples from VSCO 2 CE and VCSL by Versilian Studios (CC0); upright piano sampled by Simon Dalzell (Ivy Audio)</dd>
			</dl>
		</details>
	</section>
</section>

{#snippet erased(yes: boolean)}
	{#if yes}
		<svg viewBox="0 0 12 12" width="14" height="14" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" fill="none" stroke="var(--oxblood)" stroke-width="2.4" stroke-linecap="round" /></svg><span class="sr-only">Erased</span>
	{:else}<span class="kept">kept</span>{/if}
{/snippet}

<style>
	.pad {
		padding: 16px;
		max-width: 40rem;
	}
	h1 {
		margin-bottom: 4px;
	}
	.group {
		margin-top: 24px;
	}
	.group h2 {
		margin: 0;
		padding-bottom: 8px;
		border-bottom: 2px solid var(--ink);
	}
	/* A setting: what it is on the left, its control on the right, anything it opens underneath. */
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 16px;
		min-height: 60px;
		padding: 10px 0;
		box-sizing: border-box;
		border-bottom: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
	}
	.what {
		flex: 1 1 9rem;
		min-width: 0;
	}
	.what b {
		display: block;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.15rem;
		line-height: 1.2;
	}
	.what > span {
		display: block;
		color: var(--ink-2);
		font-size: 0.88rem;
		line-height: 1.35;
	}
	.switch {
		flex: none;
		width: 56px;
		height: 32px;
		padding: 2px;
		box-sizing: border-box;
		border: 2px solid var(--ink);
		border-radius: 16px;
		background: transparent;
		cursor: pointer;
		position: relative;
	}
	/* The whole 44 px a thumb needs, without a taller switch. */
	.switch::after {
		content: '';
		position: absolute;
		inset: -8px -4px;
	}
	.knob {
		display: block;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		box-sizing: border-box;
		border: 2px solid var(--ink);
		transition: transform 0.15s;
	}
	.switch[aria-checked='true'] {
		background: var(--ink);
	}
	.switch[aria-checked='true'] .knob {
		transform: translateX(24px);
		background: var(--paper);
		border-color: var(--paper);
	}
	.switch:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.seg {
		display: inline-flex;
		border: 2px solid var(--ink);
		border-radius: 3px;
		overflow: hidden;
	}
	.seg button {
		border: 0;
		background: transparent;
		padding: 8px 14px;
		cursor: pointer;
		font-family: var(--display);
		font-weight: 700;
	}
	.seg button + button {
		border-left: 1px solid var(--ink);
	}
	.seg button[aria-pressed='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.seg button:focus-visible {
		outline-offset: -4px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		flex-basis: 100%;
	}
	.actions.side {
		flex: 0 1 auto;
		justify-content: flex-end;
	}
	.confirm,
	.linked,
	.ways,
	.row .note {
		flex-basis: 100%;
	}
	.confirm {
		box-sizing: border-box;
		padding: 12px 14px;
		border-left: 6px solid var(--oxblood);
		background: var(--paper-2);
	}
	.group > .confirm {
		margin-top: 12px;
	}
	.confirm p {
		margin: 0;
		line-height: 1.45;
	}
	.confirm > * + * {
		margin-top: 12px;
	}
	.note {
		margin: 0;
		font-size: 0.95rem;
	}
	.group > .note {
		margin-top: 10px;
	}
	.linked p {
		margin: 0;
	}
	.check {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		font-size: 0.95rem;
		line-height: 1.4;
	}
	.check input {
		width: 20px;
		height: 20px;
		flex: none;
		margin: 0;
	}
	.ways {
		display: grid;
		justify-items: start;
		gap: 10px;
	}
	.code-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 8px;
		width: 100%;
	}
	.code-row input {
		width: 100%;
		box-sizing: border-box;
		padding: 8px 10px;
		border: 2px solid var(--ink);
		background: var(--paper);
		border-radius: 3px;
		min-width: 0;
	}
	.code {
		font-family: var(--display);
		font-weight: 800;
		font-size: 2.2rem;
		letter-spacing: 0.08em;
	}
	/* What each way of erasing takes, side by side. */
	.erow {
		display: grid;
		grid-template-columns: minmax(8.5rem, 1.6fr) repeat(3, minmax(0, 1fr));
		align-items: center;
		min-height: 56px;
		border-bottom: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
	}
	.erow > * + * {
		text-align: center;
	}
	.ehead {
		min-height: 36px;
		font-family: var(--display);
		font-weight: 700;
	}
	.kept {
		color: var(--ink-2);
		font-size: 0.88rem;
	}
	.danger {
		border-color: var(--oxblood);
		color: var(--oxblood);
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 20px;
		margin: 14px 0;
	}
	.group > .small {
		margin: 0 0 10px;
		line-height: 1.45;
	}
	summary {
		cursor: pointer;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
	}
	dl {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 6px 14px;
		margin: 10px 0 0;
	}
	dt {
		font-weight: 600;
	}
	dd {
		margin: 0;
	}
</style>
