<script lang="ts">
	// Every showpiece for this headquarters, opened from its roof: how many are in, then those open to buy, those
	// waiting for a room or a level, and those already in.
	import { ROOMS, type RoomLive } from '#lib/game/hq/rooms.ts';
	import { pieceState, piecesIn, SHOWPIECES } from '#lib/game/hq/showpieces.ts';
	import { desk } from '../desk.svelte.ts';
	import PieceCard from './PieceCard.svelte';

	let { live }: { live: RoomLive } = $props();
	const s = $derived(desk.s!);
	const n = $derived(piecesIn(s, desk.city.id).length);
	const RANK = { open: 0, level: 1, unfinished: 2, bought: 3, none: 4 };
	const ids = $derived(
		ROOMS.map((r) => ({ id: r.id, at: RANK[pieceState(s, desk.city, r.id).is], price: SHOWPIECES[r.id].price }))
			.sort((a, b) => a.at - b.at || a.price - b.price)
			.map((x) => x.id)
	);
</script>

<div class="tally" role="meter" aria-label="Showpieces installed" aria-valuemin="0" aria-valuemax={ROOMS.length} aria-valuenow={n}>
	{#each ROOMS as r, i (r.id)}<span class:on={i < n}></span>{/each}
</div>
<!-- Some sound like equipment (a crane, a conveyor): said before the prices, so nobody buys one for what it does. -->
<p class="show small">For show only: no effect on pay or speed.</p>
<ul class="pieces">
	{#each ids as id (id)}<li><PieceCard {id} {live} /></li>{/each}
</ul>

<style>
	.tally {
		display: flex;
		gap: 3px;
		margin-bottom: 14px;
	}
	.tally span {
		flex: 1;
		height: 12px;
		border: 1.5px solid var(--ink);
	}
	.tally .on {
		background: var(--brass);
	}
	.show {
		margin: 0 0 14px;
	}
	.pieces {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 12px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.pieces li {
		display: grid;
	}
</style>
