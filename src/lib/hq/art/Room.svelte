<script lang="ts">
	// One room's drawing, filling its bay: the walls, what stands in it (or the bare boards of an unfinished room),
	// and the light. The SVG keeps its 18-unit bays at the foot and centre of the room and lets the walls run on
	// past them, so a room of any shape is filled. By day an unfinished room is dimmed; at dusk a finished one is
	// lamplit and an unfinished one dark. The city's theme swaps a few accents (New York's arched windows).
	import type { Finish, Theme } from '#lib/game/hq/frames.ts';
	import type { RoomId } from '#lib/game/hq/rooms.ts';
	import RoomArt from './RoomArt.svelte';
	import Unfinished from './Unfinished.svelte';
	import Wall from './Wall.svelte';
	import type { Scene } from './scene.ts';

	let {
		id,
		span,
		finish,
		done,
		sc,
		dusk,
		flip = false,
		theme = 'boston'
	}: { id: RoomId; span: number; finish: Finish; done: boolean; sc: Scene; dusk: boolean; flip?: boolean; theme?: Theme } = $props();
	const wall = $derived(id === 'cold' ? 'tile' : finish);
</script>

<svg class="art" viewBox="{-9 * span} 0 {18 * span} 32" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
	{#if done}
		<Wall finish={wall} />
		<RoomArt {id} {span} {sc} {theme} />
		<!-- Lamplight: it warms and deepens the colours, and leaves the ink black. -->
		{#if dusk}<rect class="lamplight" x="-400" y="-400" width="800" height="432" fill="#E9B862" opacity=".42" />{/if}
	{:else}
		<Unfinished finish={wall} {span} {flip} />
		<rect x="-400" y="-400" width="800" height="432" fill={dusk ? '#161C24' : '#34465A'} opacity={dusk ? 0.42 : 0.28} />
	{/if}
</svg>

<style>
	.art {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
	}
	:global(.lamplight) {
		mix-blend-mode: multiply;
	}
</style>
