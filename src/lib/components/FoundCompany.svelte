<script lang="ts">
	// The first screen of a new company: where its home office opens. Every city stays open to look
	// around in, and offices elsewhere come later, so this only sets where the company starts.
	import { goto } from '$app/navigation';
	import { CITIES } from '#lib/game/meta.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { city } from '#lib/city.svelte.ts';
	import { goToCity } from '#lib/goto.ts';
	import { LEFT_KEY, startSync } from '#lib/sync.svelte.ts';

	const cities = Object.values(CITIES);
	let busy = $state(false);
	/** Why the last company is no longer on this device, if it just left. */
	const LEFT: Record<string, string> = {
		'deleted-here': 'Your company and its stamps are deleted.',
		deleted: 'Your company was deleted on another device.',
		'signed-out': 'This device was signed out of its company.'
	};
	const left = (() => {
		try {
			return LEFT[sessionStorage.getItem(LEFT_KEY) ?? ''] ?? '';
		} catch {
			return '';
		}
	})();

	async function start(id: string) {
		if (busy) return;
		busy = true;
		try {
			// Open the office in the city on screen, so the first board is that city's.
			if (city.id !== id) await goToCity(id);
			// To the building first, and never after: signing up takes a few seconds, and the player may be at the
			// counter by then. Nor by setting the address, which loads the whole page again before a company kept
			// only here is saved.
			await goto('#/');
			game.found(id);
			try {
				sessionStorage.removeItem(LEFT_KEY);
			} catch {
				/* storage blocked */
			}
			await startSync();
		} finally {
			busy = false;
		}
	}
</script>

<section class="pad">
	{#if left}<p class="left" role="status">{left}</p>{/if}
	<h1>Where does your company start?</h1>
	<p>Your express office opens in one city. You can look around any city from the menu at the top, and open offices in others as the company grows.</p>

	<ul class="cities">
		{#each cities as c (c.id)}
			<li>
				<button class="city" disabled={busy} onclick={() => start(c.id)}>
					<span class="name">{c.name}</span>
					{#if c.pitch}<span class="pitch">{c.pitch}</span>{/if}
					<span class="go">Open the office in {c.name}</span>
				</button>
			</li>
		{/each}
	</ul>

	<p class="small muted">
		Already running a company on another device? <a href="#/settings">Sign in from Settings</a> with a passkey or a link code.
	</p>
</section>

<style>
	.pad {
		padding: 16px;
		max-width: 640px;
		margin: 0 auto;
	}
	.left {
		margin: 0 0 16px;
		padding: 10px 14px;
		border-left: 6px solid var(--brass);
		background: var(--paper-2);
	}
	h1 {
		margin-bottom: 8px;
	}
	.cities {
		list-style: none;
		padding: 0;
		margin: 18px 0;
		display: grid;
		gap: 12px;
	}
	.city {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		width: 100%;
		text-align: left;
		padding: 16px;
		background: var(--paper);
		color: var(--ink);
		border: 2px solid var(--ink);
		border-radius: 4px;
		cursor: pointer;
		font: inherit;
	}
	.city:hover,
	.city:focus-visible {
		background: var(--paper-2);
	}
	.city:focus-visible {
		outline: 3px solid var(--brass);
		outline-offset: 2px;
	}
	.city:disabled {
		opacity: 0.6;
		cursor: progress;
	}
	.name {
		font-family: var(--display);
		font-weight: 800;
		font-size: 2rem;
		line-height: 1;
	}
	.pitch {
		line-height: 1.4;
	}
	.go {
		margin-top: 6px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		border-bottom: 3px solid var(--brass);
	}
</style>
