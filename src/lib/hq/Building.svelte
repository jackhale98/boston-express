<script lang="ts">
	// The company's building, in grey boxes: the Office's home screen and its menu. Each room is a button with its
	// live state on its face (a finished room) or bare boards and a ladder (an unfinished one, no words on it).
	// The front counter and the loading dock open their own screens; the rest open as sheets. Arrow keys move
	// between rooms, Enter opens one.
	import { goto } from '$app/navigation';
	import { frameFor, roomsOf, step } from '#lib/game/hq/frames.ts';
	import { ROOM, roomView, type RoomId, type RoomLive } from '#lib/game/hq/rooms.ts';
	import { clockWords } from '#lib/game/engine/clock.ts';
	import { desk } from './desk.svelte.ts';

	let { live, current, onopen }: { live: RoomLive; current: RoomId | null; onopen: (id: RoomId) => void } = $props();

	const s = $derived(desk.s!);
	const city = $derived(desk.city);
	const frame = $derived(frameFor(city));
	const views = $derived(Object.fromEntries(roomsOf(frame).map((id) => [id, roomView(ROOM[id], s, city, live)])) as Record<RoomId, ReturnType<typeof roomView>>);
	// One room is in the tab order at a time; the arrows move between them.
	let focusId = $state<RoomId>('counter');
	let el = $state<HTMLElement>();
	function keys(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
		const from = (e.target as HTMLElement).closest<HTMLElement>('[data-room]')?.dataset.room as RoomId | undefined;
		if (!from) return;
		e.preventDefault();
		focusId = step(frame, from, e.key);
		el?.querySelector<HTMLElement>(`[data-room="${focusId}"]`)?.focus();
	}
	function open(id: RoomId) {
		focusId = id;
		const r = ROOM[id];
		if (r.screen) goto(r.screen);
		else onopen(id);
	}
	const clock = $derived(clockWords(live.now, city.timezone));
	// The dock's crates: one square per shipment under way, red where it is held.
	const crates = $derived(live.active.slice(0, 8).map((sh) => !!sh.stranded));
</script>

<div class="building">
	<div class="roof" aria-hidden="true">
		<span class="pole"><span class="flag"></span></span>
		<span class="clock num">{clock}</span>
		<span class="pole"></span>
	</div>
	<h1 class="sign">The Express Office<span class="sign-city">&nbsp;· {city.name}</span></h1>
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the rooms inside take the keys; this only moves between them) -->
	<div class="frame" role="group" aria-label="Rooms" bind:this={el} onkeydown={keys}>
		{#each frame.floors as f (f.id)}
			<div class="floor" class:street={f.street} class:below={f.below} style:--n={f.rooms.length}>
				{#each f.rooms as id (id)}
					{@const v = views[id]}
					{#if !v.finished}
						<button
							class="room unf"
							class:open={current === id}
							data-room={id}
							tabindex={focusId === id ? 0 : -1}
							aria-haspopup="dialog"
							onclick={() => open(id)}
							onfocus={() => (focusId = id)}
						>
							<span class="sr-only">{v.room.name}, unfinished</span>
							<span class="boards" aria-hidden="true"><span class="ladder"></span><span class="dust"></span></span>
						</button>
					{:else if v.room.screen}
						<a class="room screen" data-room={id} href={v.room.screen} tabindex={focusId === id ? 0 : -1} onfocus={() => (focusId = id)}>
							<span class="r-name">{v.room.short ?? v.room.name}</span>
							{#each v.lines as l, i (i)}<span class="r-line" class:lead={i === 0}>{l}</span>{/each}
							{#if id === 'dock' && crates.length}
								<span class="crates" aria-hidden="true">{#each crates as held, i (i)}<span class:held></span>{/each}</span>
							{/if}
							{#if v.flag}<span class="r-flag {v.flag.tone}">{v.flag.text}</span>{/if}
						</a>
					{:else}
						<button
							class="room"
							class:open={current === id}
							data-room={id}
							tabindex={focusId === id ? 0 : -1}
							aria-haspopup="dialog"
							onclick={() => open(id)}
							onfocus={() => (focusId = id)}
						>
							<span class="r-name">{v.room.short ?? v.room.name}</span>
							{#each v.lines as l, i (i)}<span class="r-line">{l}</span>{/each}
							{#if v.flag}<span class="r-flag {v.flag.tone}">{v.flag.text}</span>{/if}
						</button>
					{/if}
				{/each}
			</div>
		{/each}
	</div>
	<div class="ground" aria-hidden="true"></div>
</div>

<style>
	.building {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.roof {
		display: flex;
		justify-content: center;
		align-items: flex-end;
		gap: 40px;
		height: 30px;
	}
	.pole {
		position: relative;
		width: 3px;
		height: 30px;
	}
	.pole:first-child {
		background: var(--ink);
	}
	.flag {
		position: absolute;
		left: 3px;
		top: 0;
		width: 18px;
		height: 11px;
		background: var(--caution);
	}
	.clock {
		min-width: 70px;
		height: 18px;
		border: 2px solid var(--ink);
		border-bottom: 0;
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.75rem;
		line-height: 16px;
		text-align: center;
	}
	.sign {
		margin: 0;
		padding: 4px 8px;
		border: 3px solid var(--ink);
		background: var(--paper-2);
		font-size: 1.15rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sign-city {
		font-weight: 700;
	}
	.frame {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
		border-left: 3px solid var(--ink);
		border-right: 3px solid var(--ink);
	}
	.floor {
		display: grid;
		grid-template-columns: repeat(var(--n), minmax(0, 1fr));
		flex: 1 1 0;
		min-height: clamp(72px, 9.5vh, 140px);
		border-bottom: 2px solid var(--ink);
	}
	.floor.street {
		flex-grow: 1.5;
		min-height: clamp(104px, 14vh, 200px);
		border-bottom-width: 3px;
	}
	.room {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: flex-start;
		gap: 1px;
		min-width: 0;
		min-height: 44px;
		margin: 0;
		padding: 8px 10px;
		border: 0;
		border-radius: 0;
		background: var(--room);
		color: var(--ink);
		font: inherit;
		text-align: left;
		text-decoration: none;
		overflow: hidden;
		cursor: pointer;
	}
	.room + .room {
		border-left: 2px solid var(--ink);
	}
	.room:hover {
		background: var(--paper);
	}
	.room.open {
		box-shadow: inset 0 0 0 3px var(--brass);
	}
	.room:focus-visible {
		outline: 3px solid var(--brass);
		outline-offset: -5px;
		z-index: 1;
	}
	.below .room {
		background: var(--paper-2);
	}
	.street .room {
		background: var(--paper);
		padding: 10px 12px;
	}
	.r-name {
		flex-shrink: 0;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		line-height: 1.1;
		max-width: 100%;
	}
	.street .r-name {
		font-size: 1.35rem;
		font-weight: 800;
		margin-bottom: 2px;
	}
	/* One row each, ending in "…" when a narrow room can't hold it: a wrapped line would run under the next. */
	.r-line {
		flex-shrink: 0;
		font-size: 0.82rem;
		line-height: 1.25;
		color: var(--ink-2);
		max-width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.street .r-line {
		font-size: 0.9rem;
	}
	.r-line.lead {
		color: var(--ink);
		font-weight: 700;
	}
	.r-flag {
		position: absolute;
		top: 6px;
		right: 6px;
		padding: 1px 6px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.8rem;
		line-height: 1.3;
		color: var(--paper);
		background: var(--signal);
	}
	.r-flag.warn {
		background: var(--caution);
	}
	.r-flag.bad {
		background: var(--oxblood);
	}
	/* Narrow rooms: the flag sits under the words rather than over them. */
	.floor:not(.street) .r-flag {
		position: static;
		margin-top: auto;
		align-self: flex-start;
	}
	.crates {
		display: flex;
		gap: 4px;
		margin-top: 4px;
	}
	.crates span {
		width: 16px;
		height: 13px;
		border: 2px solid var(--ink);
		background: var(--paper-2);
	}
	.crates span.held {
		border-color: var(--oxblood);
		background: color-mix(in srgb, var(--oxblood) 30%, var(--paper));
	}
	/* An unfinished room: bare boards, a ladder and a dust sheet, no words. */
	.room.unf {
		padding: 0;
		background: var(--paper-2);
	}
	.boards {
		position: absolute;
		inset: 7px;
		border: 2px dashed var(--ink-2);
		background: repeating-linear-gradient(90deg, var(--paper-2) 0 14px, color-mix(in srgb, var(--rule) 70%, var(--paper-2)) 14px 16px);
		opacity: 0.85;
	}
	.ladder {
		position: absolute;
		left: 18%;
		bottom: 0;
		width: 14px;
		height: 78%;
		border-left: 3px solid var(--ink-2);
		border-right: 3px solid var(--ink-2);
		background: repeating-linear-gradient(0deg, transparent 0 8px, var(--ink-2) 8px 11px);
	}
	.dust {
		position: absolute;
		right: 10%;
		bottom: 0;
		width: 38%;
		height: 45%;
		background: var(--paper);
		border: 1px solid var(--ink-2);
		border-radius: 40% 40% 2px 2px;
	}
	.room.unf:hover .boards {
		opacity: 1;
	}
	/* A tablet in portrait: the same building, larger rooms. */
	@media (min-width: 700px) and (orientation: portrait) {
		.r-name {
			font-size: 1.3rem;
		}
		.r-line {
			font-size: 0.95rem;
		}
		.street .r-name {
			font-size: 1.7rem;
		}
		.street .r-line {
			font-size: 1.05rem;
		}
	}
	.ground {
		height: 8px;
		margin: 0 -6px;
		background: var(--ink);
	}
</style>
