<script lang="ts">
	import { apiKey, hasSharedKey, setOwnKey, usage } from '#lib/api.svelte.ts';
	import { live } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { disablePush, enablePush, refreshPushState, server, SERVER_URL } from '#lib/dispatcher.svelte.ts';
	import { disableSync, enableSync, sync, syncWanted } from '#lib/sync.svelte.ts';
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
	.danger {
		border-color: var(--oxblood);
		color: var(--oxblood);
	}
</style>
