<script lang="ts">
	import { apiKey, hasSharedKey, setOwnKey, usage } from '#lib/api.svelte.ts';
	import { live } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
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
		server,
		SERVER_URL,
		type AccountSummary,
		type Player
	} from '#lib/dispatcher.svelte.ts';
	import { disableSync, enableSync, joinCompany, sync, syncWanted } from '#lib/sync.svelte.ts';
	import { onMount } from 'svelte';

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
			syncNote = 'On. Your company now runs on the Dispatcher, and this device gets a notification when cargo is held or delivered.';
		} catch (e) {
			syncNote = (e as Error).message;
		} finally {
			syncBusy = false;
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

	let key = $state((() => {
		try {
			return localStorage.getItem('bx.apiKey') ?? '';
		} catch {
			return '';
		}
	})());
	let theme = $state((() => {
		try {
			return localStorage.getItem('bx.theme') ?? 'auto';
		} catch {
			return 'auto';
		}
	})());
	let saved = $state('');

	function saveKey() {
		setOwnKey(key);
		saved = key ? 'Saved. Your own key is used from now on.' : 'Cleared. Using the shared key.';
	}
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
	let confirmReset = $state(false);
</script>

<section class="pad">
	<h1>Settings</h1>

	<h2>Appearance</h2>
	<div class="seg" role="radiogroup" aria-label="Theme">
		{#each [['auto', 'Match my device'], ['day', 'Day shift'], ['night', 'Night shift']] as [v, l] (v)}
			<button role="radio" aria-checked={theme === v} onclick={() => setTheme(v)}>{l}</button>
		{/each}
	</div>

	<h2>MBTA data key</h2>
	<p>
		{#if apiKey()}This app is using {key ? 'your own key' : 'the shared key'}. Live positions refresh every {live.interval / 1000} seconds.{:else}No key is set, so positions refresh every {live.interval / 1000} seconds within the MBTA’s keyless limit.{/if}
		{hasSharedKey() ? '' : ' The shared key has not been added to this build yet.'}
	</p>
	<p class="small muted">A free key from the MBTA keeps you clear of everyone else’s traffic. It stays on this device.</p>
	<div class="row">
		<input type="text" bind:value={key} placeholder="Paste your MBTA API key" autocomplete="off" spellcheck="false" aria-label="Your MBTA API key" />
		<button class="btn small" onclick={saveKey}>Save key</button>
	</div>
	{#if saved}<p class="small">{saved}</p>{/if}
	<p class="small"><a href="https://api-v3.mbta.com/register" target="_blank" rel="noopener">Get a free key from the MBTA</a></p>
	<p class="small muted">Requests in the last minute: {usage.recent.filter((t) => Date.now() - t < 60_000).length}.</p>

	<h2>Timetable data</h2>
	<p class="small">Network fetched {network.net ? new Date(network.net.fetchedAt).toLocaleString() : 'never'}.</p>
	<button class="btn small" onclick={() => network.load(true)} disabled={network.loading}>{network.loading ? 'Fetching…' : 'Fetch it again'}</button>

	{#if SERVER_URL}
		<h2>Keep my company running while the app is closed</h2>
		<p>
			The Dispatcher watches the trains for you, moves your cargo while your phone is locked, and sends a notification when
			a shipment is held or delivered.
		</p>
		<p class="small muted">On iPhone, add the app to your Home Screen first; notifications only reach installed web apps there.</p>
		{#if sync.on || syncWanted()}
			<p class="small">
				Running on the Dispatcher{server.pushOn ? ', with notifications on this device' : ''}.
				{#if sync.at}Last synced {new Date(sync.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })}.{/if}
			</p>
			<button class="btn small" disabled={syncBusy} onclick={turnOff}>Stop running it on the Dispatcher</button>
		{:else}
			<button class="btn small" disabled={syncBusy} onclick={turnOn}>{syncBusy ? 'Connecting…' : 'Keep it running'}</button>
		{/if}
		{#if syncNote}<p class="small">{syncNote}</p>{/if}
		{#if sync.error}<p class="small muted">Last problem: {sync.error}</p>{/if}

		<h2>Your company on other devices</h2>
		{#if sync.on}
			{#if acct}
				<p class="small">
					This company is on {acct.devices} device{acct.devices === 1 ? '' : 's'}{acct.passkeys ? `, with ${acct.passkeys} passkey${acct.passkeys === 1 ? '' : 's'}` : ''}.
				</p>
			{/if}
			{#if passkeysSupported()}
				<p>Save a passkey, and any device that shares your password manager can sign in to this company. No password or email.</p>
				<button class="btn small" disabled={devBusy} onclick={savePasskey}>Save a passkey</button>
			{/if}
			<p class="small">Or link one device directly with a code it can use once.</p>
			<button class="btn small" disabled={devBusy} onclick={showCode}>Show a link code</button>
			{#if link}
				<p class="code num" aria-live="polite">{link.code}</p>
				<p class="small muted">
					On the other device, open Settings and enter this code before {new Date(link.expires).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.
				</p>
			{/if}
		{/if}

		<h3>Use a company from another device</h3>
		{#if hasProgress}
			<p class="small">This replaces the company on this device with that one. Stamps in your ticket book are kept from both.</p>
		{/if}
		{#if passkeysSupported()}
			<button class="btn small" disabled={devBusy} onclick={() => join(passkeySignIn)}>Sign in with a passkey</button>
		{/if}
		<form class="row" onsubmit={(e) => (e.preventDefault(), codeIn.trim() && join(() => redeemLinkCode(codeIn)))}>
			<label class="sr-only" for="linkcode">Link code</label>
			<input id="linkcode" bind:value={codeIn} placeholder="Link code, like K7MP-3QXR" autocomplete="off" autocapitalize="characters" spellcheck="false" />
			<button class="btn small" disabled={devBusy || !codeIn.trim()}>Use code</button>
		</form>
		{#if devNote}<p class="small" role="status">{devNote}</p>{/if}
	{/if}

	<h2>Your company</h2>
	{#if !confirmReset}
		<button class="btn small" onclick={() => (confirmReset = true)}>Start the company over</button>
	{:else}
		<p>This erases your cash, upgrades, shipments and ledger. Your passport stamps stay.</p>
		<button class="btn small danger" onclick={() => { game.reset(); confirmReset = false; }}>Erase and start over</button>
		<button class="btn small" onclick={() => (confirmReset = false)}>Keep my company</button>
	{/if}

	<h2>About</h2>
	<p class="small"><a href="welcome/">About Boston Express Co.</a></p>
	<p class="small">Boston Express Co. is an unofficial, open-source app. It isn’t affiliated with or endorsed by the MBTA. Data comes from the MBTA V3 API under the MassDOT Developers License Agreement, and may lag or be wrong, so check official sources before you travel. Water and shoreline © OpenStreetMap contributors. The old base map is from the U.S. Geological Survey’s 1893–1903 topographic sheets, in the public domain.</p>
	<p class="small"><a href="https://github.com/jackhale98/boston-express" target="_blank" rel="noopener">Source code on GitHub</a></p>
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
	.row {
		display: flex;
		gap: 8px;
	}
	input {
		flex: 1;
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
