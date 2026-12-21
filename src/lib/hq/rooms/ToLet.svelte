<script lang="ts">
	// An unfinished room: what it needs (its charter), what it brings, and its first price, with a way to the
	// charter ladder in the counting house.
	import { needs, type Room } from '#lib/game/hq/rooms.ts';
	import { desk } from '../desk.svelte.ts';

	let { room, onladder }: { room: Room; onladder: () => void } = $props();
	const n = $derived(needs(room, desk.s!, desk.city));
</script>

<dl class="needs-list">
	<div>
		<dt>Opens with</dt>
		<dd>{n.charter} charter{n.city !== desk.city.name ? ` in ${n.city}` : ''}</dd>
	</div>
	{#if !n.office}
		<div>
			<dt>Needs</dt>
			<dd>An office in {n.city}</dd>
		</div>
	{/if}
	{#if n.brings}
		<div>
			<dt>Brings</dt>
			<dd>{n.brings}</dd>
		</div>
	{/if}
	{#if n.price !== null}
		<div>
			<dt>{room.upgrade ? 'First level' : 'From'}</dt>
			<dd class="num">${n.price.toLocaleString('en-US')}</dd>
		</div>
	{/if}
</dl>
<button class="btn ladder" onclick={onladder}>See the charter ladder</button>

<style>
	.needs-list {
		margin: 0 0 14px;
	}
	.needs-list div {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
	}
	.needs-list dt {
		color: var(--ink-2);
	}
	.needs-list dd {
		margin: 0;
		font-weight: 600;
		text-align: right;
	}
	.ladder {
		width: 100%;
		justify-content: center;
		min-height: 48px;
	}
</style>
