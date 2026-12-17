<script lang="ts">
	import { network, routeById } from '../network.svelte';

	let { id, link = true }: { id: string; link?: boolean } = $props();
	const r = $derived(network.net ? routeById(network.net, id) : undefined);
</script>

{#if r}
	{#if link}
		<a class="chip" href="#/line/{r.id}" style:background={r.color} style:color={r.textColor} title={r.name} aria-label={r.name}>{r.short}</a>
	{:else}
		<span class="chip" style:background={r.color} style:color={r.textColor} title={r.name}>{r.short}</span>
	{/if}
{/if}

<style>
	a.chip {
		text-decoration: none;
	}
</style>
