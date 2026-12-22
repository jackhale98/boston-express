<script lang="ts">
	// A room opened over the building: its name and live state, its drawing and the panel it holds, or what it needs
	// while it is unfinished; or the next move, from the scaffold over the roof. On a wide screen it docks beside
	// the building.
	import Sheet from '#lib/game/ui/Sheet.svelte';
	import { isRoomId, ROOM, ROOMS, roomView, type RoomId, type RoomLive } from '#lib/game/hq/rooms.ts';
	import { pieceState, piecesIn } from '#lib/game/hq/showpieces.ts';
	import { desk } from './desk.svelte.ts';
	import { frameFor, finishOf } from '#lib/game/hq/frames.ts';
	import { stageIn } from '#lib/game/engine.ts';
	import { roomHref, type SheetId } from './nav.ts';
	import { nextMove } from './move.ts';
	import Inked from './art/Inked.svelte';
	import { alive } from './art/alive.ts';
	import Room from './art/Room.svelte';
	import { sceneOf, STAGED } from './art/scene.ts';
	import { isDusk } from './art/sun.ts';
	import MoveSheet from './rooms/MoveSheet.svelte';
	import CountingHouse from './rooms/CountingHouse.svelte';
	import UpgradeRoom from './rooms/UpgradeRoom.svelte';
	import TelegraphRoom from './rooms/TelegraphRoom.svelte';
	import LeasedLine from './rooms/LeasedLine.svelte';
	import MapRoom from './rooms/MapRoom.svelte';
	import TrophyCase from './rooms/TrophyCase.svelte';
	import DispatcherOffice from './rooms/DispatcherOffice.svelte';
	import MailRoom from './rooms/MailRoom.svelte';
	import Parlour from './rooms/Parlour.svelte';
	import ToLet from './rooms/ToLet.svelte';
	import PieceCard from './rooms/PieceCard.svelte';
	import Showpieces from './rooms/Showpieces.svelte';

	let { id, live, onclose, onroom }: { id: SheetId | null; live: RoomLive; onclose: () => void; onroom: (id: RoomId) => void } = $props();

	// The sheet keeps the last room while it closes.
	let last: SheetId | null = null;
	const shown = $derived.by(() => (id ? (last = id) : last));
	const v = $derived(isRoomId(shown) && desk.s ? roomView(ROOM[shown], desk.s, desk.city, live) : null);
	const piece = $derived(v && desk.s ? pieceState(desk.s, desk.city, v.room.id).is : 'none');
	const move = $derived(shown === 'move' && desk.s ? nextMove(desk.s, desk.city) : null);
	const label = $derived(v ? `${v.room.name}${v.finished ? '' : ', unfinished'}` : move ? move.name : shown === 'pieces' ? 'Showpieces' : 'Room');
	// The room's drawing, as it stands in the building (where the city has drawings).
	const frame = $derived(desk.s ? frameFor(desk.city, stageIn(desk.s, desk.city.id)) : null);
	const drawn = $derived.by(() => {
		if (!v || !frame?.art || !desk.s) return null;
		const f = frame.floors.find((x) => x.rooms.includes(v.room.id));
		return {
			id: v.room.id,
			span: v.finished && STAGED.includes(v.room.id) ? 4 : 2,
			finish: f ? finishOf(f, v.room.id) : frame.floors[0].finish,
			done: v.finished,
			sc: sceneOf(desk.s, desk.city, live, desk.tier, (r) => desk.net?.routes.find((x) => x.id === r)?.color ?? null),
			dusk: isDusk(live.now, desk.city.center),
			theme: frame.theme
		};
	});
	let body = $state<HTMLElement>();
	async function ladder() {
		onroom('counting');
		// Once the counting house is in, its ladder.
		requestAnimationFrame(() => document.getElementById('charters')?.scrollIntoView({ block: 'start' }));
	}
</script>

<Sheet open={!!id} {onclose} {label} href={shown ? roomHref(shown) : undefined}>
	{#snippet head()}
		{#if v}
			<div class="room-head">
				<b class="room-name">{v.room.name}</b>
				<span class="small muted">{[desk.city.name, ...(v.finished ? v.lines : ['unfinished'])].join(' · ')}</span>
			</div>
		{:else if move}
			<div class="room-head">
				<b class="room-name">{move.name}</b>
				<span class="small muted">{desk.city.name}{move.open ? ' · offered' : ''}</span>
			</div>
		{:else if shown === 'pieces' && desk.s}
			<div class="room-head">
				<b class="room-name">Showpieces</b>
				<span class="small muted">{desk.city.name} · {piecesIn(desk.s, desk.city.id).length} of {ROOMS.length} · ${desk.s.cash.toLocaleString('en-US')} cash</span>
			</div>
		{/if}
	{/snippet}
	{#if move}
		<div class="room-body"><MoveSheet {move} onladder={ladder} onmoved={onclose} /></div>
	{:else if shown === 'pieces' && desk.s}
		<div class="room-body"><Showpieces {live} /></div>
	{:else if v}
		{#key v.room.id}
			<div class="room-body" bind:this={body}>
				{#if drawn}
					<div class="drawn hqa" class:stage={drawn.span === 4} class:dusk={drawn.dusk} aria-hidden="true" {@attach (n) => alive(n)}>
						{#if drawn.span === 4}<Inked><Room {...drawn} /></Inked>{:else}<Room {...drawn} />{/if}
					</div>
				{:else if !v.finished}
					<div class="art unf" aria-hidden="true"><span class="ladder"></span><span class="dust"></span></div>
				{/if}
				{#if v.room.id === 'telegraph'}
					<!-- The wire is here from the first day; only the upgrade waits for its charter. -->
					<TelegraphRoom room={v.room} finished={v.finished} onladder={ladder} />
				{:else if !v.finished}
					<ToLet room={v.room} onladder={ladder} />
				{:else if v.room.id === 'counting'}
					<CountingHouse />
				{:else if v.room.id === 'line'}
					<LeasedLine />
				{:else if v.room.id === 'maproom'}
					<MapRoom />
				{:else if v.room.id === 'trophy'}
					<TrophyCase />
				{:else if v.room.id === 'dispatcher'}
					<DispatcherOffice />
				{:else if v.room.id === 'mail'}
					<MailRoom />
				{:else if v.room.id === 'parlour'}
					<Parlour />
				{:else if v.room.upgrade}
					<UpgradeRoom upgrade={v.room.upgrade} />
				{/if}
				{#if desk.s && v.finished && (piece === 'open' || piece === 'level')}
					<h2>Showpiece</h2>
					<div class="one"><PieceCard id={v.room.id} {live} named={false} /></div>
				{/if}
			</div>
		{/key}
	{/if}
</Sheet>

<style>
	.room-head {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.room-name {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.5rem;
		line-height: 1.1;
	}
	.one {
		max-width: 240px;
	}
	.room-body {
		padding-top: 12px;
	}
	.drawn {
		position: relative;
		height: clamp(110px, 18vh, 170px);
		margin-bottom: 8px;
		border: 2px solid #263238;
		overflow: hidden;
	}
	/* A stage: the whole of its 72 units on a phone, and room to look on a wide screen. */
	.drawn.stage {
		height: auto;
		aspect-ratio: 72 / 32;
		max-height: max(150px, 30vh);
		width: 100%;
	}
	/* An unfinished room's boarded-up wall, where the city has no drawings yet. */
	.art {
		position: relative;
		height: 72px;
		margin-bottom: 4px;
		border: 2px solid var(--ink);
		background: color-mix(in srgb, var(--paper-2) 70%, var(--paper));
	}
	.art.unf {
		background: repeating-linear-gradient(90deg, var(--paper-2) 0 14px, color-mix(in srgb, var(--rule) 60%, var(--paper-2)) 14px 16px);
		border-style: dashed;
		border-color: var(--ink-2);
	}
	.ladder {
		position: absolute;
		left: 18%;
		bottom: 0;
		width: 20px;
		height: 80%;
		border-left: 3px solid var(--ink-2);
		border-right: 3px solid var(--ink-2);
		background: repeating-linear-gradient(0deg, transparent 0 10px, var(--ink-2) 10px 13px);
	}
	.dust {
		position: absolute;
		right: 12%;
		bottom: 0;
		width: 34%;
		height: 48%;
		background: var(--paper);
		border: 1px solid var(--ink-2);
		border-radius: 40% 40% 2px 2px;
	}
</style>
