<script lang="ts">
	// Over the top floor: the roof of the building the company is in, and scaffolding that rises over it as the next
	// move nears (`near`, 0 to 1; none once headquarters is downtown). Scaled to the building's width. New York's
	// roofs are flat behind their cornices, with a water tank on the loft and a tall water tower downtown, so their
	// drawings reach higher.
	import type { Art } from '#lib/game/hq/frames.ts';

	let { art, near }: { art: Art; near: number } = $props();
	const INK = '#263238';
	const BOX: Partial<Record<Art, string>> = { loft: '0 -3 120 19', castiron: '0 -3 120 19' };
	const box = $derived(BOX[art] ?? '0 2 120 14');
	// Scaffold poles rise from the roof line (y 16) by how near the move is.
	const top = $derived(16 - Math.max(0, Math.min(1, near)) * 13.4);
	const lifts = $derived(Array.from({ length: Math.max(0, Math.floor((16 - top) / 3.4)) }, (_, i) => 16 - 3.4 * (i + 1)));
</script>

<svg class="roof" viewBox={box} preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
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
	{:else if art === 'castiron'}
		<!-- New York downtown: the water tower on its steel stand, a stair bulkhead, the cast-iron cornice on its
		     brackets, painted to pass for stone. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="22" y="3.4" width="10" height="6" fill="#8E8774" />
			<rect x="25.6" y="5.2" width="2.8" height="4.2" fill="#3B4246" />
			<path d="M21.4 3.4h11.2" stroke-width=".6" />
		</g>
		<g stroke={INK} stroke-width=".35" transform="translate(93 9.4) scale(.7) translate(-93 -9.4)">
			<path d="M86 9.4 87.4 1M100 9.4 98.6 1M87 4.6h12M86.4 8 99.6 8M87.2 4.6 99.2 8M98.8 4.6 86.6 8" stroke="#3B4246" stroke-width=".45" fill="none" />
			<rect x="84.6" y=".2" width="16.8" height="1" fill="#3B4246" />
			<rect x="85.6" y="-4.6" width="14.8" height="4.8" fill="#9C7A55" />
			<path d="M85.6-3H100.4M85.6-1.2H100.4" stroke="#3B4246" stroke-width=".3" />
			<path d="M88.6-4.6V.2M92-4.6V.2M95.4-4.6V.2M98.4-4.6V.2" stroke="#7E5E3E" stroke-width=".25" />
			<path d="M84.8-4.6 93-6.8 101.2-4.6Z" fill="#4A4F55" />
			<path d="M101.4.2V9.4M102.6.2V9.4" stroke="#3B4246" stroke-width=".25" />
		</g>
		<g stroke={INK} stroke-width=".35">
			<rect x="-1" y="9.4" width="122" height="1.8" fill="#8E8774" />
			<rect x="0" y="11.2" width="120" height="3.2" fill="#CFC6AE" />
			{#each Array.from({ length: 20 }, (_, i) => 3 + i * 6) as x (x)}<rect {x} y="11.2" width="1.8" height="2.4" fill="#A79F88" />{/each}
			<rect x="0" y="14.4" width="120" height="1.6" fill="#B9B09A" />
		</g>
		<path d="M0 15.2H120" stroke="#8E8774" stroke-width=".25" />
	{:else if art === 'loft'}
		<!-- The loft: a brick parapet over a corbelled cornice, a wooden tank on its stand, a chimney. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="94" y="5.6" width="5.6" height="7" fill="#9A4E36" />
			<rect x="93.2" y="4.8" width="7.2" height="1.2" fill="#5E3C28" />
			<path d="M35 11V5.2M45 11V5.2M35 8.4 45 6M45 8.4 35 6" stroke="#3B4246" stroke-width=".4" fill="none" />
			<rect x="33.6" y="4.4" width="12.8" height=".9" fill="#3B4246" />
			<rect x="34.2" y="-1.6" width="11.6" height="6" fill="#A8854F" />
			<path d="M34.2.4H45.8M34.2 2.6H45.8" stroke="#3B4246" stroke-width=".3" />
			<path d="M33.6-1.6 40-3.4 46.4-1.6Z" fill="#4A4F55" />
			<rect x="0" y="11" width="120" height="5" fill="#9A4E36" />
			<rect x="-1" y="10.2" width="122" height="1.2" fill="#C9BFAD" />
		</g>
		<path d="M0 12.8H120M0 14.4H120" stroke="#76392C" stroke-width=".25" />
		{#each Array.from({ length: 24 }, (_, i) => 1 + i * 5) as x (x)}<rect x={x} y="14.6" width="2.6" height="1.4" fill="#76392C" />{/each}
	{:else if art === 'walkup'}
		<!-- The walk-up's pressed-metal cornice on its brackets, chimney pots, the stair bulkhead behind. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="66" y="7.4" width="13" height="4.4" fill="#6E6A62" />
			<rect x="65.4" y="6.8" width="14.2" height=".9" fill="#3B4246" />
			<rect x="24" y="6.4" width="6" height="5.4" fill="#8A3F30" />
			<rect x="24.6" y="5" width="1.6" height="1.6" fill="#B06A4E" />
			<rect x="27.6" y="5" width="1.6" height="1.6" fill="#B06A4E" />
			<rect x="-1" y="11.4" width="122" height="1.4" fill="#5B605C" />
			<rect x="0" y="12.8" width="120" height="2.2" fill="#7C817B" />
			{#each Array.from({ length: 11 }, (_, i) => 4 + i * 11) as x (x)}<path d="M{x} 12.8h2.4v3l-1.2.4-1.2-1.2Z" fill="#5B605C" />{/each}
			<rect x="0" y="15" width="120" height="1" fill="#8A3F30" />
		</g>
		<path d="M0 14H120" stroke="#5B605C" stroke-width=".2" stroke-dasharray=".6 .9" />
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
