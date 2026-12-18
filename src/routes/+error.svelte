<script lang="ts">
	import { page } from '$app/state';
	const where = $derived((page.error as { where?: string } | null)?.where ?? '');
</script>

<div class="pad">
	{#if page.status === 404}
		<h1>No such page</h1>
		<p>That page isn’t on the line. <a href="#/">Back to the office</a></p>
	{:else}
		<h1>Something broke on this page</h1>
		<p>The game itself is safe: your company and ticket book are saved. A screenshot of this helps find the fault.</p>
		<p class="detail">{page.error?.message}</p>
		{#if where}<p class="small muted where">{where}</p>{/if}
		<p class="row">
			<button class="btn primary" onclick={() => location.reload()}>Reload</button>
			<a class="btn" href="#/">Back to the office</a>
		</p>
	{/if}
</div>

<style>
	.pad {
		padding: 16px;
	}
	.detail {
		font-weight: 700;
		overflow-wrap: anywhere;
	}
	.where {
		overflow-wrap: anywhere;
		font-size: 0.8rem;
	}
	.row {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
	}
</style>
