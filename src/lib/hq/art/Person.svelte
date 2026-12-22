<script lang="ts">
	// A tiny silhouette, as the house style draws people: no faces, no characters. 15 units tall standing, its feet
	// at `foot`; seated, on a seat at `foot` - 5. A porter wears a cap; a carrier holds a parcel; one showing
	// something holds out a bent arm, below the shoulder, with a pointer stick where it's up on a wall (`stick`).
	let { x, foot = 32, pose = 'stand', cap = false, flip = false, stick = false }: { x: number; foot?: number; pose?: 'stand' | 'point' | 'carry' | 'sit'; cap?: boolean; flip?: boolean; stick?: boolean } =
		$props();
	const t = $derived(foot - 15);
</script>

<g transform="translate({x} {pose === 'sit' ? t + 5 : t}){flip ? ' scale(-1 1)' : ''}" fill="#263238">
	<ellipse cy="1.8" rx="1.6" ry="1.8" />
	<rect x="-.5" y="3.2" width="1" height="1.2" />
	<path d="M-2.3 4.2-1.6 3.8H1.6L2.3 4.2 1.8 10.2H-1.8Z" />
	{#if pose === 'sit'}
		<path d="M-1.8 8.6H4.6V10.2H-1.8ZM3 10H4.6V15H3ZM.8 10H2.4V15H.8Z" />
		<path d="M-2.9 4.3H-1.9V8.4H1.6V9.4H-2.9Z" />
	{:else}
		<rect x="-1.7" y="10" width="1.5" height="5" />
		<rect x=".2" y="10" width="1.5" height="5" />
		{#if pose === 'point'}
			{#if stick}<path d="M-5.4 7-10-3.6" stroke="#8A5A3C" stroke-width=".5" stroke-linecap="round" />{/if}
			<path d="M-1.9 4.8-3 7.9-5.6 6.8" fill="none" stroke="#263238" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" />
			<rect x="1.8" y="4.3" width="1" height="5.6" />
		{:else if pose === 'carry'}
			<rect x="-2.9" y="4.3" width="1" height="4.6" />
			<rect x="1.9" y="4.3" width="1" height="4.6" />
			<rect x="-3.4" y="6.4" width="6.8" height="3.8" fill="#C9A46E" stroke="#263238" stroke-width=".3" />
			<path d="M0 6.4V10.2" stroke="#6E5236" stroke-width=".3" />
		{:else}
			<rect x="-2.9" y="4.3" width="1" height="5.6" />
			<rect x="1.9" y="4.3" width="1" height="5.6" />
		{/if}
	{/if}
	{#if cap}
		<path d="M-1.9-.3H1.9V.7H2.9V1.2H-1.9Z" fill="#3C5670" stroke="#263238" stroke-width=".25" />
	{/if}
</g>
