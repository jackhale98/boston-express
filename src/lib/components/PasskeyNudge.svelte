<script lang="ts">
	// A one-line prompt, once a new company has made its first delivery, to save a passkey: it signs the
	// company in on other devices, and brings it back if this browser's storage is cleared. Snoozed for a few
	// days by "Not now"; gone once one is saved.
	import { accountSummary, addPasskey, passkeysSupported, server, SERVER_URL } from '#lib/dispatcher.svelte.ts';
	import { sync } from '#lib/sync.svelte.ts';

	let { deliveries }: { deliveries: number } = $props();

	const KEY = 'bx.passkeyNudge';
	const SNOOZE_MS = 3 * 24 * 3600_000;
	const read = () => {
		try {
			return Number(localStorage.getItem(KEY) ?? 0) || 0;
		} catch {
			return 0;
		}
	};
	let snoozedUntil = $state(read());
	let passkeys = $state<number | null>(null);
	let busy = $state(false);
	let note = $state('');
	let saved = $state(false);

	const eligible = $derived(!!SERVER_URL && sync.on && !!server.player && passkeysSupported() && deliveries >= 1 && Date.now() > snoozedUntil);
	$effect(() => {
		if (eligible && passkeys === null)
			accountSummary()
				.then((a) => (passkeys = a.passkeys))
				.catch(() => {});
	});

	function snooze(ms: number) {
		snoozedUntil = Date.now() + ms;
		try {
			localStorage.setItem(KEY, String(snoozedUntil));
		} catch {
			/* private mode: it asks again next visit */
		}
	}
	async function save() {
		busy = true;
		note = '';
		try {
			const r = await addPasskey();
			passkeys = r.passkeys;
			saved = true;
			note = r.synced ? 'Saved. On a new device, open Settings and sign in with it.' : 'Saved on this device only. To use it on other devices, save passkeys to a synced password manager.';
			setTimeout(() => (saved = false), 8000);
		} catch (e) {
			note = (e as Error).name === 'NotAllowedError' ? '' : (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

{#if saved}
	<p class="nudge small" role="status">{note}</p>
{:else if eligible && passkeys === 0}
	<div class="nudge" role="region" aria-label="Back up your company">
		<p><b>Back up your company.</b> <span class="small">Save a passkey to play on your other devices, and to get it back if this browser forgets it.</span></p>
		{#if note}<p class="small err" role="status">{note}</p>{/if}
		<div class="actions">
			<button class="btn small primary" disabled={busy} onclick={save}>Save a passkey</button>
			<button class="btn small" disabled={busy} onclick={() => snooze(SNOOZE_MS)}>Not now</button>
		</div>
	</div>
{/if}

<style>
	.nudge {
		margin: 10px 0 4px;
		padding: 8px 12px;
		border-left: 3px solid var(--brass);
		background: color-mix(in srgb, var(--brass) 10%, transparent);
	}
	.nudge p {
		margin: 0;
	}
	.actions {
		display: flex;
		gap: 8px;
		margin-top: 6px;
	}
	.err {
		color: var(--oxblood);
		margin-top: 4px;
	}
</style>
