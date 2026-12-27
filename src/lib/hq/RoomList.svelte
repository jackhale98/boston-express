<script lang="ts">
	// The building as a plain list, floor by floor, made from the same registry: for screen readers and for
	// large text, where the drawing's rooms get too small to read. Every room is listed, whatever the stage: those
	// the building of this stage has no place for yet come last, and the next move after them.
	import { frameFor, roomsOf } from '#lib/game/hq/frames.ts';
	import { ROOM, ROOMS, roomView, type RoomLive } from '#lib/game/hq/rooms.ts';
	import { piecesIn } from '#lib/game/hq/showpieces.ts';
	import { stageIn } from '#lib/game/engine.ts';
	import { desk } from './desk.svelte.ts';
	import { guide } from '#lib/guide.svelte.ts';
	import { nextMove } from './move.ts';
	import type { SheetId } from './nav.ts';

	let { live, onopen }: { live: RoomLive; onopen: (id: SheetId) => void } = $props();
	const frame = $derived(frameFor(desk.city, stageIn(desk.s!, desk.city.id)));
	const floors = $derived.by(() => {
		const placed = new Set(roomsOf(frame));
		const rest = ROOMS.map((r) => r.id).filter((id) => !placed.has(id));
		return rest.length ? [...frame.floors, { id: 'later', name: 'In a bigger building', rooms: rest }] : frame.floors;
	});
	const move = $derived(nextMove(desk.s!, desk.city));
</script>

<div class="room-list">
	{#each floors as f (f.id)}
		<h2 class="floor-name small">{f.name}</h2>
		<ul>
			{#each f.rooms as id (id)}
				{@const v = roomView(ROOM[id], desk.s!, desk.city, live)}
				<li>
					{#if v.finished && v.room.screen}
						<a class="item" data-point={guide.at(id)} href={v.room.screen}>
							<b>{v.room.name}</b>
							<span class="small">{v.lines.join(' · ')}</span>
							{#if v.flag}<span class="flag {v.flag.tone}">{v.flag.text}</span>{/if}
						</a>
					{:else}
						<button class="item" class:unf={!v.finished} data-point={guide.at(id)} aria-haspopup="dialog" onclick={() => onopen(id)}>
							<b>{v.room.name}</b>
							<span class="small">{v.finished ? v.lines.join(' · ') : 'Unfinished'}</span>
							{#if v.flag}<span class="flag {v.flag.tone}">{v.flag.text}</span>{/if}
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{/each}
	{#if move}
		<h2 class="floor-name small">Moving</h2>
		<ul>
			<li>
				<button class="item" aria-haspopup="dialog" onclick={() => onopen('move')}>
					<b>{move.name}</b>
					<span class="small">{move.price ? '$' + move.price.toLocaleString('en-US') : 'Free'} · {move.charter} charter</span>
					{#if move.open}<span class="flag">Offered</span>{/if}
				</button>
			</li>
		</ul>
	{:else if frame.stage === 3}
		<h2 class="floor-name small">Fitting out</h2>
		<ul>
			<li>
				<button class="item" aria-haspopup="dialog" onclick={() => onopen('pieces')}>
					<b>Showpieces</b>
					<span class="small">{piecesIn(desk.s!, desk.city.id).length} of {ROOMS.length}</span>
				</button>
			</li>
		</ul>
	{/if}
</div>

<style>
	.floor-name {
		margin: 14px 0 4px;
		font-size: 0.95rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-2);
	}
	.floor-name:first-child {
		margin-top: 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--rule);
	}
	li {
		border-bottom: 1px solid var(--rule);
	}
	.item {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 10px;
		width: 100%;
		min-height: 48px;
		padding: 10px 4px;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	.item b {
		font-family: var(--display);
		font-size: 1.15rem;
	}
	.item.unf {
		color: var(--ink-2);
	}
	.flag {
		margin-left: auto;
		padding: 0 6px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.85rem;
		color: var(--paper);
		background: var(--signal);
	}
	.flag.warn {
		background: var(--caution);
	}
	.flag.bad {
		background: var(--oxblood);
	}
</style>
