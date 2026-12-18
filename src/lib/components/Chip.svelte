<script lang="ts">
	import { network, routeById } from '../network.svelte';

	let { id, link = true, text }: { id: string; link?: boolean; /** Shown instead of the route's own short name: D/E for a shared stretch. */ text?: string } = $props();
	const r = $derived(network.net ? routeById(network.net, id) : undefined);
	const bg = $derived(r ? readable(r.color, r.textColor) : undefined);
	const label = $derived(r ? `${text ?? r.short}: ${r.name}` : '');

	/** The line's colour, darkened only as far as its white lettering needs to stay readable (4.5 to 1). */
	function readable(color: string, ink: string): string {
		const hex = (c: string) => (/^#?[0-9a-f]{6}$/i.test(c) ? c.replace('#', '') : null);
		const bgHex = hex(color);
		if (!bgHex || hex(ink)?.toLowerCase() !== 'ffffff') return color;
		let rgb = [0, 2, 4].map((i) => parseInt(bgHex.slice(i, i + 2), 16));
		const lum = (c: number[]) => {
			const [a, b, d] = c.map((v) => {
				const x = v / 255;
				return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * a + 0.7152 * b + 0.0722 * d;
		};
		for (let i = 0; i < 20 && 1.05 / (lum(rgb) + 0.05) < 4.5; i++) rgb = rgb.map((v) => Math.round(v * 0.94));
		return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
	}
</script>

{#if r}
	{#if link}
		<a class="chip" href="#/line/{r.id}" style:background={bg} style:color={r.textColor} title={r.name} aria-label={label}>{text ?? r.short}</a>
	{:else}
		<span class="chip" style:background={bg} style:color={r.textColor} title={r.name}>{text ?? r.short}</span>
	{/if}
{/if}

<style>
	a.chip {
		text-decoration: none;
	}
</style>
