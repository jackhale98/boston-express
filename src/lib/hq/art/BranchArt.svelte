<script lang="ts">
	// A branch office in section, with the headquarters' own drawing kit: a counter behind the shopfront under its
	// station's name, and an agency's room on the floor above. A plain branch keeps the space for that floor, chalked
	// out over its roof, so picking a room fills it in without the picture changing size.
	import type { BranchRoom } from '#lib/game/company.ts';
	import type { Finish, Theme } from '#lib/game/hq/frames.ts';
	import { crate, frame, pendant } from './Bits.svelte';
	import Folk from './Folk.svelte';
	import Inked from './Inked.svelte';
	import RoomArt from './RoomArt.svelte';
	import Wall from './Wall.svelte';
	import type { Scene } from './scene.ts';

	let { name, room = null, plan = false, theme = 'boston', only = false, dusk = false }: {
		name: string;
		/** The room upstairs: an agency's, or the one being looked at (`plan`: not built yet). */
		room?: BranchRoom | null;
		plan?: boolean;
		theme?: Theme;
		/** The room alone, for the card that offers it. */
		only?: boolean;
		dusk?: boolean;
	} = $props();
	const INK = '#263238';
	const finish: Finish = $derived(theme === 'nyc' ? 'loftbrick' : 'paint');
	const sc: Scene = {
		queue: 2,
		crates: [],
		loading: false,
		levels: { porters: 0, depot: 3, telegraph: 0, wagons: 0, hoist: 0, cold: 0, charters: 0, insurance: 0 },
		depot: [3, 5],
		wire: false,
		line: null,
		branches: 0,
		medals: 0,
		records: 0,
		rules: [false, false, false],
		mail: 0,
		waiting: false,
		tier: 0,
		pieces: [],
		day: 0,
		cat: null
	};
</script>

{#snippet inside(id: BranchRoom | 'counter')}
	<div class="in"><Inked><svg viewBox="-18 0 36 32" preserveAspectRatio="xMidYMax meet">
		<Wall finish={id === 'baggage' ? 'brick' : finish} />
		{#if id === 'counter'}
			<RoomArt id="counter" span={2} {sc} {theme} />
		{:else if id === 'baggage'}
			<RoomArt id="depot" span={2} {sc} {theme} />
		{:else}
			<!-- The freight desk: a clerk at the high desk, a big load on the platform scale. -->
			{#each [0, 1, 2] as i (i)}{@render frame(-15 + i * 5.4, 6, 4.6, 5.2)}{/each}
			{@render pendant(0)}
			<Folk who="ledger" x={-13.8} foot={30.6} size={0.92} pose="write" seated act="mv-breathe" />
			<g stroke={INK} stroke-width=".35">
				<rect x="-15.8" y="26" width="3.6" height=".9" fill="#5E3C28" />
				<rect x="-14.6" y="26.9" width="1.2" height="5.1" fill="#5E3C28" />
				<path d="M-11.6 18.7l1.6 1.8H-2V22H-11.6Z" fill="#A8774F" />
				<rect x="-10.4" y="22" width="1.2" height="10" fill="#5E3C28" />
				<rect x="-4.2" y="22" width="1.2" height="10" fill="#5E3C28" />
				<path d="M-8.8 20.4l.4-1.2h4l.4 1.2Z" fill="#F7F3E6" />
				<!-- The scale: its platform, pillar and dial. -->
				<rect x="1.4" y="30" width="13.6" height="2" fill="#3B4246" />
				<rect x="14.4" y="13" width="1.4" height="19" fill="#3B4246" />
				<circle cx="15.1" cy="11" r="2.9" fill="#F7F3E6" stroke="#8A6A2C" stroke-width=".8" />
				<path d="M15.1 11 16.4 9.3" stroke-width=".5" />
			</g>
			{@render crate(2, 22, 6, 8)}
			{@render crate(8.2, 22, 5.6, 8)}
			{@render crate(4.6, 14.8, 6.4, 7.2)}
		{/if}
	</svg></Inked></div>
{/snippet}

{#if only}
	<div class="alone hqa" class:dusk aria-hidden="true">{@render inside(room ?? 'counter')}</div>
{:else}
	<div class="branch hqa" class:dusk class:nyc={theme === 'nyc'} aria-hidden="true">
		{#if room}
			<div class="roof" class:plan></div>
			<div class="floor" class:plan>{@render inside(room)}</div>
		{:else}
			<div class="space"></div>
			<div class="roof"></div>
		{/if}
		<div class="sign">{name}</div>
		<div class="floor">{@render inside('counter')}</div>
		<div class="walk"></div>
	</div>
{/if}

<style>
	.branch {
		--stone: repeating-linear-gradient(135deg, #8e4a3a 0 2.2px, #5e2e24 2.2px 3px);
		--h: 84px;
		padding: 0 12px;
	}
	.nyc {
		--stone: repeating-linear-gradient(135deg, #9a4e36 0 2.2px, #62301f 2.2px 3px);
	}
	.roof {
		box-sizing: border-box;
		height: 12px;
		margin: 0 -8px;
		border: 2px solid #263238;
		border-top: 4px solid #c9bfad;
		background: #8e4a3a;
	}
	.nyc .roof {
		border-top-color: #a39b84;
		background: #6e2420;
	}
	.floor {
		box-sizing: border-box;
		height: var(--h);
		padding: 4px 6px;
		background: var(--stone);
	}
	/* The floor an agency would add. */
	.space {
		box-sizing: border-box;
		height: var(--h);
		border: 2px dashed var(--ink-2);
		border-bottom: 0;
		opacity: 0.55;
	}
	.plan {
		opacity: 0.6;
	}
	.in {
		position: relative;
		height: 100%;
	}
	.in svg {
		display: block;
		width: 100%;
		height: 100%;
		background: #ede3ca;
	}
	.sign {
		margin: 0 -4px;
		padding: 2px 6px;
		border: 2px solid #263238;
		background: #2e4a3a;
		color: #e0c27f;
		box-shadow:
			inset 0 2px 0 #d9b66a,
			inset 0 -2px 0 #d9b66a;
		font-family: var(--display);
		font-weight: 800;
		font-size: 1rem;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.nyc .sign {
		background: #6e2420;
		color: #f1e6c8;
		box-shadow:
			inset 0 2px 0 #f1e6c8,
			inset 0 -2px 0 #f1e6c8;
	}
	.walk {
		height: 9px;
		margin: 0 -12px;
		border-top: 2px solid #263238;
		background: repeating-linear-gradient(90deg, #8e4a3a 0 9px, #6e3528 9px 10px);
	}
	.nyc .walk {
		background:
			linear-gradient(transparent 5px, #4d5459 5px 6px, #a3a196 6px) 0 0 / 100% 100% no-repeat,
			repeating-linear-gradient(90deg, #7d8790 0 28px, #4d5459 28px 29px);
	}
	.alone {
		height: 72px;
		overflow: hidden;
	}
</style>
