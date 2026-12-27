<script lang="ts">
	import { readable } from '../lettering';
	import { network, routeById } from '../network.svelte';

	let { id, link = true, text }: { id: string; link?: boolean; /** Shown instead of the route's own short name: D/E for a shared stretch. */ text?: string } = $props();
	const r = $derived(network.net ? routeById(network.net, id) : undefined);
	const look = $derived(r ? readable(r.color, r.textColor) : undefined);
	const label = $derived(r ? `${text ?? r.short}: ${r.name}` : '');
</script>

{#if r}
	{#if link}
		<a class="chip" href="#/line/{r.id}" style:background={look?.bg} style:color={look?.ink} title={r.name} aria-label={label}>{text ?? r.short}</a>
	{:else}
		<span class="chip" style:background={look?.bg} style:color={look?.ink} title={r.name}>{text ?? r.short}</span>
	{/if}
{/if}

<style>
	a.chip {
		text-decoration: none;
	}
</style>
