<script lang="ts" module>
	// Things that stand in more than one room, or in a room both before and after its showpiece. Coordinates are a
	// room's own (RoomArt.svelte): x from the middle, the floor at y 32.
	import Folk from './Folk.svelte';

	const INK = '#263238';
	const spokes = [0, 60, 120].map((a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)]);
	const hand = (cx: number, cy: number, r: number, turn: number) =>
		`M${cx} ${cy}L${(cx + Math.sin(turn * 2 * Math.PI) * r).toFixed(2)} ${(cy - Math.cos(turn * 2 * Math.PI) * r).toFixed(2)}`;

	export { wheel, wagon, van, handcart, horse, sash, crate, pendant, frame, clock, sounder, jacks, lamp, hung, ice, can, flowers, trunk, trolley, locker, bucket, firemark };
</script>

{#snippet wheel(cx: number, cy: number, r: number, wood = '#8A5A3C')}
	<!-- A spoked wheel: iron tyre, wooden felloe, six spokes, the hub. -->
	<circle {cx} {cy} r={r - 0.35} fill="none" stroke={wood} stroke-width=".7" />
	{#each spokes as [c, s], i (i)}
		<path d="M{cx - c * (r - 0.6)} {cy - s * (r - 0.6)}L{cx + c * (r - 0.6)} {cy + s * (r - 0.6)}" stroke={wood} stroke-width=".45" />
	{/each}
	<circle {cx} {cy} {r} fill="none" stroke={INK} stroke-width=".45" />
	<circle {cx} {cy} r=".95" fill={wood === '#8A5A3C' ? '#3B4246' : '#D9B66A'} stroke={INK} stroke-width=".25" />
{/snippet}

{#snippet wagon(x: number, driver = false, shaft = true, gilt = false, roll = false)}
	<!-- An express wagon side-on, facing right: box body on its bed, the driver's seat up front, the shaft. -->
	{#if shaft}<path d="M{x + 14} 24.6l2.6 3.2" stroke="#5E3C28" stroke-width=".7" stroke-linecap="round" />{/if}
	{#if driver}<Folk who="carter" x={x + 11.2} foot={16.4} size={0.72} pose="sit" act="mv-breathe" />{/if}
	<g stroke={INK} stroke-width=".35">
		<rect x={x + 0.6} y="15" width="12.4" height="8.6" fill={gilt ? '#8E2F2A' : '#2E4A3A'} />
		<rect x={x + 2} y="16.4" width="9.6" height="5.8" fill="none" stroke="#D9B66A" stroke-width={gilt ? 0.5 : 0.3} />
		<path d="M{x + 3.2} 18.6h7.2M{x + 3.2} 20h5" stroke="#D9B66A" stroke-width=".5" />
		<rect x={x + 0.2} y="14.2" width="13.2" height="0.9" fill="#D9B66A" />
		<rect {x} y="23.6" width="14.6" height="1.1" fill="#5E3C28" />
		<!-- The driver's box: seat raised over the front, a back rail behind it, the footboard below. -->
		<rect x={x + 9.6} y="12.4" width="4.4" height="1.8" fill="#5E3C28" />
		<path d="M{x + 9.6} 12.4v-2.6h1" fill="none" stroke="#5E3C28" stroke-width=".6" />
		<path d="M{x + 13} 18.4l2.8-0.8v-1.6" fill="none" stroke="#5E3C28" stroke-width=".55" />
	</g>
	<g class={roll ? 'mv-roll' : undefined}>{@render wheel(x + 3.5, 28.1, 3.9, gilt ? '#D49A2A' : undefined)}</g>
	<g class={roll ? 'mv-roll' : undefined}>{@render wheel(x + 11.9, 29, 3, gilt ? '#D49A2A' : undefined)}</g>
{/snippet}

{#snippet van(x: number, driver = false, roll = false)}
	<!-- A motor van of about 1910: the wagon's green body, an open cab under the same roof, a red bonnet, brass lamps. -->
	<g stroke={INK} stroke-width=".35" stroke-linejoin="round">
		<rect {x} y="12.6" width="13.4" height="11.8" fill="#2E4A3A" />
		<rect x={x + 1.4} y="14.4" width="10.6" height="7.4" fill="none" stroke="#D9B66A" stroke-width=".4" />
		<path d="M{x + 3} 17h7.4M{x + 3} 19.2h5" stroke="#D9B66A" stroke-width=".6" />
		<rect x={x + 13.4} y="20.6" width="3" height="2.2" fill="#5E3C28" />
	</g>
	{#if driver}<Folk who="chauffeur" x={x + 14.8} foot={27} size={0.76} pose="sit" act="mv-breathe" />{/if}
	<g stroke={INK} stroke-width=".35" stroke-linejoin="round">
		<path d="M{x + 13.4} 24.6v-2h4.4v-2.9l1.1-.9 3.6.7v5.1Z" fill="#8E2F2A" />
		<path d="M{x + 18} 19.6l-1.5-3.4" stroke="#3B4246" stroke-width=".6" />
		<path d="M{x + 17.9} 19.8V12.4" stroke="#D9B66A" stroke-width=".6" />
		<rect x={x - 0.6} y="11.2" width="19.6" height="1.4" fill="#D9B66A" />
		<rect x={x + 22.2} y="18.6" width="1" height="5.6" fill="#D9B66A" />
		<circle cx={x + 21.6} cy="17.8" r="1.15" fill="#F2D88E" />
		<rect x={x - 0.4} y="24.4" width="23.6" height="1.2" fill="#5E3C28" />
	</g>
	<g class={roll ? 'mv-roll' : undefined}>{@render wheel(x + 4, 28.4, 3.6, '#B0453A')}</g>
	<g class={roll ? 'mv-roll' : undefined}>{@render wheel(x + 19, 28.4, 3.6, '#B0453A')}</g>
{/snippet}

{#snippet handcart(x: number)}
	<g stroke={INK} stroke-width=".35">
		<path d="M{x + 12} 25.6l5.4-3" stroke="#5E3C28" stroke-width=".9" stroke-linecap="round" />
		<rect {x} y="25" width="13" height="1.3" fill="#8A5A3C" />
		<path d="M{x + 1.4} 26.4v4.6" stroke="#5E3C28" stroke-width=".8" />
	</g>
	{@render crate(x + 1.4, 18.6, 7, 6.4)}
	{@render wheel(x + 7, 28.8, 3.1)}
{/snippet}

{#snippet horse(x: number, coat = '#6B4A3B', dark = '#46302A', parade = false)}
	<!-- A draught horse facing right, 20 long; dressed for parade it has a plume, a gilt collar and a cloth. -->
	<g transform={parade ? `translate(${x} 0)` : `translate(${x} 3.2) scale(.9)`} stroke={INK} stroke-width=".35" stroke-linejoin="round">
		<path d="M12 21.6l1.9 4-.5 5.6h1.5l.7-6-1-4ZM4.6 21.6l1.6 3.4-.3 2.4.4 3.8h1.5l-.3-3.8.3-3-1.2-3Z" fill={dark} />
		<path class="mv-swish" d="M1 18.4C-1.6 19-2 23.4-1.2 27 .2 25.4 1.2 22.6 1.6 20Z" fill={dark} />
		<path
			d="M.7 19.6C.8 17.4 2.6 16.6 4.6 16.8c2 .5 3.6.5 5.2-.2 1.4-1.4 2-3.6 3.2-5.6.5-1 1.2-1.7 2-2l.3-1.5.8 1.3c1 .7 2.1 2.4 2.9 3.8.3.8-.4 1.5-1.3 1.3l-1.8-.6c-.7 1-1 2.8-1.2 4.7-.1 1.6-.6 3-1.4 4l-.1 4.2.2 5H11.6l-.3-4.8-.5-3.4c-2.2.7-4.4.5-6.2-.2l-.4 2.2-1 2.4.4 3.8H2l-.4-4.2.3-2.2-1-2.4c-.4-1.2-.4-1.9-.2-2.7Z"
			fill={coat}
		/>
		<path d="M14.8 9.1c-1.4.4-2.2 1.6-2.9 3-.6 1.4-1.2 2.8-2.2 4.3l1.6-.2c.8-1 1.4-2.4 1.9-3.8.4-1.2.9-2.2 1.6-3.3Z" fill={dark} />
		<path d="M2 31.2h1.7l.3.8H1.7ZM11.6 31.2h1.7l.4.8h-2.3Z" fill={INK} />
		<circle cx="16.3" cy="11" r=".3" fill={INK} stroke="none" />
		{#if parade}
			<path d="M2.6 17c2.2.2 4.8.5 6.8-.1l.5 5.2H2.2Z" fill="#8E2F2A" />
			<path d="M2.2 21.4h7.7v1H2.1Z" fill="#D9B66A" />
			<path d="M10.4 16.2c1.4 1.8 2.6 3.4 4 4.4" fill="none" stroke="#D9B66A" stroke-width="1.1" />
			<path d="M15.2 9.6l1.8 3.7M16.8 13.3 10.6 17" fill="none" stroke="#D9B66A" stroke-width=".5" />
			<path d="M15.4 8C13.2 7.2 12.1 5.4 12.5 4.1c.9-.4 1.5 0 1.8.6C14.2 3.2 14.7 2.4 15.4 2.4s1.2.8 1.1 2.3c.3-.6.9-1 1.8-.6C18.7 5.4 17.6 7.2 15.4 8Z" fill="#B0453A" />
			<path d="M15.4 7.4V3.8M15.2 7.2 13.4 5M15.6 7.2 17.4 5" stroke="#F7F3E6" stroke-width=".3" />
			<rect x="14.8" y="7.6" width="1.4" height=".9" fill="#D9B66A" />
		{:else}
			<path d="M10.4 16.2c1.4 1.8 2.6 3.4 4 4.4" fill="none" stroke="#3A2A22" stroke-width=".9" />
			<path d="M15.2 9.6l1.8 3.7M16.8 13.3 10.6 17" fill="none" stroke="#3A2A22" stroke-width=".4" />
		{/if}
	</g>
{/snippet}

{#snippet sash(x: number, y: number, ny: boolean)}
	{#if ny}
		<!-- New York's back windows: arched heads, a fanlight over two panes. -->
		<g stroke={INK} stroke-width=".35">
			<path d="M{x} {y + 11}V{y + 5.5}a5.5 5.5 0 0 1 11 0V{y + 11}Z" fill="#F3F4EC" />
			<path class="g" d="M{x + 1} {y + 5.5}a4.5 4.5 0 0 1 9 0Z" stroke="none" />
			<rect class="g" x={x + 1} y={y + 6.3} width="4" height="3.9" stroke="none" />
			<rect class="g" x={x + 6} y={y + 6.3} width="4" height="3.9" stroke="none" />
			<path d="M{x + 5.5} {y + 1}V{y + 5.5}" stroke="#F3F4EC" stroke-width=".6" />
			<path d="M{x + 1.6} {y + 8.6} {x + 3.6} {y + 6.8}M{x + 6.6} {y + 8.6} {x + 8.6} {y + 6.8}" stroke="#E6EEEC" stroke-width=".5" />
			<path d="M{x - 0.6} {y + 5.5}a6.1 6.1 0 0 1 12.2 0" fill="none" stroke="#8E8774" stroke-width=".7" />
			<rect x={x - 1} y={y + 11} width="13" height="1" fill="#C9BFAD" />
		</g>
	{:else}
		<g stroke={INK} stroke-width=".35">
			<rect {x} {y} width="11" height="11" fill="#F3F4EC" />
			<rect class="g" x={x + 1} y={y + 1} width="4" height="4" stroke="none" />
			<rect class="g" x={x + 6} y={y + 1} width="4" height="4" stroke="none" />
			<rect class="g" x={x + 1} y={y + 6} width="4" height="4" stroke="none" />
			<rect class="g" x={x + 6} y={y + 6} width="4" height="4" stroke="none" />
			<path d="M{x + 1.6} {y + 3.6} {x + 3.6} {y + 1.6}M{x + 6.6} {y + 3.6} {x + 8.6} {y + 1.6}" stroke="#E6EEEC" stroke-width=".5" />
			<rect x={x - 1} y={y + 11} width="13" height="1" fill="#F3F4EC" />
		</g>
	{/if}
{/snippet}

{#snippet crate(x: number, y: number, w: number, h: number, held = false)}
	<g stroke={INK} stroke-width=".3">
		<rect {x} {y} width={w} height={h} fill="#D2AE74" />
		<path d="M{x + 0.8} {y + h - 0.8} {x + w - 0.8} {y + 0.8}" stroke="#9C7A46" stroke-width=".6" />
		<rect x={x + 0.6} y={y + 0.6} width={w - 1.2} height={h - 1.2} fill="none" stroke="#9C7A46" stroke-width=".4" />
		{#if held}<rect {x} y={y + h / 2 - 0.9} width={w} height="1.8" fill="#8E2F2A" stroke="none" />{/if}
	</g>
{/snippet}

{#snippet pendant(x: number)}
	<!-- A ceiling lamp; at dusk its glow. -->
	<g>
		<circle class="glow" cx={x} cy="7.5" r="7" fill="#E8C97A" opacity=".28" />
		<path d="M{x} 0V5" stroke={INK} stroke-width=".3" />
		<path d="M{x - 2.4} 7.6 {x - 1.4} 5h2.8l1 2.6Z" fill="#2E4A3A" stroke={INK} stroke-width=".3" />
		<rect class="lg" x={x - 1} y="7.6" width="2" height=".8" />
	</g>
{/snippet}

{#snippet frame(x: number, y: number, w: number, h: number)}
	<g stroke={INK} stroke-width=".3">
		<rect {x} {y} width={w} height={h} fill="#D9B66A" />
		<rect x={x + 0.8} y={y + 0.8} width={w - 1.6} height={h - 1.6} fill="#F7F3E6" />
	</g>
{/snippet}

{#snippet clock(cx: number, cy: number, r: number, h: number, m: number, rim = '#8A5A3C')}
	<g stroke={INK} stroke-width=".3">
		<circle {cx} {cy} {r} fill={rim} />
		<circle {cx} {cy} r={r * 0.75} fill="#F7F3E6" />
		<path d="{hand(cx, cy, r * 0.42, (h + m / 60) / 12)}{hand(cx, cy, r * 0.62, m / 60)}" stroke-width={Math.min(0.6, r * 0.12)} stroke-linecap="round" />
	</g>
{/snippet}

{#snippet sounder(x: number)}
	<!-- A telegraph sounder on a desk at y 21. -->
	<g stroke={INK} stroke-width=".3">
		<rect {x} y="19" width="3.6" height="2" fill="#8A5A3C" />
		<rect x={x + 0.5} y="17" width="1.1" height="2" fill="#D9B66A" />
		<rect x={x + 2} y="17" width="1.1" height="2" fill="#D9B66A" />
		<rect x={x + 0.2} y="16.4" width="3.2" height=".7" fill="#3B4246" />
	</g>
{/snippet}

{#snippet jacks(x: number, y: number, rows: number, cols: number, cords = false)}
	<!-- An annunciator board: a brass drop for each line, one in five down; the cords once it is big. -->
	<g stroke={INK} stroke-width=".25">
		<rect x={x - 0.5} y={y - 0.7} width={cols * 2.4 + 2.4} height=".9" fill="#8A5A3C" />
		<rect {x} {y} width={cols * 2.4 + 1.4} height={rows * 2.4 + 1.4} fill="#5E3C28" />
		{#each Array.from({ length: rows * cols }, (_, i) => i) as i (i)}
			<circle cx={x + 1.9 + (i % cols) * 2.4} cy={y + 1.9 + Math.floor(i / cols) * 2.4} r=".8" fill={i % 5 === 1 ? '#F7F3E6' : '#D9B66A'} />
		{/each}
		{#if cords}
			<path d="M{x + 1.9} {y + 1.9}q2.4 6.4 7.2 2.4M{x + 4.3} {y + 1.9}Q{x + 1.2 * cols} {y + 10.6} {x + 2.4 * cols - 0.5} {y + 4.3}" stroke="#B0453A" stroke-width=".6" fill="none" />
		{/if}
	</g>
{/snippet}

{#snippet lamp(x: number, lit: boolean)}
	<!-- The green desk lamp: lit while the wire is busy. -->
	<g stroke={INK} stroke-width=".3">
		{#if lit}<circle cx={x} cy="18" r="5" fill="#E8C97A" opacity=".45" stroke="none" />{/if}
		<path d="M{x} 21v-3.6" stroke="#D9B66A" stroke-width=".7" />
		<path d="M{x - 2.4} 18l.7-2h3.4l.7 2Z" fill="#2E4A3A" />
		<rect x={x - 1.4} y="18" width="2.8" height=".6" fill={lit ? '#F2D88E' : '#5E6B5F'} stroke="none" />
	</g>
{/snippet}

{#snippet hung(x: number, y: number)}
	<!-- A fish on a hook, head down. -->
	<g stroke={INK} stroke-width=".3">
		<path d="M{x} {y}v1.6" stroke="#3B4246" stroke-width=".5" />
		<path d="M{x - 1.5} {y + 1.4}l1.5 1 1.5-1-.7 2.2c1 2 .8 4.4-.8 6.4-1.6-2-1.8-4.4-.8-6.4Z" fill="#8C9AA2" />
		<circle cx={x - 0.3} cy={y + 8.2} r=".25" fill={INK} stroke="none" />
	</g>
{/snippet}

{#snippet ice(x: number, y: number)}
	<g stroke={INK} stroke-width=".3">
		<rect {x} {y} width="4" height="3.7" fill="#DDEBEE" />
		<path d="M{x + 0.8} {y + 2.5}l1.6-1.6" stroke="#FFFFFF" stroke-width=".5" />
	</g>
{/snippet}

{#snippet can(x: number)}
	<g stroke={INK} stroke-width=".3">
		<path d="M{x} 32v-6.4l1-1.4v-1.4h2.4v1.4l1 1.4V32Z" fill="#AEB8B8" />
		<rect x={x + 0.6} y="22" width="3.2" height="1" fill="#D9B66A" />
		<path d="M{x} 27.4h4.4" stroke="#8C9AA2" />
	</g>
{/snippet}

{#snippet flowers(x: number, y = 32)}
	<g transform="translate({x} {y - 32})" stroke={INK} stroke-width=".3">
		<path d="M.4 27l-.8-4M2.4 27v-4.6M4.4 27l.8-3.8" stroke="#2E4A3A" stroke-width=".6" />
		<path d="M-.1 32l-.7-5h6.2l-.7 5Z" fill="#3B4246" />
		<circle cx="-.5" cy="22.6" r="1.3" fill="#B0453A" />
		<circle cx="2.4" cy="21.6" r="1.3" fill="#D49A2A" />
		<circle cx="5.3" cy="22.6" r="1.3" fill="#B0453A" />
	</g>
{/snippet}

{#snippet trunk(x: number, y: number, w: number, h: number, c = '#6B4A3B')}
	<g stroke={INK} stroke-width=".3">
		<rect {x} {y} width={w} height={h} rx=".6" fill={c} />
		<path d="M{x + w * 0.24} {y}v{h}M{x + w * 0.76} {y}v{h}" stroke="#C9A46E" stroke-width=".7" />
		<rect x={x + w / 2 - 0.6} y={y + h * 0.3} width="1.2" height="1.2" fill="#D9B66A" />
	</g>
{/snippet}

{#snippet trolley(x: number)}
	<g stroke={INK} stroke-width=".3">
		<rect {x} y="27.8" width="11.4" height="1.2" fill="#8A5A3C" />
		<circle cx={x + 2.4} cy="30.4" r="1.6" fill="#3B4246" />
		<circle cx={x + 9} cy="30.4" r="1.6" fill="#3B4246" />
	</g>
{/snippet}

{#snippet locker(x: number, y: number, w: number)}
	<!-- A porter's oak locker: a brass number and the louvres. -->
	<g stroke={INK} stroke-width=".3">
		<rect {x} {y} width={w} height={31 - y} fill="#A8774F" />
		<rect x={x + 0.6} y={y + 0.9} width={w - 1.2} height={29 - y} fill="#C08C5E" stroke="#8A5A3C" />
		<rect x={x + w / 2 - 0.8} y={y + 2} width="1.6" height="1.4" fill="#D9B66A" />
		<path d="M{x + 1.1} {y + 5}h{w - 2.2}M{x + 1.1} {y + 6.2}h{w - 2.2}" stroke="#8A5A3C" stroke-width=".4" />
	</g>
{/snippet}

{#snippet bucket(x: number, y: number)}
	<g stroke={INK} stroke-width=".3">
		<path d="M{x - 1.6} {y + 1.6}Q{x} {y - 1.8} {x + 1.6} {y + 1.6}" fill="none" stroke-width=".4" />
		<path d="M{x - 1.9} {y + 1.6}h3.8l-.6 3.8h-2.6Z" fill="#B0453A" />
		<path d="M{x - 1.7} {y + 2.8}h3.4" stroke="#F7F3E6" stroke-width=".5" />
	</g>
{/snippet}

{#snippet firemark(x: number, y: number)}
	<!-- The insurer's gilt plaque, as fixed to insured houses: a shield with a sun on it. -->
	<g stroke={INK} stroke-width=".35" stroke-linejoin="round">
		<path d="M{x} {y}l1.4 1h2.8v4.4c0 2.2-1.8 3.6-4.2 4.8-2.4-1.2-4.2-2.6-4.2-4.8V{y + 1}h2.8Z" fill="#D9B66A" />
		<path d="M{x} {y + 1.6}h2.9v3.6c0 1.4-1.2 2.4-2.9 3.3-1.7-.9-2.9-1.9-2.9-3.3v-3.6Z" fill="#8E2F2A" stroke="none" />
		<path d="M{x} {y + 2.4}v5M{x - 2.3} {y + 4.6}h4.6M{x - 1.6} {y + 3}l3.2 3.2M{x + 1.6} {y + 3}l-3.2 3.2" stroke="#F2D88E" stroke-width=".4" />
		<circle cx={x} cy={y + 4.6} r="1.1" fill="#F2D88E" stroke="none" />
	</g>
{/snippet}
