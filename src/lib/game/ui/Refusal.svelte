<script lang="ts">
	// When the game turns an action down ("The depot is full", "Not enough cash"), the reason pops up just above
	// the tabs, where the player's thumb is, not at the top of a page they may have scrolled away from.
	import { game } from '../store.svelte';

	let text = $state('');
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		if (!game.refusedAt) return;
		text = game.message;
		clearTimeout(timer);
		timer = setTimeout(() => (text = ''), 7000);
		return () => clearTimeout(timer);
	});
</script>

{#if text}
	<div class="refusal" role="alert">
		<span>{text}</span>
		<button class="btn small" onclick={() => (text = '')} aria-label="Dismiss">OK</button>
	</div>
{/if}

<style>
	.refusal {
		position: fixed;
		left: 50%;
		bottom: calc(var(--nav-h) + 14px + env(safe-area-inset-bottom));
		z-index: 40;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 12px;
		width: max-content;
		max-width: min(92vw, 460px);
		padding: 10px 12px 10px 14px;
		background: var(--slate);
		color: var(--lamp);
		border-left: 4px solid var(--oxblood);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.3);
	}
	.btn {
		flex: none;
	}
</style>
