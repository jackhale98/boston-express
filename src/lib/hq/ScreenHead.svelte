<script lang="ts">
	// The head of a full screen off the building (Jobs, On the way): a way back to the building, the screen's
	// name, and a figure or two on the right.
	import type { Snippet } from 'svelte';

	let { title, children }: { title: string; children?: Snippet } = $props();
</script>

<div class="screen-head">
	<a class="back" href="#/" aria-label="Back to the office">
		<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M15 4l-8 8 8 8" fill="none" stroke="currentColor" stroke-width="3" /></svg>
		<span aria-hidden="true">Office</span>
	</a>
	<h1>{title}</h1>
	{#if children}<span class="right">{@render children()}</span>{/if}
</div>

<style>
	.screen-head {
		position: sticky;
		top: 0;
		z-index: 6;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 4px 16px;
		background: var(--paper);
		border-bottom: 2px solid var(--ink);
	}
	.back {
		display: flex;
		align-items: center;
		gap: 2px;
		min-height: 44px;
		min-width: 44px;
		margin-left: -6px;
		padding: 0 4px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		text-decoration: none;
	}
	h1 {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-size: 1.6rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.right {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.15rem;
		line-height: 1.1;
	}
</style>
