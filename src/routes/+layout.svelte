<script lang="ts">
	import FoundCompany from '#lib/components/FoundCompany.svelte';
	import Refusal from '#lib/game/ui/Refusal.svelte';
	import Fanfare from '#lib/components/Fanfare.svelte';
	import Guide from '#lib/components/Guide.svelte';
	import InHand from '#lib/hq/InHand.svelte';
	import { guide } from '#lib/guide.svelte.ts';
	import '../app.css';
	import { onMount } from 'svelte';
	import { afterNavigate, beforeNavigate, onNavigate } from '$app/navigation';
	import { scrollPageTo } from '#lib/scroller.ts';
	import { music, versionFor } from '#lib/music.svelte.ts';
	import { page, updated } from '$app/state';
	import { live } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { isNight } from '#lib/game/engine.ts';
	import { usage } from '#lib/api.svelte.ts';
	import Logo from '#lib/components/Logo.svelte';
	import { startSync } from '#lib/sync.svelte.ts';
	import { city } from '#lib/city.svelte.ts';
	import { goToCity } from '#lib/goto.ts';
	import { CITIES, cityPack } from '#lib/game/meta.ts';
	import { backTo, fullWidth, isDetail, lastNetworkView, pathOf, samePage, tabOf, TELEGRAPH, type Tab } from '#lib/hq/nav.ts';
	import { back } from '#lib/back.svelte.ts';
	import { MediaQuery } from 'svelte/reactivity';
	import { WIDE } from '#lib/wide.ts';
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
		music.init();
		document.getElementById('splash')?.remove();
		return () => {
			clearInterval(t);
			live.stop();
		};
	});
	// Moving between pages: the old page fades into the new one, already at its top, while the masthead and
	// the tabs stay put. Without view transitions (or with reduced motion) the new page just starts at the top.
	const toTop = () => scrollPageTo(0);
	// An installed app can stay open for days on the same code. When a newer release is out, the next
	// page change loads it fresh (the game itself lives on the server and in storage, so nothing is lost);
	// coming back to the app checks straight away.
	beforeNavigate((nav) => {
		if (!updated.current || !nav.to || nav.willUnload || nav.shallow) return;
		nav.cancel();
		location.replace(nav.to.url.href);
		location.reload();
	});
	onMount(() => {
		const back = () => {
			if (document.visibilityState === 'visible') updated.check().catch(() => {});
		};
		document.addEventListener('visibilitychange', back);
		return () => document.removeEventListener('visibilitychange', back);
	});
	let fading = false;
	onNavigate((nav) => {
		const vt = (document as Document & { startViewTransition?: (cb: () => Promise<void>) => unknown }).startViewTransition;
		// The same screen with a room or an anchor opened over it doesn't fade.
		if (!vt || nav.from?.url.href === nav.to?.url.href || (nav.from && nav.to && samePage(nav.from.url.hash, nav.to.url.hash))) return;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		fading = true;
		return new Promise<void>((resolve) => {
			vt.call(document, async () => {
				resolve();
				await nav.complete;
				if (nav.type !== 'popstate') toTop();
				fading = false;
			});
		});
	});
	afterNavigate((nav) => {
		// A station, train or line opened from the Office keeps the way back there (nav.ts, backTo).
		const to = nav.to?.url.hash ?? '';
		back.to = backTo(nav.from?.url.hash, to, back.to, back.via);
		if (isDetail(to) || pathOf(back.via ?? '') !== pathOf(to)) back.via = null;
		// A sheet opening over the page (shallow) stays where the page is.
		if (nav.type === 'popstate' || nav.shallow || fading) return;
		if (nav.from && nav.to && samePage(nav.from.url.hash, nav.to.url.hash)) return;
		toTop();
	});

	// Office (the building, Jobs, On the way), Network (Board, Timetable, Almanac) and Passport; Settings is the gear.
	const path = $derived(pathOf(page.url.hash));
	const tab = $derived(tabOf(path));
	const tabs = $derived<{ id: Tab; href: string; label: string }[]>([
		{ id: 'office', href: '#/', label: 'Office' },
		// Back to the view last looked at (read again on each page change).
		{ id: 'network', href: (void path, `#/${lastNetworkView()}`), label: 'Network' },
		{ id: 'passport', href: '#/passport', label: 'Passport' }
	]);
	/** On a wide screen the tabs sit in the masthead; elsewhere they are the bar along the bottom. */
	const wide = new MediaQuery(WIDE, false);
	// The masthead's height, for a sheet docked under it on a wide screen.
	let mastH = $state(60);
	// Each screen has its version of the tune (music.svelte.ts).
	$effect(() => music.show(versionFor(page.route.id)));
	// Measured on the server's clock (the snapshot's own), so a phone set a few minutes out doesn't read as stale.
	const age = $derived(live.updatedAt ? Math.max(0, Math.round((live.clock - live.updatedAt) / 1000)) : null);
	const offline = $derived(!!(network.error || live.error));
	const latest = $derived(game.state?.log[0]);
	// A new message from the office shows across the top for a few seconds, then goes: the office keeps the full log.
	const SHOW_FOR = 6000;
	let shownId = $state<number | null>(null);
	let seenId: number | null = null;
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const entry = latest;
		if (!entry || entry.id === seenId) return;
		// The first entry seen on opening is old news; and nothing from more than a minute ago.
		const first = seenId === null;
		seenId = entry.id;
		if (first || Date.now() - entry.t > 60_000) return;
		shownId = entry.id;
		clearTimeout(hideTimer);
		hideTimer = setTimeout(() => (shownId = null), SHOW_FOR);
	});
	$effect(() => () => clearTimeout(hideTimer));
	// Every city, the company's home first, then its offices, then the rest: anyone can look around.
	const cities = $derived.by(() => {
		const mine = game.state ? [game.state.city, ...Object.keys(game.state.offices)] : [];
		return [...mine, ...Object.keys(CITIES).filter((id) => !mine.includes(id))];
	});
	const night = $derived(isNight(now, city.pack));
</script>

<div class="shell" style:--mast-h="{mastH}px">
<header class="mast" bind:offsetHeight={mastH}>
	<a class="brand" class:with-city={cities.length > 1} href="#/" aria-label="Stand Clear, the express office">
		<Logo size={40} />
		<span class="name">Stand Clear</span>
	</a>
	{#if wide.current}{@render main_tabs()}{/if}
	{#if cities.length > 1}
		<label class="city">
			<span class="sr">City</span>
			<select value={city.id} onchange={(e) => goToCity(e.currentTarget.value)}>
				{#each cities as id (id)}<option value={id}>{cityPack(id).name}</option>{/each}
			</select>
		</label>
	{/if}
	<span class="status" class:stale={offline || (age !== null && age > 60)} title={offline ? 'No connection: nothing on screen is live' : age !== null && age > 120 && night ? 'The trains have stopped for the night' : 'Time since the last live update'}>
		<!-- Lit only while live data is coming in: never offline, never on old data. -->
		<span class="dot" class:on={!offline && age !== null && age < 60}></span>
		<span class="said">{#if offline}Offline{:else if age === null}Connecting{:else if age < 15}Live{:else if age > 120 && night}Night{:else if age < 60}{age}s ago{:else if age < 3600}{Math.round(age / 60)} min ago{:else}{Math.round(age / 3600)} h ago{/if}</span>
	</span>
	<!-- Music is off until chosen; the note says it's there, and a tap turns it on or off (music.svelte.ts). -->
	<button class="tune" type="button" aria-pressed={music.on} aria-label="Music" title={music.on ? 'Music on: tap to turn it off' : 'Music off: tap to play it'} onclick={() => music.set(!music.on)}>
		<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
			<path d="M9 17.5V5.2l10-2.2v12.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
			<ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.3" fill="currentColor" />
			<ellipse cx="16.6" cy="15.4" rx="2.9" ry="2.3" fill="currentColor" />
			{#if !music.on}<path d="M3.5 3.5l17 17" stroke="var(--slate)" stroke-width="4.4" stroke-linecap="round" /><path d="M3.5 3.5l17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round" />{/if}
		</svg>
	</button>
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

<!-- Not over the office's screens, which carry the telegraph themselves: showing it would push the page down under the player's finger. -->
{#if latest && latest.id === shownId && tab !== 'office'}
	<aside aria-label="Latest from the office"><a class="telegraph" href={TELEGRAPH} class:bad={latest.kind === 'bad'}>{latest.text}</a></aside>
{/if}

<div class="scroll">
<main class:full={fullWidth(path)}>
	{#if network.error && !network.net}
		<section class="pad">
			<h1>The wire is down</h1>
			<p>Couldn’t fetch {city.pack.name}’s timetable: {network.error}. Check your connection, then try again.</p>
			<button class="btn" onclick={() => network.load(true)}>Try again</button>
		</section>
	{:else if !network.net}
		<section class="pad"><p class="muted">Fetching {city.pack.name}’s timetable…</p></section>
	{:else if game.founding && !path.startsWith('/settings') && path !== '/privacy'}
		<FoundCompany />
	{:else}
		{@render children()}
	{/if}
	{#if usage.limited}
		<p class="pad small muted">The MBTA is rate-limiting this app, so updates are slower for a minute.</p>
	{/if}
</main>
</div>

{#if game.state && !game.founding}<InHand /><Guide />{/if}
{#if !wide.current}{@render main_tabs()}{/if}
</div>

{#snippet main_tabs()}
	<nav class="tabs" aria-label="Main">
		{#each tabs as t (t.id)}
			<a href={t.href} aria-current={tab === t.id ? 'page' : undefined} data-point={guide.at(t.id)}>{t.label}</a>
		{/each}
	</nav>
{/snippet}

{#if game.state && !game.founding}<Fanfare />{/if}
<Refusal />

<style>
	/* The whole screen: masthead, the page in its own scrolling frame, the tabs. Nothing floats. */
	/* Pinned to the screen's edges rather than sized by 100dvh: an installed iPhone app with a see-through
	   status bar reports a viewport height short by the status bar, which left a blank strip under the tabs. */
	.shell {
		position: fixed;
		inset: 0;
		/* Set only in an installed iPhone app (app.html); elsewhere the edges decide. */
		height: var(--app-h, auto);
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}
	.scroll {
		flex: 1;
		min-height: 0;
		background: var(--paper);
		overflow-y: auto;
		overscroll-behavior: contain;
		-webkit-overflow-scrolling: touch;
	}
	.mast {
		view-transition-name: mast;
		flex: none;
		position: relative;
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
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}
	/* On a phone the city switcher takes the name's place; the logo still leads home. */
	@media (max-width: 560px) {
		.with-city .name {
			display: none;
		}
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
	.city select {
		appearance: none;
		font: inherit;
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.95rem;
		color: var(--lamp);
		background: var(--slate-2);
		border: 1px solid color-mix(in srgb, var(--lamp) 40%, transparent);
		border-radius: 4px;
		padding: 6px 26px 6px 10px;
		background-image: linear-gradient(45deg, transparent 50%, var(--lamp) 50%), linear-gradient(135deg, var(--lamp) 50%, transparent 50%);
		background-position: right 12px center, right 7px center;
		background-size: 5px 5px;
		background-repeat: no-repeat;
	}
	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
	}
	.tune {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 44px;
		margin: 0 -8px 0 -4px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--lamp);
		opacity: 0.75;
		cursor: pointer;
	}
	.tune[aria-pressed='true'] {
		opacity: 1;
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
		flex: none;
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
		padding-bottom: 16px;
		max-width: 900px;
		margin: 0 auto;
	}
	/* The Office's screens lay themselves out across the whole width on a tablet or a desktop. */
	main.full {
		max-width: none;
	}
	.pad {
		padding: 16px;
	}
	.tabs {
		view-transition-name: tabs;
		flex: none;
		position: relative;
		z-index: 20;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		height: calc(var(--tabs-h) + env(safe-area-inset-bottom));
		padding-bottom: env(safe-area-inset-bottom);
		background: var(--slate);
	}
	.tabs a {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 0;
		padding: 0 2px;
		font-family: var(--display);
		font-weight: 700;
		font-size: clamp(0.95rem, 4.2vw, 1.15rem);
		letter-spacing: 0.03em;
		color: color-mix(in srgb, var(--lamp) 70%, transparent);
		text-decoration: none;
		border-top: 4px solid transparent;
	}
	.tabs a + a {
		border-left: 1px solid color-mix(in srgb, var(--lamp) 12%, transparent);
	}
	.tabs a[aria-current='page'] {
		color: var(--lamp);
		border-top-color: var(--brass);
		background: var(--slate-2);
	}
	/* Wide screens (src/lib/wide.ts): the tabs in the masthead, the page down to the foot of the window. */
	@media (min-width: 1000px) and (orientation: landscape) {
		.brand {
			flex: none;
		}
		.mast .tabs {
			flex: 1;
			align-self: stretch;
			display: flex;
			height: auto;
			margin: -8px 0 -8px 20px;
			padding: 0;
			background: none;
		}
		.mast .tabs a {
			padding: 0 22px;
			font-size: 1.15rem;
			border-top: 0;
			border-bottom: 4px solid transparent;
			/* The label stays centred over the line. */
			padding-top: 4px;
		}
		.mast .tabs a + a {
			border-left: 0;
		}
		.mast .tabs a:hover {
			color: var(--lamp);
		}
		.mast .tabs a[aria-current='page'] {
			border-bottom-color: var(--brass);
		}
		main {
			padding-bottom: calc(16px + env(safe-area-inset-bottom));
		}
	}
	/* Zoomed in (or a very narrow screen): the top bar makes room. */
	@media (max-width: 340px) {
		/* The top bar keeps the city, the dot, the music and the cog; the dot's words are still read out. */
		.mast {
			gap: 8px;
		}
		.said {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip: rect(0 0 0 0);
		}
	}
</style>
