<script lang="ts">
	// The Network tab: one screen with three views, Board, Timetable and Almanac. Each view keeps its own address
	// (#/board, #/timetable, #/almanac, the old tabs'), so old links still land.
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { NETWORK_VIEWS, networkView, pathOf, rememberNetworkView } from '#lib/hq/nav.ts';

	let { children }: { children: Snippet } = $props();
	const current = $derived(networkView(pathOf(page.url.hash)));
	$effect(() => {
		if (current) rememberNetworkView(current);
	});
</script>

<nav class="views" aria-label="Network">
	{#each NETWORK_VIEWS as v (v.id)}
		<a href={v.href} aria-current={current === v.id ? 'page' : undefined}>{v.label}</a>
	{/each}
</nav>
{@render children()}

<style>
	.views {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		/* The same place in all three views, though the Board is wider than the others. */
		width: calc(100% - 32px);
		max-width: 868px;
		margin: 10px auto 8px;
		border: 2px solid var(--ink);
		border-radius: 3px;
		overflow: hidden;
	}
	.views a {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 0 4px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		text-decoration: none;
	}
	.views a + a {
		border-left: 1px solid var(--ink);
	}
	.views a[aria-current='page'] {
		background: var(--ink);
		color: var(--paper);
	}
</style>
