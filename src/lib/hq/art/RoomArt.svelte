<script lang="ts">
	// What stands in each finished room: a drawing a room, each for a bay of any width, the room's middle 18 units
	// always and more to either side as its span allows (72 wide when a room is opened). Coordinates are the room's
	// own: x from the middle, the floor at y 32. What is drawn reads the company as it is (Scene): crates on the dock
	// for the work under way, the telegraph lamp lit while it is busy, a client in the parlour's chair. Each level of a
	// room's improvement adds something of its own (RoomArt.test.ts checks every one), and its showpiece takes the
	// place of something, never the room's news.
	import type { Theme } from '#lib/game/hq/frames.ts';
	import type { RoomId } from '#lib/game/hq/rooms.ts';
	import ColdArt from './ColdArt.svelte';
	import CounterArt from './CounterArt.svelte';
	import CountingArt from './CountingArt.svelte';
	import DepotArt from './DepotArt.svelte';
	import DispatcherArt from './DispatcherArt.svelte';
	import DockArt from './DockArt.svelte';
	import HoistArt from './HoistArt.svelte';
	import LineArt from './LineArt.svelte';
	import MailArt from './MailArt.svelte';
	import MaproomArt from './MaproomArt.svelte';
	import ParlourArt from './ParlourArt.svelte';
	import PortersArt from './PortersArt.svelte';
	import TelegraphArt from './TelegraphArt.svelte';
	import TrophyArt from './TrophyArt.svelte';
	import WagonsArt from './WagonsArt.svelte';
	import type { Scene } from './scene.ts';

	let { id, span, sc, theme = 'boston' }: { id: RoomId; span: number; sc: Scene; theme?: Theme } = $props();
	const ny = $derived(theme === 'nyc');
	const piece = $derived(sc.pieces.includes(id));
</script>

{#if id === 'counter'}
	<CounterArt {sc} {ny} {piece} />
{:else if id === 'dock'}
	<DockArt {sc} {span} {piece} />
{:else if id === 'hoist'}
	<HoistArt {sc} {span} {ny} {piece} />
{:else if id === 'cold'}
	<ColdArt {sc} {span} {piece} />
{:else if id === 'depot'}
	<DepotArt {sc} {span} {piece} />
{:else if id === 'wagons'}
	<WagonsArt {sc} {span} {piece} />
{:else if id === 'porters'}
	<PortersArt {sc} {span} {ny} {piece} />
{:else if id === 'counting'}
	<CountingArt {sc} {span} {ny} {piece} />
{:else if id === 'telegraph'}
	<TelegraphArt {sc} {span} {ny} {piece} />
{:else if id === 'line'}
	<LineArt {sc} {span} {piece} />
{:else if id === 'maproom'}
	<MaproomArt {sc} {span} {ny} {piece} />
{:else if id === 'trophy'}
	<TrophyArt {sc} {span} {piece} />
{:else if id === 'dispatcher'}
	<DispatcherArt {sc} {span} {ny} {piece} />
{:else if id === 'mail'}
	<MailArt {sc} {span} {piece} />
{:else if id === 'parlour'}
	<ParlourArt {sc} {span} {piece} />
{/if}
