<script lang="ts">
	// A finished shipment's trip, told again on the route ladder: the lines it really rode, in their colours, and
	// what happened beside the station where it happened, with the clock time.
	import RouteLadder from '../../components/RouteLadder.svelte';
	import { network } from '../../network.svelte';
	import { storyLegs, storyLines, type Shipment } from '../engine';
	import { cityPack } from '../meta';
	import { game } from '../store.svelte';

	let { sh }: { sh: Shipment } = $props();

	const net = $derived(network.net!);
	const zone = $derived(cityPack(sh.city ?? game.state?.city).timezone);
	const lines = $derived(storyLines(net, sh));
	// The way it went, from the story; a story from before boardings were kept falls back on the last plan.
	const legs = $derived.by(() => {
		const rode = storyLegs(net, sh);
		return rode.length ? rode : (sh.lots[0]?.legs ?? []);
	});
</script>

{#if lines.length && legs.length}
	<RouteLadder {legs} story={lines} {zone} />
{/if}
