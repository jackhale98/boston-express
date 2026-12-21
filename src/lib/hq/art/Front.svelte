<script lang="ts">
	// A Boston building's closed front, in the house style: the rented shop with rooms over it, a small brick
	// building of three floors, or a Back Bay brownstone with a bow front and a slate mansard. Drawn for moving
	// day and, paler, for the neighbours along the street on a wide screen. Its foot is the pavement line.
	let { kind, dusk = false, lit = 0 }: { kind: 'rented' | 'small' | 'hq'; dusk?: boolean; lit?: number } = $props();
	const INK = '#263238';
	const H = $derived(kind === 'hq' ? 104 : kind === 'small' ? 74 : 50);
	// Which windows glow at dusk: a few, the same ones each time.
	const glows = (i: number) => dusk && (i * 5 + lit) % 3 === 0;
</script>

{#snippet win(x: number, y: number, w: number, h: number, i: number, hood = false)}
	<g stroke={INK} stroke-width=".35">
		{#if hood}<path d="M{x - 1.2} {y - 0.4}h{w + 2.4}l-.6-1.8h{-w - 1.2}Z" fill="#5A3A2A" />{/if}
		<rect {x} {y} width={w} height={h} fill="#F3F4EC" />
		<rect class={glows(i) ? 'lit' : 'g'} x={x + 0.7} y={y + 0.7} width={w - 1.4} height={h / 2 - 1} stroke="none" />
		<rect class={glows(i) ? 'lit' : 'g'} x={x + 0.7} y={y + h / 2 + 0.3} width={w - 1.4} height={h / 2 - 1} stroke="none" />
		<rect x={x - 0.6} y={y + h} width={w + 1.2} height=".9" fill="#C9BFAD" />
	</g>
{/snippet}

<svg class="front" viewBox="0 0 60 {H}" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
	{#if kind === 'hq'}
		<!-- Mansard with dormers. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="10" y="2" width="5" height="8" fill="#6B4A3B" />
			<path d="M2 24 6 8H54L58 24Z" fill="#4A4F55" />
			{#each [14, 34] as x, i (x)}
				<path d="M{x - 1} 13 {x + 6} 8.6 {x + 13} 13V22H{x - 1}Z" fill="#4A4F55" />
				{@render win(x + 1.5, 13.5, 9, 8, i)}
			{/each}
			<rect x="0" y="24" width="60" height="3" fill="#3A2A22" />
		</g>
		<!-- The brownstone, its bow front. -->
		<rect x="2" y="27" width="56" height="62" fill="#7A5444" stroke={INK} stroke-width=".35" />
		<path d="M4 33H56M4 50H56M4 67H56" stroke="#5E3F33" stroke-width=".3" />
		<path d="M24 27h32v62H24Z" fill="#8A5F4D" stroke={INK} stroke-width=".35" />
		<path d="M24 27h6v62h-6ZM50 27h6v62h-6Z" fill="#6E4A3C" stroke="none" />
		{#each [31, 48, 65] as y, f (y)}
			{@render win(7, y, 9, 13, f * 3, true)}
			{@render win(31.5, y, 8, 13, f * 3 + 1, true)}
			{@render win(41, y, 8, 13, f * 3 + 2, true)}
		{/each}
		<!-- The stoop and its door; a basement window under. -->
		<g stroke={INK} stroke-width=".35">
			<path d="M3 104V93h14v-4h3v15Z" fill="#6B4A3B" />
			<path d="M5 100H17M7 97H17" stroke="#4E352A" />
			<rect x="7" y="80" width="9" height="13" fill="#3A2A22" />
			<rect x="8.4" y="81.4" width="6.2" height="11.6" fill="#5A3A2A" />
			<path d="M6 80h11l-1.2-2.4h-8.6Z" fill="#5A3A2A" />
			<path d="M2 89H58" stroke-width=".6" />
			<rect x="22" y="89" width="36" height="15" fill="#6B4A3B" />
			{@render win(33, 93, 14, 8, 9)}
		</g>
	{:else if kind === 'small'}
		<g stroke={INK} stroke-width=".35">
			<rect x="40" y="2" width="5" height="8" fill="#8E4A3A" />
			<rect x="2" y="8" width="56" height="66" fill="#8E4A3A" />
			<rect x="0" y="6" width="60" height="3" fill="#C9BFAD" />
		</g>
		<path d="M2 14H58M2 20H58M2 26H58M2 32H58M2 38H58M2 44H58" stroke="#76392C" stroke-width=".25" />
		{#each [12, 30] as y, f (y)}
			{#each [8, 25.5, 43] as x, k (x)}{@render win(x, y, 9, 12, f * 3 + k)}{/each}
		{/each}
		<!-- The shopfront: a sign, a window, the door. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="2" y="47" width="56" height="5" fill="#2E4A3A" />
			<path d="M8 49.5H52" stroke="#D9B66A" stroke-width=".5" />
			<rect x="4" y="53" width="34" height="17" fill="#F3F4EC" />
			<rect class={glows(7) ? 'lit' : 'g'} x="5" y="54" width="32" height="15" stroke="none" />
			<path d="M15.7 54v15M26.4 54v15" stroke="#F3F4EC" stroke-width=".8" />
			<rect x="42" y="53" width="12" height="21" fill="#5A3A2A" />
			<rect x="0" y="70" width="40" height="4" fill="#C9BFAD" />
		</g>
	{:else}
		<!-- Two storeys of clapboard over a shopfront with an awning. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="2" y="8" width="56" height="42" fill="#B9A783" />
			<rect x="0" y="5" width="60" height="3.4" fill="#78533B" />
		</g>
		<path d="M2 11H58M2 14H58M2 17H58M2 20H58M2 23H58M2 26H58" stroke="#9C8B68" stroke-width=".25" />
		{@render win(12, 11, 9, 13, 1)}
		{@render win(39, 11, 9, 13, 2)}
		<g stroke={INK} stroke-width=".35">
			<path d="M3 30H57L54 36H6Z" fill="#B0453A" />
			<path d="M10 30 9 36M18 30 17.5 36M26 30v6M34 30v6M42 30l.5 6M50 30l1 6" stroke="#F3F4EC" stroke-width="1.4" />
			<rect x="4" y="37" width="30" height="13" fill="#F3F4EC" />
			<rect class={glows(4) ? 'lit' : 'g'} x="5" y="38" width="28" height="11" stroke="none" />
			<rect x="40" y="36" width="11" height="14" fill="#5A3A2A" />
		</g>
	{/if}
</svg>

<style>
	.front {
		display: block;
		height: 100%;
		width: auto;
	}
	.g {
		fill: #9fb7ba;
	}
	.lit {
		fill: #f2d88e;
	}
	:global(.dusk) .g {
		fill: #34404c;
	}
</style>
