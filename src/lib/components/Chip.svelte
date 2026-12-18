<script lang="ts">
	import { network, routeById } from '../network.svelte';

	let { id, link = true, text }: { id: string; link?: boolean; /** Shown instead of the route's own short name: D/E for a shared stretch. */ text?: string } = $props();
	const r = $derived(network.net ? routeById(network.net, id) : undefined);
</script>

{#if r}
	{#if link}
		<a class="chip" href="#/line/{r.id}" style:background={r.color} style:color={r.textColor} title={r.name} aria-label={r.name}>{text ?? r.short}</a>
	{:else}
		<span class="chip" style:background={r.color} style:color={r.textColor} title={r.name}>{text ?? r.short}</span>
	{/if}
{/if}

<style>
	a.chip {
		text-decoration: none;
	}
</style>
