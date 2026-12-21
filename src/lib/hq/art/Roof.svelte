<script lang="ts">
	// Over the top floor: the roof of the building the company is in, and scaffolding that rises over it as the next
	// move nears (`near`, 0 to 1; none once headquarters is downtown). Scaled to the building's width.
	let { art, near }: { art: 'rented' | 'small' | 'hq'; near: number } = $props();
	const INK = '#263238';
	// Scaffold poles rise from the roof line (y 16) by how near the move is.
	const top = $derived(16 - Math.max(0, Math.min(1, near)) * 13.4);
	const lifts = $derived(Array.from({ length: Math.max(0, Math.floor((16 - top) / 3.4)) }, (_, i) => 16 - 3.4 * (i + 1)));
</script>

<svg class="roof" viewBox="0 2 120 14" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
	{#if near > 0}
		<!-- The scaffold: poles, ledgers and a ladder; a pulley and its rope at the top once the move is close. -->
		<g stroke="#8A6A44" stroke-linecap="round">
			{#each [14, 30, 90, 106] as x (x)}<path d="M{x} 16V{top}" stroke-width=".9" />{/each}
			{#each lifts as y (y)}
				<path d="M12 {y}H32M88 {y}H108" stroke-width=".7" />
				<path d="M12 {y - 0.4}H32M88 {y - 0.4}H108" stroke="#C9B184" stroke-width=".5" />
			{/each}
			{#if lifts.length > 1}<path d="M15 16 29 {top + 1}M105 16 91 {top + 1}" stroke-width=".4" />{/if}
		</g>
		{#if near >= 0.6}
			<path d="M100 {top}v4.6" stroke={INK} stroke-width=".3" />
			<circle cx="100" cy={top} r="1" fill="#3B4246" />
			<rect x="98.6" y={top + 4.6} width="2.8" height="2.4" fill="#D2AE74" stroke={INK} stroke-width=".25" />
		{/if}
	{/if}
	{#if art === 'hq'}
		<!-- The mansard's upper slope, its cresting and two chimneys. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="20" y="5" width="6" height="9" fill="#6B4A3B" />
			<rect x="19.2" y="4" width="7.6" height="1.6" fill="#3A2A22" />
			<rect x="94" y="5" width="6" height="9" fill="#6B4A3B" />
			<rect x="93.2" y="4" width="7.6" height="1.6" fill="#3A2A22" />
			<path d="M0 16 6 12H114L120 16Z" fill="#4A4F55" />
		</g>
		<path d="M8 13.4H112M14 12V13.4M26 12V13.4M38 12V13.4M50 12V13.4M62 12V13.4M74 12V13.4M86 12V13.4M98 12V13.4" stroke="#6C737A" stroke-width=".3" />
		<g stroke="#2A2F33" stroke-width=".4" fill="none">
			<path d="M8 12V9.6H112V12" />
			{#each Array.from({ length: 21 }, (_, i) => 10 + i * 5) as x (x)}<path d="M{x} 9.6V12" stroke-width=".3" />{/each}
			<circle cx="8" cy="9" r=".6" fill="#2A2F33" />
			<circle cx="60" cy="9" r=".6" fill="#2A2F33" />
			<circle cx="112" cy="9" r=".6" fill="#2A2F33" />
		</g>
	{:else if art === 'small'}
		<!-- A flat roof behind a brick parapet with a stone coping; a chimney and the flagpole. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="92" y="6" width="6" height="8" fill="#8E4A3A" />
			<rect x="91.2" y="5" width="7.6" height="1.4" fill="#5E3C28" />
			<path d="M18 14V2" stroke-width=".6" />
			<path d="M18.3 2.4h6l-1.2 1.8 1.2 1.8h-6Z" fill="#2E4A3A" />
			<rect x="0" y="12" width="120" height="4" fill="#8E4A3A" />
			<rect x="-1" y="11.2" width="122" height="1.2" fill="#C9BFAD" />
		</g>
		<path d="M0 14H120" stroke="#6E3528" stroke-width=".25" />
	{:else}
		<!-- The shop's wooden cornice on its brackets, a stovepipe. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="86" y="7" width="2" height="7" fill="#3B4246" />
			<rect x="85.4" y="6.4" width="3.2" height="1" fill="#3B4246" />
			<rect x="-1" y="12.6" width="122" height="1.6" fill="#78533B" />
			<rect x="0" y="14.2" width="120" height="1.8" fill="#A8774F" />
			{#each Array.from({ length: 11 }, (_, i) => 5 + i * 11) as x (x)}<path d="M{x} 14.2h1.6v1.8l-1.6-.6Z" fill="#5E3C28" />{/each}
		</g>
	{/if}
</svg>

<style>
	.roof {
		display: block;
		width: 100%;
		height: auto;
		margin-bottom: -1px;
	}
</style>
