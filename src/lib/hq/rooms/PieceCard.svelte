<script lang="ts">
	// One room's showpiece: the room pictured with it in, its price, and the button that buys it. In the room's own
	// sheet, and among the others in the Showpieces sheet.
	import { game } from '#lib/game/store.svelte.ts';
	import { stageIn, UPGRADES } from '#lib/game/engine.ts';
	import { ROOM, type RoomId, type RoomLive } from '#lib/game/hq/rooms.ts';
	import { pieceState, SHOWPIECES } from '#lib/game/hq/showpieces.ts';
	import { finishOf, frameFor } from '#lib/game/hq/frames.ts';
	import Inked from '../art/Inked.svelte';
	import Room from '../art/Room.svelte';
	import { sceneOf, type Scene } from '../art/scene.ts';
	import { isDusk } from '../art/sun.ts';
	import { desk } from '../desk.svelte.ts';

	let { id, live, named = true }: { id: RoomId; live: RoomLive; named?: boolean } = $props();

	const s = $derived(desk.s!);
	const city = $derived(desk.city);
	const piece = $derived(SHOWPIECES[id]);
	const st = $derived(pieceState(s, city, id));
	const short = $derived(Math.max(0, piece.price - s.cash));
	const frame = $derived(frameFor(city, stageIn(s, city.id)));
	const floor = $derived(frame.floors.find((f) => f.rooms.includes(id)));
	// The room as it will be: its showpiece in, its improvement at the top level the showpiece comes after.
	const sc = $derived.by((): Scene => {
		const now = sceneOf(s, city, live, desk.tier, (r) => desk.net?.routes.find((x) => x.id === r)?.color ?? null);
		const up = ROOM[id].upgrade;
		return { ...now, levels: up ? { ...now.levels, [up]: UPGRADES[up].max } : now.levels, pieces: [id] };
	});
</script>

<div class="piece" class:bought={st.is === 'bought'} class:wait={st.is === 'level' || st.is === 'unfinished'}>
	{#if floor && frame.art}
		<div class="pic hqa" aria-hidden="true">
			<Inked><Room {id} span={2} finish={finishOf(floor, id)} done {sc} dusk={isDusk(live.now, city.center)} theme={frame.theme} /></Inked>
		</div>
	{/if}
	<div class="words">
		<b>{piece.name}</b>
		<span class="small muted">{named ? ROOM[id].name : 'For show only'}</span>
	</div>
	{#if st.is === 'bought'}
		<span class="state in">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5 10 18 20 6.5" /></svg>Installed
		</span>
	{:else if st.is === 'open'}
		<button class="btn small" disabled={short > 0} aria-label="{piece.name}, ${piece.price.toLocaleString('en-US')}" onclick={() => game.dispatch({ type: 'fit-out', room: id })}>
			${piece.price.toLocaleString('en-US')}
		</button>
	{:else}
		<span class="state small muted">
			<span class="num">${piece.price.toLocaleString('en-US')}</span>
			{st.is === 'level' ? `after level ${st.level}` : 'room unfinished'}
		</span>
	{/if}
</div>

<style>
	.piece {
		display: flex;
		flex-direction: column;
		min-width: 0;
		border: 2px solid var(--ink);
		background: var(--paper);
	}
	.piece.bought {
		border-color: var(--brass);
	}
	.pic {
		position: relative;
		aspect-ratio: 36 / 32;
		overflow: hidden;
		border-bottom: 2px solid var(--ink);
	}
	.bought .pic {
		border-color: var(--brass);
	}
	.wait .pic {
		opacity: 0.45;
	}
	.words {
		display: flex;
		flex-direction: column;
		flex: 1;
		padding: 8px 10px 6px;
	}
	.words b {
		font-family: var(--display);
		font-size: 1.1rem;
		line-height: 1.15;
	}
	.btn {
		justify-content: center;
		min-height: 44px;
		margin: 0 10px 10px;
	}
	.state {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 6px;
		min-height: 44px;
		margin: 0 10px 10px;
	}
	.in {
		font-weight: 600;
	}
	.in svg {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: var(--signal);
		stroke-width: 3;
	}
</style>
