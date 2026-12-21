<script lang="ts">
	// The Office's home screen: the company's building, which is also its menu. The front counter opens Jobs and the
	// loading dock On the way; every other room opens as a sheet over the building (docked beside it on a wide
	// screen), with its own address (#/?room=porters). A plain list of the rooms stands in for the drawing.
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { MediaQuery } from 'svelte/reactivity';
	import { game } from '#lib/game/store.svelte.ts';
	import { progressOf } from '#lib/game/engine.ts';
	import { clockWords } from '#lib/game/engine/clock.ts';
	import type { RoomId } from '#lib/game/hq/rooms.ts';
	import PasskeyNudge from '#lib/components/PasskeyNudge.svelte';
	import { city as view } from '#lib/city.svelte.ts';
	import { jump } from '#lib/jump.svelte.ts';
	import { WIDE } from '#lib/wide.ts';
	import { desk } from '#lib/hq/desk.svelte.ts';
	import { ON_THE_WAY, roomOf } from '#lib/hq/nav.ts';
	import Building from '#lib/hq/Building.svelte';
	import RoomList from '#lib/hq/RoomList.svelte';
	import RoomSheet from '#lib/hq/RoomSheet.svelte';

	const s = $derived(desk.s);
	const wide = new MediaQuery(WIDE, false);
	// Very large text (or a very narrow window): the list reads better than the drawing, unless the player chose.
	const narrow = new MediaQuery('(max-width: 330px)', false);
	const LIST_KEY = 'bx.hqlist';
	let chosen = $state<boolean | null>(
		(() => {
			try {
				const v = localStorage.getItem(LIST_KEY);
				return v === null ? null : v === '1';
			} catch {
				return null;
			}
		})()
	);
	const asList = $derived(chosen ?? narrow.current);
	function toggleList() {
		chosen = !asList;
		try {
			localStorage.setItem(LIST_KEY, chosen ? '1' : '0');
		} catch {
			/* storage blocked */
		}
	}

	let now = $state(Date.now());
	$effect(() => {
		const t = setInterval(() => (now = Date.now()), 10_000);
		return () => clearInterval(t);
	});
	const live = $derived(desk.roomLive(now));

	let room = $state<RoomId | null>(null);
	// An address with a room in it (a link, a reload): the room opens over the building. The address goes back to
	// the building's own first, so the sheet's entry sits above it and Close or back leaves the building.
	function fromAddress() {
		const want = roomOf(location.hash);
		if (!want || page.state.sheet) return;
		goto('#/', { shallow: true, replace: true, state: {} }).then(() => (room = want));
	}
	onMount(() => {
		fromAddress();
		addEventListener('hashchange', fromAddress);
		return () => removeEventListener('hashchange', fromAddress);
	});
	// A station's page asked to open a branch there: the map room, with that station picked.
	$effect(() => {
		if (jump.branch && s) untrack(() => (room = 'maproom'));
	});
	const latest = $derived(s?.log[0]);
	const tier = $derived(desk.tier);
</script>

{#if !s}
	<section class="pad"><p class="muted">Opening the express office…</p></section>
{:else}
	<div class="office" class:wide={wide.current}>
		<div class="hq">
			<div class="ledger">
				<div><span class="big num">${s.cash.toLocaleString('en-US')}</span><span class="small muted">cash</span></div>
				<div><span class="big num">{desk.boardJobs}/{desk.depotCap}</span><span class="small muted">depot in use</span></div>
				<div>
					<span class="big name">{desk.office ? desk.city.ladder[tier].name : 'No office'}</span><span class="small muted"
						>{desk.others.length && view.id !== desk.home.id ? `in ${desk.city.name}` : 'charter'}</span
					>
				</div>
				<button class="as-list" aria-pressed={asList} onclick={toggleList}>List</button>
			</div>
			{#if asList}
				<RoomList {live} onopen={(id) => (room = id)} />
			{:else}
				<Building {live} current={room} onopen={(id) => (room = id)} />
			{/if}
			{#if latest}
				<a class="wire" class:bad={latest.kind === 'bad'} href={ON_THE_WAY}>
					<span class="t num">{clockWords(latest.t, desk.city.timezone)}</span>
					<span class="w-text">{latest.text}</span>
				</a>
			{/if}
			<PasskeyNudge deliveries={progressOf(s).deliveries} />
		</div>
		{#if wide.current}
			<!-- The street runs on past the neighbours' fronts (their drawing comes with the building's). -->
			<div class="street" aria-hidden="true">
				{#each [0.78, 0.62, 0.86] as h, i (i)}
					<div class="front" style:height="{h * 100}%"><span class="windows"></span></div>
				{/each}
			</div>
		{/if}
	</div>
	<RoomSheet id={room} {live} onclose={() => (room = null)} onroom={(id) => (room = id)} />
{/if}

<style>
	.office {
		padding: 10px 14px 0;
	}
	.hq {
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-width: 900px;
		margin: 0 auto;
	}
	/* Tablet landscape and desktop (src/lib/wide.ts): the building in the left third at full height, the street
	   beyond it; a room docks on the right. */
	.office.wide {
		display: grid;
		grid-template-columns: minmax(340px, 33.333%) 1fr;
		gap: 0;
		height: calc(100dvh - var(--mast-h, 60px) - var(--nav-h) - env(safe-area-inset-bottom) - 16px);
		padding: 10px 0 0 16px;
	}
	.office.wide .hq {
		min-height: 0;
		max-width: none;
		margin: 0;
		overflow-y: auto;
		padding-right: 6px;
	}
	.office.wide .hq > :global(.building) {
		flex: 1;
	}
	.ledger {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
		align-items: stretch;
		border-top: 2px solid var(--ink);
		border-bottom: 2px solid var(--ink);
	}
	.ledger > div {
		display: flex;
		flex-direction: column;
		justify-content: center;
		padding: 4px 8px;
		min-width: 0;
	}
	.ledger > div + div {
		border-left: 1px solid var(--rule);
	}
	.big {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.45rem;
		line-height: 1.1;
	}
	.big.name {
		font-size: 1.05rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.as-list {
		align-self: center;
		min-width: 52px;
		min-height: 44px;
		margin-left: 6px;
		padding: 0 10px;
		border: 2px solid var(--ink);
		border-radius: 3px;
		background: transparent;
		color: var(--ink);
		font-family: var(--display);
		font-weight: 700;
		cursor: pointer;
	}
	.as-list[aria-pressed='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	/* The telegraph strip under the building: the latest line, a tap to the log. */
	.wire {
		display: flex;
		align-items: baseline;
		gap: 10px;
		min-height: 44px;
		padding: 10px 12px;
		background: var(--slate);
		color: var(--lamp);
		text-decoration: none;
		font-size: 0.92rem;
		line-height: 1.3;
	}
	.wire.bad {
		border-left: 5px solid var(--oxblood);
	}
	.wire .t {
		flex: none;
		font-family: var(--display);
		font-weight: 700;
		/* Brass lifted toward the lamp: the day's brass alone is too dark on the slate. */
		color: color-mix(in srgb, var(--brass) 50%, var(--lamp));
	}
	.w-text {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.street {
		display: flex;
		align-items: flex-end;
		gap: 10px;
		padding: 40px 24px 0 28px;
		opacity: 0.45;
		border-bottom: 8px solid var(--ink);
		margin-bottom: 60px;
	}
	.front {
		flex: 1;
		max-width: 260px;
		border: 2px solid var(--ink-2);
		border-bottom: 0;
		background: var(--paper-2);
		position: relative;
	}
	.windows {
		position: absolute;
		inset: 18px 16px 30%;
		background:
			repeating-linear-gradient(90deg, transparent 0 22%, var(--paper-2) 22% 33.3%),
			repeating-linear-gradient(0deg, transparent 0 16%, var(--paper-2) 16% 25%),
			var(--rule);
	}
</style>
