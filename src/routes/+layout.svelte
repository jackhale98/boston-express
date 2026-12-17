<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { live } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { usage } from '#lib/api.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	let now = $state(Date.now());

	onMount(() => {
		try {
			const t = localStorage.getItem('bx.theme');
			if (t) document.documentElement.dataset.theme = t;
		} catch {
			/* ignore */
		}
		network.load().then(() => {
			if (network.net) {
				live.start();
				game.init();
			}
		});
		const t = setInterval(() => (now = Date.now()), 5000);
		return () => {
			clearInterval(t);
			live.stop();
		};
	});

	const tabs = [
		{ href: '#/', match: (p: string) => p === '/' || p.startsWith('/line') || p.startsWith('/train'), label: 'Board' },
		{ href: '#/timetable', match: (p: string) => p.startsWith('/timetable') || p.startsWith('/station'), label: 'Timetable' },
		{ href: '#/almanac', match: (p: string) => p.startsWith('/almanac'), label: 'Almanac' },
		{ href: '#/passport', match: (p: string) => p.startsWith('/passport'), label: 'Passport' },
		{ href: '#/express', match: (p: string) => p.startsWith('/express'), label: 'Express' }
	];
	const path = $derived(page.url.hash.replace(/^#/, '') || '/');
	const age = $derived(live.updatedAt ? Math.round((now - live.updatedAt) / 1000) : null);
	const latest = $derived(game.state?.log[0]);
</script>

<header class="mast">
	<a class="brand" href="#/">
		<span class="crest" aria-hidden="true">
			<svg viewBox="0 0 40 40" width="34" height="34"><circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" stroke-width="2" /><path d="M9 24h22M12 24l3-8h10l3 8M15 28a2 2 0 1 0 0.1 0M25 28a2 2 0 1 0 0.1 0" fill="none" stroke="currentColor" stroke-width="2" /></svg>
		</span>
		<span class="name">Boston Express Co.</span>
	</a>
	<span class="status" class:stale={age !== null && age > 60} title="Time since the last live update">
		<span class="dot" class:on={age !== null && age < 60}></span>
		{#if network.error}Offline{:else if age === null}Connecting{:else if age < 10}Live{:else}{age}s ago{/if}
	</span>
	<a class="cog" href="#/settings" aria-label="Settings">
		<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm8 4.5-.1-1 2-1.6-2-3.4-2.4.9a8 8 0 0 0-1.7-1L15.5 4h-4l-.4 2.4a8 8 0 0 0-1.7 1l-2.4-.9-2 3.4 2 1.6a8 8 0 0 0 0 2l-2 1.6 2 3.4 2.4-.9a8 8 0 0 0 1.7 1l.4 2.4h4l.4-2.4a8 8 0 0 0 1.7-1l2.4.9 2-3.4-2-1.6.1-1Z" fill="none" stroke="currentColor" stroke-width="1.6" /></svg>
	</a>
</header>

{#if latest && Date.now() - latest.t < 10 * 60_000 && !path.startsWith('/express')}
	<a class="telegraph wire" href="#/express" class:bad={latest.kind === 'bad'}>{latest.text}</a>
{/if}

<main>
	{#if network.error && !network.net}
		<section class="pad">
			<h1>The wire is down</h1>
			<p>Couldn’t reach the MBTA: {network.error}. Check your connection, then try again.</p>
			<button class="btn" onclick={() => network.load(true)}>Try again</button>
		</section>
	{:else if !network.net}
		<section class="pad"><p class="muted">Fetching the timetable from the MBTA…</p></section>
	{:else}
		{@render children()}
	{/if}
	{#if usage.limited}
		<p class="pad small muted">The MBTA is rate-limiting this app, so updates are slower for a minute.</p>
	{/if}
</main>

<nav class="tabs" aria-label="Main">
	{#each tabs as t (t.href)}
		<a href={t.href} aria-current={t.match(path) ? 'page' : undefined}>{t.label}</a>
	{/each}
</nav>

<style>
	.mast {
		position: sticky;
		top: 0;
		z-index: 20;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: calc(env(safe-area-inset-top) + 8px) 14px 8px;
		background: var(--slate);
		color: var(--lamp);
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 8px;
		text-decoration: none;
		flex: 1;
		min-width: 0;
	}
	.name {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.5rem;
		letter-spacing: 0.02em;
		white-space: nowrap;
	}
	.status {
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.95rem;
		display: flex;
		align-items: center;
		gap: 6px;
		opacity: 0.9;
	}
	.dot {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: #7b7b6b;
	}
	.dot.on {
		background: var(--lamp);
	}
	.cog {
		display: flex;
		color: var(--lamp);
	}
	.telegraph {
		display: block;
		padding: 6px 14px;
		background: var(--lamp);
		color: #2a2410;
		font-size: 0.9rem;
		text-decoration: none;
		border-bottom: 1px solid var(--brass);
	}
	.telegraph.bad {
		background: #e9b8a8;
	}
	main {
		padding-bottom: calc(var(--nav-h) + env(safe-area-inset-bottom) + 16px);
		max-width: 900px;
		margin: 0 auto;
	}
	.pad {
		padding: 16px;
	}
	.tabs {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 20;
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		height: calc(var(--nav-h) + env(safe-area-inset-bottom));
		padding-bottom: env(safe-area-inset-bottom);
		background: var(--slate);
	}
	.tabs a {
		display: flex;
		align-items: center;
		justify-content: center;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		color: color-mix(in srgb, var(--lamp) 70%, transparent);
		text-decoration: none;
		border-top: 4px solid transparent;
	}
	.tabs a[aria-current='page'] {
		color: var(--lamp);
		border-top-color: var(--brass);
		background: var(--slate-2);
	}
</style>
