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
	import { deleteEverything, disableSync, enableSync, joinCompany, sync, syncWanted } from '#lib/sync.svelte.ts';
	import { onMount } from 'svelte';
	import { city } from '#lib/city.svelte.ts';
	import { goToCity } from '#lib/goto.ts';
	import { CITIES } from '#lib/game/meta.ts';

	let syncBusy = $state(false);
	let syncNote = $state('');
	onMount(() => {
		if (SERVER_URL) refreshPushState();
	});
	async function turnOn() {
		syncBusy = true;
		syncNote = '';
		try {
			await enableSync();
			await enablePush();
			syncNote = 'On. Your company now runs on the Dispatcher, and this device gets a notification when cargo runs late, is held or is delivered.';
		} catch (e) {
			syncNote = (e as Error).message;
		} finally {
			syncBusy = false;
		}
	}
	let pushNote = $state('');
	let pushBusy = $state(false);
	async function sendTest() {
		pushBusy = true;
		pushNote = 'Sending…';
		try {
			const r = await testPush();
			const ok = r.results.filter((x) => x.status < 300).length;
			const bad = r.results.find((x) => x.status >= 300);
			pushNote = !r.configured
				? 'The Dispatcher has no notification keys, so it can’t send any. They need setting on the server.'
				: !r.devices
					? 'No device is registered for this company. Turn notifications on again.'
					: ok
						? `Sent to ${ok} device${ok === 1 ? '' : 's'}. It should arrive within a few seconds.`
						: `The push service refused it (${bad?.status}${bad?.error ? `: ${bad.error}` : ''}).`;
		} catch (e) {
			pushNote = (e as Error).message;
		} finally {
			pushBusy = false;
		}
	}
	async function notificationsOn() {
		pushBusy = true;
		try {
			await enablePush();
			pushNote = 'Notifications are on for this device.';
		} catch (e) {
			pushNote = (e as Error).message;
		} finally {
			pushBusy = false;
		}
	}
	async function turnOff() {
		syncBusy = true;
		try {
			await disablePush();
			disableSync();
			syncNote = 'Off. Your company runs only while the app is open.';
		} catch (e) {
			syncNote = (e as Error).message;
		} finally {
			syncBusy = false;
		}
	}

	// ---- the company on other devices ----
	let acct = $state<AccountSummary | null>(null);
	let devBusy = $state(false);
	let devNote = $state('');
	let link = $state<{ code: string; expires: number } | null>(null);
	let codeIn = $state('');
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
				? 'Saved to your password manager. On another device, open Settings and choose Sign in with a passkey.'
				: 'Saved, but only on this device. To use it elsewhere, save passkeys to iCloud Keychain, Google Password Manager or another synced password manager.';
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
			acct = await accountSummary().catch(() => null);
			devNote = 'Signed in. This device now runs the same company.';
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

<section class="pad">
	<h1>Settings</h1>

	<section class="group">
		<h2>City</h2>
		<p>The Board, the Timetable and the Almanac show one city at a time. Your company works where it has an office.</p>
		<div class="seg" role="radiogroup" aria-label="City shown">
			{#each Object.values(CITIES) as c (c.id)}
				<button role="radio" aria-checked={city.id === c.id} onclick={() => goToCity(c.id)}>{c.name}</button>
			{/each}
		</div>
	</section>

	<section class="group">
		<h2>Appearance</h2>
		<div class="seg" role="radiogroup" aria-label="Theme">
			{#each [['auto', 'Match my device'], ['day', 'Day shift'], ['night', 'Night shift']] as [v, l] (v)}
				<button role="radio" aria-checked={theme === v} onclick={() => setTheme(v)}>{l}</button>
			{/each}
		</div>
		<p>A new charter, a promotion or a medal rings the station bell.</p>
		<div class="seg" role="radiogroup" aria-label="Station bell">
			<button role="radio" aria-checked={sound} onclick={() => setSound(true)}>Ring the bell</button>
			<button role="radio" aria-checked={!sound} onclick={() => setSound(false)}>Quiet</button>
		</div>
		<p>Music is off unless you turn it on, here or with the note button in the top bar. Then it plays softly while the app is open, a different version on each kind of page. Turned on with a tap, it plays even with an iPhone's ringer off (pausing other audio, as any player does); left on from an earlier visit, it starts alongside your podcast instead, and the ringer switch silences it. Each version downloads once, about 1.5 MB; nothing is downloaded while the music is off.</p>
		<div class="seg" role="radiogroup" aria-label="Music">
			<button role="radio" aria-checked={tune} onclick={() => setTune(true)}>Play the music</button>
			<button role="radio" aria-checked={!tune} onclick={() => setTune(false)}>No music</button>
		</div>
		<p class="small muted">Music performed with samples from VSCO 2 CE and VCSL by Versilian Studios (CC0); upright piano sampled by Simon Dalzell (Ivy Audio).</p>
	</section>

	{#if SERVER_URL}
		<section class="group">
			<h2>Run while the app is closed</h2>
			<p>The Dispatcher moves your cargo while your phone is locked and tells you when a shipment runs late, is held or is delivered.</p>
			<p class="muted">On iPhone, add the app to your Home Screen first; notifications only reach installed web apps there.</p>
			{#if sync.on || syncWanted()}
				<p>
					Running on the Dispatcher{server.pushOn ? ', with notifications on this device' : ''}.
					{#if sync.at}Last synced {new Date(sync.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })}.{/if}
				</p>
				<div class="actions">
					{#if server.pushOn}
						<button class="btn small" disabled={pushBusy} onclick={sendTest}>Send a test notification</button>
					{:else}
						<button class="btn small" disabled={pushBusy} onclick={notificationsOn}>Turn on notifications</button>
					{/if}
					<button class="btn small" disabled={syncBusy} onclick={turnOff}>Stop running it on the Dispatcher</button>
				</div>
				{#if pushNote}<p class="note" role="status">{pushNote}</p>{/if}
			{:else}
				<div class="actions"><button class="btn small" disabled={syncBusy} onclick={turnOn}>{syncBusy ? 'Connecting…' : 'Keep it running'}</button></div>
			{/if}
			{#if syncNote}<p class="note">{syncNote}</p>{/if}
			{#if sync.error}<p class="note muted">Last problem: {sync.error}</p>{/if}
		</section>

		<section class="group">
			<h2>Your company on other devices</h2>
			{#if sync.on}
				{#if acct}
					<p>This company is on {acct.devices} device{acct.devices === 1 ? '' : 's'}{acct.passkeys ? `, with ${acct.passkeys} passkey${acct.passkeys === 1 ? '' : 's'}` : ''}.</p>
				{/if}
				<p>Save a passkey to sign in on any device that shares your password manager, or show a one-time code to link one device.</p>
				<div class="actions">
					{#if passkeysSupported()}<button class="btn small" disabled={devBusy} onclick={savePasskey}>Save a passkey</button>{/if}
					<button class="btn small" disabled={devBusy} onclick={showCode}>Show a link code</button>
					{#if acct && acct.devices > 1 && !confirmOut}<button class="btn small" disabled={devBusy} onclick={() => (confirmOut = true)}>Sign out the other devices</button>{/if}
				</div>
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
				{#if link}
					<p class="code num" aria-live="polite">{link.code}</p>
					<p class="muted">Enter it in Settings on the other device before {new Date(link.expires).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.</p>
				{/if}
			{:else}
				<p class="muted">To save a passkey or link another device, keep the company running on the Dispatcher (above).</p>
			{/if}

			<h3>Use a company from another device</h3>
			{#if hasProgress}
				<p>This replaces the company on this device with that one. Stamps in your ticket book are kept from both.</p>
			{/if}
			{#if passkeysSupported()}
				<div class="actions"><button class="btn small" disabled={devBusy} onclick={() => join(passkeySignIn)}>Sign in with a passkey</button></div>
			{/if}
			<form class="code-row" onsubmit={(e) => (e.preventDefault(), codeIn.trim() && join(() => redeemLinkCode(codeIn)))}>
				<label class="sr-only" for="linkcode">Link code</label>
				<input id="linkcode" bind:value={codeIn} placeholder="Link code, like K7MP-3QXR" autocomplete="off" autocapitalize="characters" spellcheck="false" />
				<button class="btn small" disabled={devBusy || !codeIn.trim()}>Use code</button>
			</form>
			{#if devNote}<p class="note" role="status">{devNote}</p>{/if}
		</section>
	{/if}

	<section class="group">
		<h2>Start over</h2>
		{#if !confirmReset}
			<p>Erase this company and begin again with a new one.</p>
			<div class="actions"><button class="btn small" onclick={() => (confirmReset = true)}>Start the company over</button></div>
		{:else}
			<p>This erases your cash, upgrades, shipments and ledger. Your passport stamps stay.</p>
			<div class="seg" role="radiogroup" aria-label="Found the new company in">
				{#each Object.values(CITIES) as c (c.id)}
					<button role="radio" aria-checked={newHome === c.id} onclick={() => (newHome = c.id)}>Found it in {c.name}</button>
				{/each}
			</div>
			<div class="actions">
				<button class="btn small danger" onclick={startOver}>Erase and start over</button>
				<button class="btn small" onclick={() => (confirmReset = false)}>Keep my company</button>
			</div>
		{/if}
	</section>

	{#if game.state || Object.keys(passport.stamps).length}
		<section class="group">
			<h2>Delete everything</h2>
			{#if !confirmDelete}
				<p>Your company, stamps, passkeys and sign-ins, from every device and the server.</p>
				<div class="actions"><button class="btn small" onclick={() => (confirmDelete = true)}>Delete my company and stamps</button></div>
			{:else}
				<p>This can’t be undone.</p>
				<div class="actions">
					<button class="btn small danger" disabled={deleting} onclick={deleteAll}>{deleting ? 'Deleting…' : 'Delete it all'}</button>
					<button class="btn small" disabled={deleting} onclick={() => (confirmDelete = false)}>Keep my company</button>
				</div>
			{/if}
			{#if deleteNote}<p class="note" role="status">{deleteNote}</p>{/if}
		</section>
	{/if}

	<section class="group">
		<h2>Train data</h2>
		<p>Live trains refresh every 10 seconds, through the Dispatcher. {city.pack.name}’s network was fetched {network.net ? new Date(network.net.fetchedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'}.</p>
		<div class="actions">
			<button class="btn small" onclick={() => network.load(true)} disabled={network.loading}>{network.loading ? 'Fetching…' : 'Fetch it again'}</button>
		</div>
	</section>

	<section class="group">
		<h2>About</h2>
		<p>Stand Clear is an unofficial, open-source app, not affiliated with or endorsed by the MBTA or the MTA. Boston’s data comes from the MBTA V3 API under the MassDOT Developers License Agreement, and New York’s from the MTA’s open data feeds. Either may lag or be wrong, so check official sources before you travel. Water and shoreline © OpenStreetMap contributors. The old base maps are the U.S. Geological Survey’s sheets of the 1890s and 1900s, in the public domain.</p>
		<p class="links"><a href="#/privacy">Privacy</a><a href="welcome/">About Stand Clear</a><a href="https://github.com/jackhale98/boston-express" target="_blank" rel="noopener">Source code on GitHub</a></p>
	</section>
</section>

<style>
	.pad {
		padding: 16px;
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
		padding: 8px 12px;
		cursor: pointer;
		font-family: var(--display);
		font-weight: 700;
	}
	.seg button + button {
		border-left: 1px solid var(--ink);
	}
	.seg button[aria-checked='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	h1 {
		margin-bottom: 4px;
	}
	/* One rhythm for every section: a rule, the heading, a line or two, then its buttons. */
	.group {
		margin-top: 24px;
		padding-top: 20px;
		border-top: 1px solid var(--rule, color-mix(in srgb, var(--ink) 20%, transparent));
		max-width: 38rem;
	}
	.group h2 {
		margin: 0 0 10px;
	}
	.group h3 {
		margin: 24px 0 8px;
	}
	.group p {
		margin: 0 0 8px;
		font-size: 0.95rem;
		line-height: 1.5;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 12px;
	}
	.note {
		margin-top: 10px !important;
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 20px;
	}
	.confirm {
		margin-top: 14px;
		padding: 12px 14px;
		border-left: 6px solid var(--oxblood);
		background: var(--paper-2);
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
	.code-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 8px;
		margin-top: 12px;
	}
	input {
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
		margin: 8px 0 0;
	}
	.danger {
		border-color: var(--oxblood);
		color: var(--oxblood);
	}
</style>
