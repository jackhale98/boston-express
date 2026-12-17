<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { live } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { isNight } from '#lib/game/engine.ts';
	import { usage } from '#lib/api.svelte.ts';
	import Logo from '#lib/components/Logo.svelte';
	import { startSync } from '#lib/sync.svelte.ts';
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
				game.init().then(() => startSync());
			}
		});
		const t = setInterval(() => (now = Date.now()), 5000);
		return () => {
			clearInterval(t);
			live.stop();
		};
	});

	const tabs = [
		{ href: '#/', match: (p: string) => p === '/' || p.startsWith('/express'), label: 'Office' },
		{ href: '#/board', match: (p: string) => p.startsWith('/board') || p.startsWith('/line') || p.startsWith('/train'), label: 'Board' },
		{ href: '#/passport', match: (p: string) => p.startsWith('/passport'), label: 'Passport' },
		{ href: '#/almanac', match: (p: string) => p.startsWith('/almanac'), label: 'Almanac' },
		{ href: '#/timetable', match: (p: string) => p.startsWith('/timetable') || p.startsWith('/station'), label: 'Timetable' }
	];
	const path = $derived(page.url.hash.replace(/^#/, '') || '/');
	const age = $derived(live.updatedAt ? Math.round((now - live.updatedAt) / 1000) : null);
	const latest = $derived(game.state?.log[0]);
</script>

<header class="mast">
	<a class="brand" href="#/">
		<Logo size={40} />
		<span class="name">Boston Express Co.</span>
	</a>
	<span class="status" class:stale={age !== null && age > 60} title={age !== null && age > 120 && isNight(Date.now()) ? 'The trains have stopped for the night' : 'Time since the last live update'}>
		<span class="dot" class:on={age !== null && age < 60}></span>
		{#if network.error}Offline{:else if age === null}Connecting{:else if age < 15}Live{:else if age > 120 && isNight(Date.now())}Night{:else if age < 60}{age}s ago{:else if age < 3600}{Math.round(age / 60)} min ago{:else}{Math.round(age / 3600)} h ago{/if}
	</span>
	<a class="cog" href="#/settings" aria-label="Settings">
		<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
			<g fill="currentColor">
				{#each [0, 45, 90, 135, 180, 225, 270, 315] as a (a)}<rect x="10.4" y="1.6" width="3.2" height="4.6" rx="0.8" transform="rotate({a} 12 12)" />{/each}
			</g>
			<circle cx="12" cy="12" r="6.6" fill="none" stroke="currentColor" stroke-width="2.4" />
			<circle cx="12" cy="12" r="2.4" fill="currentColor" />
		</svg>
	</a>
</header>

{#if latest && Date.now() - latest.t < 10 * 60_000 && !path.startsWith('/express')}
	<a class="telegraph" href="#/" class:bad={latest.kind === 'bad'}>{latest.text}</a>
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
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		margin-right: -10px;
		color: var(--lamp);
	}
	.telegraph {
		display: block;
		font-style: italic;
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
