<script lang="ts">
	// On a station, train or line page opened from the Office (the building, a room, Jobs, On the way): the way back
	// there, as the Office's own screens have it (ScreenHead). From the Network's views, or straight in, nothing.
	import { back } from '#lib/back.svelte.ts';
</script>

{#if back.to}
	<a class="back" href={back.to.href} aria-label="Back to {back.to.label}">
		<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M15 4l-8 8 8 8" fill="none" stroke="currentColor" stroke-width="3" /></svg>
		<span aria-hidden="true">{back.to.label}</span>
	</a>
{/if}

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		min-height: 44px;
		min-width: 44px;
		margin: -8px 0 4px -6px;
		padding: 0 4px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.05rem;
		text-decoration: none;
	}
</style>
