<script lang="ts">
	// A new company's first steps, one at a time, on a slip over the tabs: the messenger, three stamps (a job taken,
	// a train ridden, porters hired) and the next thing to tap, which is ringed on the screen. While the first cargo
	// rides, the slip counts it in. It shows inside an open sheet too, which would otherwise cover it.
	import { onMount } from 'svelte';
	import { guide } from '#lib/guide.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { live } from '#lib/live.svelte.ts';
	import { enablePush, refreshPushState, server } from '#lib/dispatcher.svelte.ts';
	import { sync } from '#lib/sync.svelte.ts';
	import { desk } from '#lib/hq/desk.svelte.ts';
	import { JOBS } from '#lib/hq/nav.ts';
	import { toGo } from '#lib/hq/togo.ts';
	import Folk from '#lib/hq/art/Folk.svelte';
	import Inked from '#lib/hq/art/Inked.svelte';

	let { inSheet = false }: { inSheet?: boolean } = $props();

	const step = $derived(guide.step);
	let now = $state(Date.now());
	$effect(() => {
		if (!step?.wait) return;
		const t = setInterval(() => (now = Date.now()), 10_000);
		return () => clearInterval(t);
	});
	/** How long the cargo waited for still has to go. */
	const wait = $derived.by(() => {
		void now;
		void live.updatedAt;
		return step?.wait && guide.riding ? toGo(game.projection(guide.riding)) || 'On its way' : '';
	});

	// The porters are hired: all three stamps, for a moment, and the slip is gone for good.
	let done = $state(false);
	let was = 0;
	$effect(() => {
		if (step) was = step.stage;
		else if (was && guide.improved) {
			was = 0;
			done = true;
		}
	});
	$effect(() => {
		if (!done) return;
		const t = setTimeout(() => (done = false), 5000);
		return () => clearTimeout(t);
	});

	// Word when it is in, offered while there is something to wait for, where this browser can.
	let mayAsk = $state(false);
	let busy = $state(false);
	onMount(() => {
		if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) return;
		mayAsk = Notification.permission === 'default';
		if (mayAsk) void refreshPushState();
	});
	async function notify() {
		busy = true;
		await enablePush().catch(() => {});
		mayAsk = Notification.permission === 'default';
		busy = false;
	}
	const room = $derived(desk.boardJobs < desk.depotCap);

	// The page above makes room for the slip: whatever stands clear of the tabs stands clear of it too (--nav-h).
	let height = $state(0);
	$effect(() => {
		if (inSheet) return;
		document.documentElement.style.setProperty('--guide-h', `${step || done ? height : 0}px`);
		return () => document.documentElement.style.removeProperty('--guide-h');
	});
	const stage = $derived(done ? 4 : (step?.stage ?? 0));
	const STAGES = ['Take a job', 'See it ride', 'Hire porters'];
</script>

{#if step || done}
	<aside class="guide" class:in-sheet={inSheet} aria-label="First steps" bind:offsetHeight={height}>
		<div class="who" aria-hidden="true">
			<Inked grain={false}><svg viewBox="0 0 13 13.5"><Folk who="boy" x={5} foot={20.6} pose="reach" bust /></svg></Inked>
		</div>
		<div class="what">
			<ol class="stamps">
				{#each STAGES as name, i (i)}
					<li class:done={i + 1 < stage} aria-current={i + 1 === stage ? 'step' : undefined}><span class="sr-only">{name}{i + 1 < stage ? ', done' : ''}</span></li>
				{/each}
			</ol>
			{#if done}
				<b class="say" role="status">Open for business</b>
			{:else if step?.wait}
				<b class="say num">{step.say ? `${step.say} · ${wait}` : wait}</b>
			{:else if step && (step.spot || step.home)}
				<button class="say" type="button" onclick={() => guide.go()}>
					<span aria-live="polite">{step.say}</span>
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d={step.spot === 'take' ? 'M4 9l8 8 8-8' : 'M9 4l8 8-8 8'} fill="none" stroke="currentColor" stroke-width="3" /></svg>
				</button>
			{:else if step}
				<b class="say" role="status">{step.say}</b>
			{/if}
		</div>
		{#if step?.wait}
			{#if mayAsk && sync.on && !server.pushOn}<button class="btn small" disabled={busy} onclick={notify}>Notify me</button>
			{:else if room && !inSheet}<a class="btn small" href={JOBS}>Next job</a>{/if}
		{/if}
		{#if !done}
			<button class="x" type="button" aria-label="Close the first steps" onclick={() => guide.close()}>
				<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2.6" /></svg>
			</button>
		{/if}
	</aside>
{/if}

<style>
	.guide {
		flex: none;
		position: relative;
		z-index: 20;
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 60px;
		padding: 0 2px 0 10px;
		background: var(--room);
		color: var(--ink);
		border-top: 3px solid var(--brass);
	}
	/* On a wide screen the tabs are at the top, so it stands on the screen's edge itself: clear of the home bar. */
	@media (min-width: 1000px) and (orientation: landscape) {
		.guide:not(.in-sheet) {
			padding-bottom: env(safe-area-inset-bottom);
		}
	}
	/* In a sheet it stays at the foot of what's in view, across the sheet's side padding. */
	.guide.in-sheet {
		position: sticky;
		bottom: calc(-24px - env(safe-area-inset-bottom));
		z-index: 11;
		margin: 16px -16px calc(-24px - env(safe-area-inset-bottom));
		padding-bottom: env(safe-area-inset-bottom);
	}
	.who {
		flex: none;
		position: relative;
		align-self: flex-end;
		width: 50px;
		height: 52px;
	}
	.who :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.stamps {
		display: flex;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.stamps li {
		width: 22px;
		height: 7px;
		border: 1.5px solid var(--brass);
	}
	.stamps li.done {
		background: var(--brass);
	}
	.stamps li[aria-current] {
		background: linear-gradient(90deg, var(--brass) 50%, transparent 50%);
	}
	.say {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.25rem;
		line-height: 1.1;
		text-align: left;
	}
	button.say {
		width: 100%;
		cursor: pointer;
	}
	.say svg {
		flex: none;
		color: var(--brass);
	}
	.btn {
		flex: none;
	}
	.x {
		flex: none;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border: 0;
		background: none;
		color: var(--ink-2);
		cursor: pointer;
	}
</style>
