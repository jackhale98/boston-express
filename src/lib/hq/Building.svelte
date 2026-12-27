<script lang="ts">
	// The company's building: the Office's home screen and its menu. Each room is a button showing what is in it
	// (a finished room, its name on the beam over it) or bare boards and a ladder (an unfinished one, no words on it). The
	// front counter and the loading dock open their own screens; the rest open as sheets. Arrow keys move between
	// rooms, Enter opens one. A city with drawings (Boston, New York) shows the building of its stage, by day or at
	// dusk by the city's clock, with scaffolding over the roof as the next move nears; any other keeps grey boxes.
	import { goto } from '$app/navigation';
	import { frameFor, roomsOf, spansOf, finishOf, step } from '#lib/game/hq/frames.ts';
	import { ROOM, ROOMS, roomView, type RoomId, type RoomLive } from '#lib/game/hq/rooms.ts';
	import { pieceState, piecesIn, SHOWPIECES } from '#lib/game/hq/showpieces.ts';
	import { buildingIn, stageIn } from '#lib/game/engine.ts';
	import { desk } from './desk.svelte.ts';
	import { guide } from '#lib/guide.svelte.ts';
	import { nextMove } from './move.ts';
	import type { SheetId } from './nav.ts';
	import Inked from './art/Inked.svelte';
	import Room from './art/Room.svelte';
	import Roof from './art/Roof.svelte';
	import Skyline from './art/Skyline.svelte';
	import { alive } from './art/alive.ts';
	import { sceneOf } from './art/scene.ts';
	import { isDusk } from './art/sun.ts';

	let { live, current, onopen }: { live: RoomLive; current: SheetId | null; onopen: (id: SheetId) => void } = $props();

	const s = $derived(desk.s!);
	const city = $derived(desk.city);
	// The sign names the station headquarters stands at, once it is downtown; before that, the city.
	const where = $derived.by(() => {
		const b = buildingIn(s, city.id);
		return b.stage === 3 && b.station ? desk.name(b.station) : city.name;
	});
	const stage = $derived(stageIn(s, city.id));
	const frame = $derived(frameFor(city, stage));
	const views = $derived(Object.fromEntries(roomsOf(frame).map((id) => [id, roomView(ROOM[id], s, city, live)])) as Record<RoomId, ReturnType<typeof roomView>>);
	const move = $derived(frame.art ? nextMove(s, city) : null);
	// At headquarters the roof opens the showpieces: how many are in, lit when one can be bought now.
	const pieces = $derived(stage === 3 ? piecesIn(s, city.id).length : 0);
	const canFit = $derived(stage === 3 && ROOMS.some((r) => s.cash >= SHOWPIECES[r.id].price && pieceState(s, city, r.id).is === 'open'));
	const dusk = $derived(isDusk(live.now, city.center));
	const sc = $derived(frame.art ? sceneOf(s, city, live, desk.tier, (id) => desk.net?.routes.find((r) => r.id === id)?.color ?? null) : null);
	// The floors above the pavement and below it.
	const upper = $derived(frame.floors.filter((f) => !f.below));
	const lower = $derived(frame.floors.filter((f) => f.below));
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
	// The room a sheet just closed on gets the focus back, but not its detail box over the drawing: that waits until
	// the focus moves on and comes back.
	let quiet = $state<SheetId | null>(null);
	let was: SheetId | null = null;
	$effect(() => {
		if (current === null && was) quiet = was;
		was = current;
	});
	function open(id: RoomId) {
		focusId = id;
		const r = ROOM[id];
		if (r.screen) goto(r.screen);
		else onopen(id);
	}
	// The dock's crates: one square per shipment under way, red where it is held.
	const crates = $derived(live.active.slice(0, 8).map((sh) => !!sh.stranded));
	const moveLabel = $derived(
		move ? `${move.name}, ${move.open ? `offered for $${move.price.toLocaleString('en-US')}` : move.held ? 'moving' : `with the ${move.charter} charter`}` : ''
	);
</script>

{#snippet plate(id: RoomId)}
	{@const v = views[id]}
	{#if v.finished}
		<!-- On the beam over the room, clear of the drawing: its name, and a tab where there's something to do. -->
		<span class="beam {v.flag?.tone ?? ''}">
			<span class="b-name">{v.room.short ?? v.room.name}</span>
			{#if v.flag}
				<span class="sr-only">{v.flag.text}</span><span class="tab {v.flag.tone}" aria-hidden="true">{v.flag.text.replace(' from regulars', ' jobs')}</span>
			{/if}
			{#if v.room.screen && v.lines[0]}<span class="b-lead" aria-hidden="true">{v.lines[0]}</span>{/if}
		</span>
		<span class="sr-only">{v.lines.join(', ')}</span>
		{#if v.lines.length}<span class="more" aria-hidden="true">{#each v.lines as l, i (i)}<span>{l}</span>{/each}</span>{/if}
	{:else}
		<span class="sr-only">{v.room.name}, unfinished</span>
	{/if}
{/snippet}

{#snippet floor(f: (typeof frame.floors)[number])}
	{@const spans = spansOf(frame, f)}
	<div class="a-floor" class:street={f.street} class:below={f.below} class:attic={f.attic} class:open={f.open} style:--bays={frame.bays}>
		{#each f.rooms as id, i (id)}
			{@const v = views[id]}
			{@const art = { id, span: spans[i], finish: finishOf(f, id), done: v.finished, sc: sc!, dusk, flip: i % 2 === 1, theme: frame.theme }}
			{#if v.finished && v.room.screen}
				<a class="a-room" data-room={id} data-point={guide.at(id)} href={v.room.screen} style:grid-column="span {spans[i]}" tabindex={focusId === id ? 0 : -1} onfocus={() => (focusId = id)}>
					<Inked><Room {...art} /></Inked>
					{@render plate(id)}
				</a>
			{:else}
				<button
					class="a-room"
					class:unf={!v.finished}
					class:open={current === id}
					class:quiet={quiet === id}
					data-room={id}
					data-point={guide.at(id)}
					style:grid-column="span {spans[i]}"
					tabindex={focusId === id ? 0 : -1}
					aria-haspopup="dialog"
					onclick={() => open(id)}
					onfocus={() => (focusId = id)}
					onblur={() => (quiet = null)}
				>
					<Inked><Room {...art} /></Inked>
					{@render plate(id)}
				</button>
			{/if}
		{/each}
		{#if f.attic}
			<!-- The mansard's slopes cut the attic's corners. -->
			<svg class="slopes" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true" focusable="false">
				<path d="M0 32 4 0H0ZM100 32 96 0H100Z" class="air" />
				<path d="M0 32 4 0H8.5L5 32ZM100 32 96 0H91.5L95 32Z" fill="#4A4F55" stroke="#263238" stroke-width=".4" vector-effect="non-scaling-stroke" />
			</svg>
		{/if}
	</div>
{/snippet}

{#if frame.art && sc}
	<div class="building hqa {frame.art} {frame.theme ?? ''}" class:dusk>
		<!-- The sky over a building smaller than the screen, the city in haze behind it. -->
		<div class="sky" aria-hidden="true">
			<div class="air"></div>
			<Skyline {dusk} city={frame.theme} />
		</div>
		<div class="top">
			{#if move}
				<button class="move" class:open={current === 'move'} aria-haspopup="dialog" onclick={() => onopen('move')}>
					<Inked flow grain={false}><Roof art={frame.art} near={move.near} /></Inked>
					<span class="sr-only">{moveLabel}</span>
					{#if move.open}<span class="a-flag" class:paper={s.cash < move.price}>{s.cash < move.price ? `Move for $${move.price.toLocaleString('en-US')}` : 'Move'}</span>{/if}
				</button>
			{:else if stage === 3}
				<button class="move" class:open={current === 'pieces'} aria-haspopup="dialog" onclick={() => onopen('pieces')}>
					<Inked flow grain={false}><Roof art={frame.art} near={0} /></Inked>
					<span class="a-flag" class:paper={!canFit}>Showpieces {pieces} of {ROOMS.length}</span>
				</button>
			{:else}
				<Inked flow grain={false}><Roof art={frame.art} near={0} /></Inked>
			{/if}
		</div>
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the rooms inside take the keys; this only moves between them) -->
		<div class="a-frame" role="group" aria-label="Rooms" bind:this={el} onkeydown={keys} {@attach (n) => alive(n, { running: () => current === null, few: 3 })}>
			<div class="upper">
				{#each upper as f (f.id)}
					{#if f.street}<h1 class="a-sign">The Express Office<span class="sign-city">&nbsp;· {where}</span></h1>{/if}
					{@render floor(f)}
					{#if f.attic}<div class="cornice" aria-hidden="true"></div>{/if}
				{/each}
			</div>
			<div class="walk" aria-hidden="true"></div>
			{#if lower.length}
				<div class="lower">
					{#each lower as f (f.id)}{@render floor(f)}{/each}
				</div>
			{/if}
			<div class="earth" aria-hidden="true"></div>
		</div>
	</div>
{:else}
<div class="building">
	<div class="roof" aria-hidden="true">
		<span class="pole"><span class="flag"></span></span>
		<span class="pole"></span>
	</div>
	<h1 class="sign">The Express Office<span class="sign-city">&nbsp;· {where}</span></h1>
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
							data-point={guide.at(id)}
							tabindex={focusId === id ? 0 : -1}
							aria-haspopup="dialog"
							onclick={() => open(id)}
							onfocus={() => (focusId = id)}
						>
							<span class="sr-only">{v.room.name}, unfinished</span>
							<span class="boards" aria-hidden="true"><span class="ladder"></span><span class="dust"></span></span>
						</button>
					{:else if v.room.screen}
						<a class="room screen" data-room={id} data-point={guide.at(id)} href={v.room.screen} tabindex={focusId === id ? 0 : -1} onfocus={() => (focusId = id)}>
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
							data-point={guide.at(id)}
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
{/if}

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
	/* A short desktop window: lower floors, so the whole building stays on the screen. */
	@media (min-width: 1000px) and (orientation: landscape) and (max-height: 760px) {
		.floor {
			min-height: 50px;
		}
		.floor.street {
			min-height: 76px;
		}
	}
	.ground {
		height: 8px;
		margin: 0 -6px;
		background: var(--ink);
	}
	/* The drawn building (src/lib/hq/art/): cut structure hatched, rooms as drawn bays. */
	.hqa {
		--stone: repeating-linear-gradient(135deg, #6b4a3b 0 2.2px, #46302a 2.2px 3px);
		--found: repeating-linear-gradient(135deg, #615747 0 2.2px, #3d372d 2.2px 3px);
		gap: 0;
	}
	.hqa.small {
		--stone: repeating-linear-gradient(135deg, #8e4a3a 0 2.2px, #5e2e24 2.2px 3px);
	}
	.hqa.rented {
		--stone: repeating-linear-gradient(135deg, #78533b 0 2.2px, #4f3424 2.2px 3px);
	}
	/* New York: a tenement's dark brick, the loft's red brick, iron painted to pass for stone; the cellars run out
	   under the sidewalk in vaults of the same brick. */
	.hqa.walkup {
		--stone: repeating-linear-gradient(135deg, #7d3a2d 0 2.2px, #4e2219 2.2px 3px);
	}
	.hqa.loft {
		--stone: repeating-linear-gradient(135deg, #9a4e36 0 2.2px, #62301f 2.2px 3px);
	}
	.hqa.castiron {
		--stone: repeating-linear-gradient(135deg, #a39b84 0 2.2px, #5f5a4c 2.2px 3px);
	}
	.hqa.nyc {
		--found: repeating-linear-gradient(135deg, #6a655b 0 2.2px, #403d36 2.2px 3px);
	}
	.hqa {
		container-type: inline-size;
	}
	.sky {
		position: relative;
		flex: 1 1 0;
		min-height: 0;
		overflow: hidden;
		container: sky / size;
	}
	/* One sky: it ends in the roof strip's own colour, so no line shows where they meet. */
	.air {
		position: absolute;
		inset: 0;
		background: linear-gradient(#d4e0e2, #eef0e6 70%);
	}
	.dusk .air {
		background: linear-gradient(#26334a, #4d5068 70%, #7a6266);
	}
	.sky,
	.top {
		background: #eef0e6;
	}
	.dusk .sky,
	.dusk .top {
		background: #7a6266;
	}
	/* A gap too low for a skyline over a tall building: plain sky. */
	@container sky (max-height: 60px) {
		.air {
			display: none;
		}
	}
	.top {
		position: relative;
	}
	.move {
		position: relative;
		display: block;
		width: 100%;
		min-height: 44px;
		padding: 0;
		border: 0;
		background: none;
		cursor: pointer;
	}
	.move:hover {
		background: color-mix(in srgb, var(--paper-2) 60%, transparent);
	}
	.move.open,
	.move:focus-visible {
		outline: 3px solid var(--brass);
		outline-offset: -3px;
	}
	/* The roof's flag: a paper plate, green once there's the cash for it. */
	.a-flag.paper {
		color: var(--ink);
		background: var(--paper);
		border: 1px solid var(--ink);
	}
	.move .a-flag {
		top: 4px;
		bottom: auto;
		left: 50%;
		transform: translateX(-50%);
	}
	.a-frame {
		display: flex;
		flex-direction: column;
		flex: 0 1 auto;
		min-height: 0;
	}
	.upper,
	.lower {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 0 7px;
		background: var(--stone);
	}
	.upper {
		flex: 1 1 auto;
		border-top: 2px solid #263238;
	}
	.lower {
		flex: 0 1 auto;
		padding-top: 4px;
		background: var(--found);
	}
	.a-floor {
		position: relative;
		display: grid;
		grid-template-columns: repeat(var(--bays), minmax(0, 1fr));
		column-gap: 3px;
		flex: 1 1 0;
		/* The beam over each room, and the room under it. */
		--beam: 16px;
		min-height: clamp(60px, 8.4vh, 150px);
	}
	/* A low building has the height to spare: taller rooms, larger drawings. */
	.hqa:not(.hq, .castiron) .a-floor:not(.street, .below) {
		min-height: clamp(64px, 9.6vh, 154px);
	}
	/* Under the mansard: the names stand clear of the slopes. */
	.a-floor.attic .a-room:first-child .beam {
		padding-left: 18%;
	}
	.a-floor.attic .a-room:last-child .beam {
		padding-right: 18%;
	}
	.a-floor.open {
		column-gap: 0;
	}
	.a-floor.street {
		flex-grow: 1.4;
		--beam: 35px;
		min-height: clamp(90px, 12.5vh, 210px);
	}
	.a-floor.below {
		min-height: clamp(56px, 8vh, 130px);
	}
	.slopes {
		position: absolute;
		top: 0;
		bottom: 0;
		left: -7px;
		width: calc(100% + 14px);
		height: 100%;
		pointer-events: none;
	}
	.slopes .air {
		fill: #eef0e6;
	}
	.dusk .slopes .air {
		fill: #7a6266;
	}
	.cornice {
		height: 6px;
		margin: -4px -10px 0;
		background: #3a2a22;
		border-bottom: 2px solid #263238;
		box-shadow: inset 0 -2px 0 #5a3a2a;
	}
	.a-sign {
		margin: 2px -10px 0;
		padding: 3px 8px;
		border: 2px solid #263238;
		background: #2e4a3a;
		color: #e0c27f;
		font-size: 1.05rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		box-shadow: inset 0 2px 0 #d9b66a, inset 0 -2px 0 #d9b66a;
	}
	.walk {
		height: 10px;
		margin: 0 -10px;
		border-top: 2px solid #263238;
		background: repeating-linear-gradient(90deg, #8e4a3a 0 9px, #6e3528 9px 10px);
	}
	.dusk .walk {
		filter: brightness(0.7);
	}
	/* New York's sidewalk: bluestone flags, a granite curb along its edge. */
	.nyc .walk {
		background:
			linear-gradient(transparent 6px, #4d5459 6px 7px, #a3a196 7px) 0 0 / 100% 100% no-repeat,
			repeating-linear-gradient(90deg, #7d8790 0 28px, #4d5459 28px 29px);
	}
	.nyc .a-sign {
		background: #6e2420;
		color: #f1e6c8;
		box-shadow: inset 0 2px 0 #f1e6c8, inset 0 -2px 0 #f1e6c8;
	}
	.earth {
		height: 6px;
		margin: 0 -10px;
		background: repeating-linear-gradient(45deg, #7d6e58 0 3px, #5f5241 3px 4px);
	}
	.a-room {
		position: relative;
		display: block;
		min-width: 0;
		min-height: 44px;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: #ede3ca;
		color: #263238;
		font: inherit;
		text-align: left;
		text-decoration: none;
		overflow: hidden;
		cursor: pointer;
	}
	.a-room {
		container-type: inline-size;
	}
	.a-room:hover :global(.art) {
		filter: brightness(1.06);
	}
	.a-room.open {
		box-shadow: inset 0 0 0 3px #d9b66a;
	}
	.a-room:focus-visible {
		outline: 3px solid #f2d88e;
		outline-offset: -3px;
		box-shadow: inset 0 0 0 6px #263238;
		z-index: 1;
	}
	/* The room a new company's first steps mean (app.css, --ring). */
	.a-room[data-point] {
		overflow: visible;
		z-index: 4;
	}
	.a-room[data-point]::after {
		content: '';
		position: absolute;
		/* Clear of the name on the beam. */
		inset: -5px;
		border: 5px solid var(--ring);
		box-shadow: 0 0 0 1.5px #1d2a23, inset 0 0 0 1.5px #1d2a23;
		pointer-events: none;
		animation: point-room 1.4s ease-in-out infinite;
	}
	@keyframes point-room {
		50% {
			border-color: color-mix(in srgb, var(--ring) 70%, #1d2a23);
		}
	}
	:global(:root[data-still]) .a-room[data-point]::after {
		animation: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.a-room[data-point]::after {
			animation: none;
		}
	}
	/* The drawing starts under the beam. */
	.a-room:not(.unf) :global(.art) {
		top: var(--beam);
		height: calc(100% - var(--beam));
	}
	.beam {
		position: absolute;
		inset: 0 0 auto;
		height: var(--beam);
		box-sizing: border-box;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-content: center;
		column-gap: 3px;
		padding: 0 0 0 5px;
		border-bottom: 1px solid #263238;
		background: #f7f3e6;
		color: #263238;
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.78rem;
		line-height: 15px;
		white-space: nowrap;
	}
	.dusk .beam {
		background: #e6dcc3;
	}
	.b-name,
	.b-lead {
		/* Sideways only: the letters' tails hang below their line. */
		overflow-x: clip;
		text-overflow: ellipsis;
	}
	.street .beam {
		font-size: 0.95rem;
		line-height: 17px;
	}
	.b-lead {
		grid-column: 1 / -1;
		font-weight: 600;
		font-size: 0.8rem;
	}
	.tab {
		padding: 0 5px;
		font-size: 0.72rem;
		color: var(--paper);
		background: var(--signal);
	}
	.tab.warn {
		background: var(--caution);
	}
	.tab.bad {
		background: var(--oxblood);
	}
	.more {
		display: none;
		position: absolute;
		left: 4px;
		right: 4px;
		bottom: 4px;
		flex-direction: column;
		padding: 3px 6px;
		border: 1px solid #263238;
		background: #f7f3e6;
		color: #263238;
		font-size: 0.75rem;
		line-height: 1.25;
		z-index: 2;
	}
	/* A room's detail on a mouse's hover, or the keyboard's focus; never on a tap, which leaves a touch screen
	   "hovering" the room until something else is touched, so the box would sit over it after its sheet closes. */
	@media (hover: hover) and (pointer: fine) {
		.a-room:hover .more {
			display: flex;
		}
	}
	.a-room:focus-visible:not(.quiet) .more {
		display: flex;
	}
	.a-flag {
		position: absolute;
		left: 4px;
		bottom: 4px;
		max-width: calc(100% - 8px);
		padding: 1px 6px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.75rem;
		line-height: 1.3;
		color: var(--paper);
		background: var(--signal);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	@media (min-width: 700px) and (orientation: portrait) {
		.a-floor {
			--beam: 22px;
		}
		.a-floor.street {
			--beam: 50px;
		}
		.beam {
			font-size: 1.05rem;
			line-height: 20px;
		}
		.street .beam {
			font-size: 1.25rem;
			line-height: 24px;
		}
		.b-lead {
			font-size: 1.05rem;
		}
		.tab {
			font-size: 0.95rem;
		}
		.a-sign {
			font-size: 1.3rem;
		}
	}
	/* A short desktop window: lower floors, so the telegraph strip under the building stays in view. */
	@media (min-width: 1000px) and (orientation: landscape) and (max-height: 760px) {
		.a-floor,
		.a-floor.below {
			min-height: 56px;
		}
		.a-floor.street {
			min-height: 84px;
		}
	}
	/* A room one bay wide on a phone: smaller letters, and the whole beam takes the tab's colour, so the name keeps
	   its width. */
	@container (max-width: 84px) {
		.beam {
			padding-left: 3px;
			column-gap: 1px;
			font-size: 0.7rem;
		}
		.street .beam {
			font-size: 0.85rem;
		}
		.tab {
			display: none;
		}
		.beam.good {
			color: var(--paper);
			background: var(--signal);
		}
		.beam.warn {
			color: var(--paper);
			background: var(--caution);
		}
		.beam.bad {
			color: var(--paper);
			background: var(--oxblood);
		}
	}
</style>
