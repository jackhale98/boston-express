<script lang="ts" module>
	import type { Art } from '#lib/game/hq/frames.ts';
	/** Each front's height in its own units (all are 60 wide), so two can be shown side by side to scale. */
	export const FRONT_HEIGHT: Record<Art, number> = { rented: 50, small: 74, hq: 104, walkup: 92, loft: 86, castiron: 124 };
</script>

<script lang="ts">
	// A building's closed front, in the house style. Boston: the rented shop with rooms over it, a small brick
	// building of three floors, or a Back Bay brownstone with a bow front and a slate mansard. New York: a tenement
	// walk-up with its fire escape over a shop, a brick loft with arched windows and a tank on the roof, or a
	// cast-iron front of five floors under its water tower. Drawn for moving day and, paler, for the neighbours
	// along the street on a wide screen. Its foot is the pavement line.
	let { kind, dusk = false, lit = 0 }: { kind: Art; dusk?: boolean; lit?: number } = $props();
	const INK = '#263238';
	const H = $derived(FRONT_HEIGHT[kind]);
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

{#snippet arch(x: number, y: number, w: number, h: number, i: number, frame = '#F3F4EC')}
	<!-- An arched window: a round head over two sashes. -->
	<g stroke={INK} stroke-width=".35">
		<path d="M{x} {y + h}V{y + w / 2}a{w / 2} {w / 2} 0 0 1 {w} 0V{y + h}Z" fill={frame} />
		<path class={glows(i) ? 'lit' : 'g'} d="M{x + 0.7} {y + h / 2}V{y + w / 2}a{w / 2 - 0.7} {w / 2 - 0.7} 0 0 1 {w - 1.4} 0V{y + h / 2}Z" stroke="none" />
		<rect class={glows(i) ? 'lit' : 'g'} x={x + 0.7} y={y + h / 2 + 0.6} width={w - 1.4} height={h / 2 - 1.3} stroke="none" />
		<rect x={x - 0.6} y={y + h} width={w + 1.2} height=".9" fill="#C9BFAD" />
	</g>
{/snippet}

{#snippet sq(x: number, y: number, w: number, h: number, i: number)}
	<!-- A tenement window: a stone lintel, two sashes, a sill. -->
	<g stroke={INK} stroke-width=".35">
		<rect x={x - 0.8} y={y - 1.6} width={w + 1.6} height="1.6" fill="#C9BFAD" />
		<rect {x} {y} width={w} height={h} fill="#F3F4EC" />
		<rect class={glows(i) ? 'lit' : 'g'} x={x + 0.6} y={y + 0.6} width={w - 1.2} height={h / 2 - 0.9} stroke="none" />
		<rect class={glows(i) ? 'lit' : 'g'} x={x + 0.6} y={y + h / 2 + 0.3} width={w - 1.2} height={h / 2 - 0.9} stroke="none" />
		<rect x={x - 0.6} y={y + h} width={w + 1.2} height=".9" fill="#C9BFAD" />
	</g>
{/snippet}

{#snippet tower(x: number, y: number, w: number)}
	<!-- A water tower: the tank's staves and hoops, its cone, the stand. -->
	<g stroke={INK} stroke-width=".35">
		<path d="M{x + 1.4} {y + 10 + w * 0.7}V{y + 10}M{x + w - 1.4} {y + 10 + w * 0.7}V{y + 10}M{x + 1.4} {y + 10 + w * 0.35}H{x + w - 1.4}" stroke="#3B4246" stroke-width=".5" fill="none" />
		<path d="M{x + 1.4} {y + 10}L{x + w - 1.4} {y + 10 + w * 0.35}M{x + w - 1.4} {y + 10}L{x + 1.4} {y + 10 + w * 0.35}" stroke="#3B4246" stroke-width=".3" fill="none" />
		<rect {x} y={y + 3} width={w} height="7" fill="#9C7A55" />
		<path d="M{x} {y + 5.2}H{x + w}M{x} {y + 7.8}H{x + w}" stroke="#3B4246" stroke-width=".35" />
		<path d="M{x - 0.4} {y + 3}L{x + w / 2} {y}L{x + w + 0.4} {y + 3}Z" fill="#4A4F55" />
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
	{:else if kind === 'walkup'}
		<!-- A tenement walk-up: four storeys of brick under a pressed-metal cornice, the fire escape down its middle,
		     a shop at the foot with the tenement's own door beside it. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="2" y="6" width="56" height="64" fill="#8A3F30" />
			<rect x="0" y="2" width="60" height="1.8" fill="#5B605C" />
			<rect x="1" y="3.8" width="58" height="2.6" fill="#7C817B" />
			{#each [2.5, 15, 28.5, 42, 54.5] as x (x)}<path d="M{x} 6.4h2.6v2.6l-1.3.5-1.3-1.2Z" fill="#5B605C" />{/each}
		</g>
		<path d="M2 12H58M2 18H58M2 24H58M2 30H58M2 36H58M2 42H58M2 48H58M2 54H58M2 60H58M2 66H58" stroke="#733226" stroke-width=".25" />
		{#each [10, 26, 42, 58] as y, f (y)}
			{#each [6, 18.5, 33, 45.5] as x, k (x)}{@render sq(x, y, 8, 10, f * 4 + k)}{/each}
		{/each}
		<!-- The fire escape: a balcony at each floor, a stair between, the drop ladder at the foot. -->
		<g stroke={INK} stroke-width=".3" fill="none">
			{#each [21, 37, 53] as y (y)}
				<rect x="16" y={y} width="28" height=".8" fill="#2F3437" />
				<path d="M16 {y}v-4.2H44V{y}M19 {y}v-4.2M22 {y}v-4.2M25 {y}v-4.2M28 {y}v-4.2M31 {y}v-4.2M34 {y}v-4.2M37 {y}v-4.2M40 {y}v-4.2" stroke="#2F3437" stroke-width=".25" />
			{/each}
			<path d="M38.6 37 25 21.8M38.6 53 25 37.8" stroke="#2F3437" stroke-width=".7" />
			<path d="M40 53.8V67M42.4 53.8V67M40 56.5h2.4M40 59.5h2.4M40 62.5h2.4M40 65.5h2.4" stroke="#2F3437" stroke-width=".35" />
		</g>
		<!-- The shopfront: an iron lintel, a sign in cream on oxblood, the window, the hall door with its transom. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="0" y="69.4" width="60" height="1.8" fill="#3B4246" />
			<rect x="2" y="71.2" width="34" height="4" fill="#6E2420" />
			<path d="M6 73.2H32" stroke="#F1E6C8" stroke-width=".5" />
			<rect x="2" y="75.2" width="34" height="16.8" fill="#3B4246" />
			<rect x="4" y="76.4" width="30" height="12.6" fill="#F3F4EC" />
			<rect class={glows(3) ? 'lit' : 'g'} x="4.8" y="77.2" width="28.4" height="11" stroke="none" />
			<path d="M14 77.2v11M24 77.2v11" stroke="#F3F4EC" stroke-width=".7" />
			<rect x="36" y="71.2" width="22" height="20.8" fill="#8A3F30" />
			<rect x="41" y="73.6" width="10" height="3" fill="#F3F4EC" />
			<rect class={glows(5) ? 'lit' : 'g'} x="41.6" y="74.1" width="8.8" height="2" stroke="none" />
			<rect x="41" y="76.6" width="10" height="13.4" fill="#5A3A2A" />
			<path d="M40 90h12v2H40Z" fill="#9C9A92" />
			<path d="M38.5 92v-1.2h15V92Z" fill="#B5B2A8" />
		</g>
	{:else if kind === 'loft'}
		<!-- A brick loft: a tank on the roof, a corbelled cornice, two floors of segmental-arched windows with the
		     loading doors and the hoist beam up the middle, an iron storefront at the street. -->
		{@render tower(31, 0.5, 10)}
		<g stroke={INK} stroke-width=".35">
			<rect x="2" y="15" width="56" height="49" fill="#9A4E36" />
			<rect x="0" y="12.6" width="60" height="1.6" fill="#C9BFAD" />
			<rect x="1" y="14.2" width="58" height="2" fill="#8A4430" />
		</g>
		{#each Array.from({ length: 14 }, (_, i) => 2.4 + i * 4) as x (x)}<rect x={x} y="16.2" width="2" height="1.2" fill="#76392C" />{/each}
		<path d="M2 22H58M2 28H58M2 34H58M2 40H58M2 46H58M2 52H58M2 58H58" stroke="#7E3B2B" stroke-width=".25" />
		{#each [21, 42] as y, f (y)}
			{#each [6, 44] as x, k (x)}
				<g stroke={INK} stroke-width=".35">
					<path d="M{x - 0.8} {y + 2}Q{x + 5} {y - 2.2} {x + 10.8} {y + 2}V{y + 0.6}Q{x + 5} {y - 3.6} {x - 0.8} {y + 0.6}Z" fill="#C9BFAD" />
				</g>
				{@render win(x, y + 1, 10, 15, f * 3 + k)}
			{/each}
			<!-- The loading doors. -->
			<g stroke={INK} stroke-width=".35">
				<rect x="25" y={y + 1} width="10" height="16" fill="#5A3A2A" />
				<path d="M30 {y + 1}v16M26 {y + 3}h3M31 {y + 3}h3" stroke="#3A2A22" />
				<rect x="24.4" y={y + 17} width="11.2" height=".9" fill="#C9BFAD" />
			</g>
		{/each}
		<g stroke={INK} stroke-width=".35">
			<rect x="29.4" y="18.4" width="1.2" height="2.6" fill="#3B4246" />
			<rect x="24" y="18" width="12" height="1" fill="#3B4246" />
			<path d="M33 19v4.4" stroke="#3B4246" stroke-width=".3" />
		</g>
		<!-- The storefront: iron columns, two windows, the freight door, a sign painted in cream on oxblood. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="0" y="63.4" width="60" height="2" fill="#3B4246" />
			<rect x="2" y="65.4" width="56" height="20.6" fill="#4A4F55" />
			<rect x="4" y="66.6" width="17" height="15" fill="#F3F4EC" />
			<rect class={glows(7) ? 'lit' : 'g'} x="4.8" y="67.4" width="15.4" height="13.4" stroke="none" />
			<rect x="23" y="66.6" width="17" height="15" fill="#F3F4EC" />
			<rect class={glows(8) ? 'lit' : 'g'} x="23.8" y="67.4" width="15.4" height="13.4" stroke="none" />
			<rect x="43" y="66.6" width="13" height="19.4" fill="#5A3A2A" />
			<path d="M49.5 66.6V86" stroke="#3A2A22" />
			<rect x="10" y="56" width="40" height="4.6" fill="#6E2420" />
			<path d="M14 58.3H46" stroke="#F1E6C8" stroke-width=".5" />
			<rect x="2" y="81.6" width="39" height="4.4" fill="#8E8774" />
		</g>
	{:else if kind === 'castiron'}
		<!-- A cast-iron front: the water tower and a stair bulkhead on the roof, a bracketed cornice, four floors of
		     arched windows between columns, all painted to pass for stone; tall shop windows at the street. -->
		{@render tower(36.5, 2, 15)}
		<g stroke={INK} stroke-width=".35">
			<rect x="8" y="20" width="8" height="6" fill="#8E8774" />
			<rect x="2" y="32" width="56" height="64" fill="#D8CFB6" />
			<rect x="0" y="26" width="60" height="1.8" fill="#8E8774" />
			<rect x="1" y="27.8" width="58" height="3.2" fill="#CFC6AE" />
			{#each Array.from({ length: 10 }, (_, i) => 2 + i * 6) as x (x)}<path d="M{x} 27.8h2.2v2.6l-1.1.8-1.1-.8Z" fill="#A79F88" />{/each}
			<rect x="1.4" y="31" width="57.2" height="1.4" fill="#B9B09A" />
		</g>
		{#each [34, 50, 66, 82] as y, f (y)}
			<rect x="2" y={y + 13.4} width="56" height="1.6" fill="#BDB49C" stroke={INK} stroke-width=".25" />
			{#each [2, 16, 30, 44] as x, k (x)}{@render arch(x + 2.8, y, 8.4, 12.4, f * 4 + k, '#EFE9D8')}{/each}
		{/each}
		{#each [2, 16, 30, 44, 56.4] as x (x)}
			<g stroke={INK} stroke-width=".3">
				<rect x={x === 56.4 ? x : x - 0.2} y="32.4" width="1.6" height="63.6" fill="#C7BDA2" />
				{#each [34, 50, 66, 82] as y (y)}<rect x={x - 0.6} y={y + 0.4} width="2.8" height="1" fill="#A79F88" />{/each}
			</g>
		{/each}
		<!-- The street floor: an oxblood sign band, tall shop windows between iron columns, the door up two steps. -->
		<g stroke={INK} stroke-width=".35">
			<rect x="0" y="96" width="60" height="4" fill="#6E2420" />
			<path d="M4 98H56" stroke="#F1E6C8" stroke-width=".5" />
			<rect x="2" y="100" width="56" height="24" fill="#3B4246" />
			{#each [4, 18, 46] as x, k (x)}
				<rect {x} y="101.4" width="10" height="20" fill="#F3F4EC" />
				<rect class={glows(20 + k) ? 'lit' : 'g'} x={x + 0.7} y="102.1" width="8.6" height="18.6" stroke="none" />
				<path d="M{x + 5} 102.1v18.6" stroke="#F3F4EC" stroke-width=".6" />
			{/each}
			<rect x="32" y="101.4" width="10" height="20" fill="#5A3A2A" />
			<rect x="33.2" y="102.6" width="7.6" height="7" fill="#F3F4EC" />
			<rect class={glows(24) ? 'lit' : 'g'} x="33.8" y="103.2" width="6.4" height="5.8" stroke="none" />
			<path d="M30.4 124v-1.2h13.2V124ZM31.2 122.8v-1.2h11.6v1.2Z" fill="#B5B2A8" />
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
