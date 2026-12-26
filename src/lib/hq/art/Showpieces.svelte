<script lang="ts" module>
	// The fifteen showpieces (hq/showpieces.ts), each drawn as the handsomest thing in its room. RoomArt.svelte makes
	// the space for one by moving or leaving out what it replaces. Coordinates are the room's own: x from the
	// middle, the floor at y 32. They only stand at headquarters, so in bays of two or more, but for the elevator.
	import { clock, crate, horse, trunk, van, wagon } from './Bits.svelte';
	import Folk from './Folk.svelte';

	const INK = '#263238';
	const BRASS = '#D9B66A';
	const steps = (from: number, to: number, by: number) => Array.from({ length: Math.floor((to - from) / by + 1.001) }, (_, i) => +(from + i * by).toFixed(2));
	const around = (n: number, r: number) => Array.from({ length: n }, (_, i) => [Math.sin((i / n) * 2 * Math.PI) * r, -Math.cos((i / n) * 2 * Math.PI) * r]);
	const BOLTS = around(12, 9.2);
	const TICKS = around(12, 4.2);
	const HANDLES = around(6, 3.9);

	export { marble, crane, vault, billiards, conveyor, wireless, paradePair, birdcage, icePlant, railroad, globe, statue, clocks, tubes, piano };
</script>

{#snippet marble(queue: boolean)}
	<!-- A counter of white marble inlaid with green, the clerk behind a brass grille, his wicket open. -->
	<Folk who="clerk" x={13.6} foot={queue ? 36.6 : 34} pose={queue ? 'write' : 'doze'} flip size={1.1} act="mv-breathe" />
	<g transform="translate(5.4 0)">
		{#each [{ c: '#5E3C28', w: 0.95 }, { c: BRASS, w: 0.55 }] as s (s.c)}
			<path d="M.6 22V11M2.3 22V11M4 14.8V11M5.8 13.6V11M7.6 13V11M9.4 13.6V11M11.2 14.8V11M12.9 22V11M14.6 22V11" fill="none" stroke={s.c} stroke-width={s.w} />
		{/each}
		<g stroke={INK} stroke-width=".3">
			<path d="M3.6 22v-4a4 4 0 0 1 8 0v4h-1.1v-4a2.9 2.9 0 0 0-5.8 0v4Z" fill={BRASS} />
			<rect x="-1" y="10" width="17.2" height="1.6" fill={BRASS} />
			<rect x="-1.6" y="9" width="1.6" height="13" fill={BRASS} />
			<rect x="15.2" y="9" width="1.6" height="13" fill={BRASS} />
			<circle class="lg" cx="-.8" cy="7.2" r="1.8" />
			<circle class="lg" cx="16" cy="7.2" r="1.8" />
		</g>
	</g>
	<g stroke={INK} stroke-width=".35">
		<rect x="1.4" y="21.8" width="37" height="2" fill="#F7F3E6" />
		<rect x="2.2" y="23.8" width="35.4" height="7" fill="#E6EEEC" />
		<rect x="1.8" y="30.6" width="36.2" height="1.4" fill="#33403F" />
		{#each [4, 15, 26] as x (x)}
			<rect {x} y="25" width="9" height="4.6" fill="#2E6A4A" />
			<rect x={x + 0.7} y="25.7" width="7.6" height="3.2" fill="none" stroke={BRASS} stroke-width=".4" />
			<path d="M{x + 1.6} 28.4l1.6-1.8 1.4.6 1.8-1.2" fill="none" stroke="#9FB7BA" stroke-width=".3" />
		{/each}
	</g>
	<path d="M4 23.2l3-1 2 .7 4-.9M15 23.3l3-1.1 2.6.8M26 23.2l3.2-1 3 .5" fill="none" stroke="#9FB7BA" stroke-width=".35" />
	<path d="M19 21.8v-.8l.5-1.2 1.3-.7 1.3.7.5 1.2v.8Z" fill={BRASS} stroke={INK} stroke-width=".3" />
{/snippet}

{#snippet crane(H: number, tx: number)}
	<!-- A traveling crane: a riveted girder the width of the dock, its trolley and hook, the driver in his cab. -->
	<!-- At the left end where the dock is widest, clear of the clerk by the door. -->
	{@const left = H >= 36}
	{@const cab = left ? -H + 0.8 : H - 7.6}
	<g stroke={INK} stroke-width=".35">
		<path d="M-400 .4H400" stroke="#3B4246" stroke-width="1" />
		<path d="M{-H} 1.8H{H}V5.6L{H - 3} 6.6H{-H + 3}L{-H} 5.6Z" fill="#8E2F2A" />
		<path d="M{-H} 2.9H{H}M{-H + 2} 5.6H{H - 2}" stroke={BRASS} stroke-width=".5" />
		{#each steps(-H + 1.6, H - 1, 3.2) as x (x)}<circle cx={x} cy="4.2" r=".45" fill={BRASS} stroke="none" />{/each}
		<!-- The trolley, the falls and the block. -->
		<rect x={tx - 3.4} y="4.8" width="6.8" height="2.4" fill={BRASS} />
		<circle cx={tx - 1.9} cy="7.2" r="1" fill="#3B4246" />
		<circle cx={tx + 1.9} cy="7.2" r="1" fill="#3B4246" />
		<path d="M{tx - 0.9} 7.2V10M{tx + 0.9} 7.2V10" stroke="#3B4246" stroke-width=".5" />
		<rect x={tx - 1.5} y="9.6" width="3" height="2" fill="#B0453A" />
		<path d="M{tx} 11.4 {tx - 5} 15M{tx} 11.4 {tx + 5} 15" stroke="#3B4246" stroke-width=".6" />
	</g>
	<!-- What it lifts: a banded case no two men could. -->
	<g stroke={INK} stroke-width=".35">
		<rect x={tx - 6} y="14.8" width="12" height="7.4" fill="#C9A46E" />
		<path d="M{tx - 6} 17.2h12M{tx - 6} 19.8h12" stroke="#9C7A46" stroke-width=".4" />
		<rect x={tx - 4.4} y="14.8" width="1.4" height="7.4" fill="#3B4246" />
		<rect x={tx + 3} y="14.8" width="1.4" height="7.4" fill="#3B4246" />
	</g>
	<!-- The cab. -->
	<g stroke={INK} stroke-width=".35">
		<path d="M{cab + 1} 6.4v2M{cab + 6} 6.4v2" stroke="#3B4246" stroke-width=".8" />
		<rect x={cab} y="8" width="7" height="8.6" fill="#8E2F2A" />
		<rect class="gl" x={cab + 0.8} y="8.9" width="5.4" height="4.6" />
	</g>
	<Folk who="chauffeur" x={cab + (left ? 3.2 : 3.8)} foot={18.2} size={0.42} flip={!left} bust />
	<path d="M{cab} 13.5h7v3.1h-7Z" fill="#8E2F2A" stroke={INK} stroke-width=".35" />
	<path d="M{cab + 1} 14.8h5" stroke={BRASS} stroke-width=".7" />
{/snippet}

{#snippet vault(cx: number)}
	<!-- A walk-in vault: a steel front with a great round door, its bolts, its brass wheel and its hinge. -->
	<g transform="translate({cx} 0)" stroke={INK} stroke-width=".35">
		<rect x="-10.4" y="4.4" width="20.8" height="27.6" fill="#5B6B72" />
		<path d="M-11 4.6 -8 2.4H8L11 4.6Z" fill={BRASS} />
		<path d="M-9.4 6.2H9.4V31" fill="none" stroke="#8C9AA2" stroke-width=".4" />
		<g transform="translate(0 18.6)">
			<circle r="10" fill={BRASS} />
			<circle r="8.6" fill="#AEB8B8" />
			<circle r="7.4" fill="#E6EEEC" />
			<circle r="5.4" fill="#AEB8B8" />
			{#each BOLTS as [x, y], i (i)}<circle cx={x} cy={y} r=".65" fill="#5E3C28" stroke="none" />{/each}
			{#each HANDLES as [x, y], i (i)}
				<path d="M0 0 {x} {y}" stroke={INK} stroke-width="1.3" stroke-linecap="round" />
				<path d="M0 0 {x} {y}" stroke={BRASS} stroke-width=".8" stroke-linecap="round" />
				<circle cx={x} cy={y} r=".75" fill={BRASS} />
			{/each}
			<circle r="2.6" fill="none" stroke={BRASS} stroke-width=".7" />
			<circle r="1.1" fill="#8E2F2A" />
			<!-- The hinge. -->
			<rect x="7.6" y="-4.6" width="3" height="2.4" fill="#3B4246" />
			<rect x="7.6" y="2.2" width="3" height="2.4" fill="#3B4246" />
		</g>
		<rect x="-11" y="30.6" width="22" height="1.4" fill="#3B4246" />
	</g>
{/snippet}

{#snippet rest()}
	<path d="M4.9 9V-4.6" stroke={INK} stroke-width="1" stroke-linecap="round" /><path d="M4.9 9V-4.6" stroke="#E3CB98" stroke-width=".55" stroke-linecap="round" />
{/snippet}
{#snippet billiards(cx: number, k: number)}
	<!-- A billiard table with its row of green shades, and two of the porters at a game. -->
	<g transform="translate({cx} 0)" stroke={INK} stroke-width=".3">
		<path d="M-7 -400V4M7 -400V4" stroke={BRASS} stroke-width=".7" />
		<rect x="-9.4" y="3.6" width="18.8" height="1.1" fill={BRASS} />
		{#each [-6.4, 0, 6.4] as x (x)}
			<path d="M{x - 2.9} 8.8 {x - 1.2} 5.8V4.7h2.4v1.1l1.7 3Z" fill="#2E6A4A" />
			<rect class="lg" x={x - 2} y="8.8" width="4" height=".9" />
		{/each}
	</g>
	<g transform="translate({cx} {32 - 32 * k}) scale({k})">
		<Folk who="strain" x={-9.4} pose="cue" act="mv-breathe" />
		<Folk who="strong" x={9.6} pose="hoist" flip act="mv-breathe" holding={rest} />
		<g stroke={INK} stroke-width=".3">
			<path d="M-10.9 20.2H10.9L12.4 23H-12.4Z" fill="#2E6A4A" />
		</g>
		<circle cx="-3.4" cy="21.6" r=".85" fill="#B0453A" />
		<circle cx="2.4" cy="21.2" r=".85" fill="#F7F3E6" />
		<circle cx="5.2" cy="22" r=".85" fill="#D49A2A" />
		<!-- The cue over the bridge of one hand, its butt in the other, at the white. -->
		<path d="M-13.8 16.4 1.2 20.9" stroke={INK} stroke-width="1" stroke-linecap="round" />
		<path d="M-13.8 16.4 1.2 20.9" stroke="#E3CB98" stroke-width=".55" stroke-linecap="round" />
		<g stroke={INK} stroke-width=".35">
			{#each [-10.6, 0, 10.6] as x (x)}
				<path d="M{x - 1.5} 26.4h3l-.4 1.1c1.1.9.9 2.1-.2 2.9l.5 1.6h-2.8l.5-1.6c-1.1-.8-1.3-2-.2-2.9Z" fill="#8A5A3C" />
			{/each}
			<rect x="-12.2" y="24" width="24.4" height="2.8" fill="#5E3C28" />
			<path d="M-9.2 25.4H-1.6M1.6 25.4H9.2" stroke={BRASS} stroke-width=".5" />
			<rect x="-13" y="22.7" width="26" height="1.5" fill="#8A5A3C" />
			<rect x="-13" y="22.7" width="1.8" height="1.5" fill={BRASS} />
			<rect x="-.9" y="22.7" width="1.8" height="1.5" fill={BRASS} />
			<rect x="11.2" y="22.7" width="1.8" height="1.5" fill={BRASS} />
		</g>
	</g>
{/snippet}

{#snippet conveyor(H: number)}
	<!-- A parcel conveyor under the racks: the belt climbing between two drums, its red driving wheel, parcels riding. -->
	{@const x1 = -H + 5}
	{@const x2 = H - 6}
	{@const y1 = 28}
	{@const y2 = 25}
	{@const at = (x: number) => +(y1 + ((x - x1) / (x2 - x1)) * (y2 - y1)).toFixed(2)}
	{@const tilt = +((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI).toFixed(2)}
	<g stroke={INK} stroke-width=".35">
		{#each steps(x1 + 5, x2 - 3, 8) as x (x)}
			<path d="M{x} {at(x)}V32M{x - 1.4} 32h2.8" stroke="#3B4246" stroke-width="1" />
		{/each}
		<path d="M{x1} {y1 - 2.4} {x2} {y2 - 2.4}V{y2 + 2.4}L{x1} {y1 + 2.4}Z" fill="#8E2F2A" />
		<path d="M{x1} {y1} {x2} {y2}" stroke={BRASS} stroke-width=".7" />
		{#each steps(x1 + 4, x2 - 3, 4) as x (x)}<circle cx={x} cy={at(x)} r=".9" fill={BRASS} />{/each}
		<path d="M{x1} {y1 - 2.7} {x2} {y2 - 2.7}M{x1} {y1 + 2.7} {x2} {y2 + 2.7}" stroke={INK} stroke-width="1" />
		<circle cx={x1} cy={y1} r="3" fill="#3B4246" />
		<circle cx={x1} cy={y1} r="1.7" fill={BRASS} />
		<!-- The driving wheel. -->
		<circle cx={x2} cy={y2 + 1} r="5" fill="#B0453A" />
		<circle cx={x2} cy={y2 + 1} r="3.7" fill="#F7F3E6" />
		{#each [0, 60, 120] as a (a)}<path d="M{x2 - 3.8} {y2 + 1}h7.6" transform="rotate({a} {x2} {y2 + 1})" stroke="#B0453A" stroke-width=".9" />{/each}
		<circle cx={x2} cy={y2 + 1} r="1.4" fill={BRASS} />
		<path d="M{x2 - 3.4} 32 {x2} {y2 + 2} {x2 + 3.4} 32Z" fill="none" stroke="#3B4246" stroke-width="1" />
	</g>
	{#each steps(x1 + 3, x2 - 12, 9) as x, i (x)}
		<g transform="translate({x} {at(x) - 3.2}) rotate({tilt})">
			{#if i % 3 === 1}{@render trunk(0, -4, 5.6, 4, '#3C5670')}{:else}{@render crate(0, i ? -3.6 : -4.6, 5, i ? 3.6 : 4.6)}{/if}
		</g>
	{/each}
{/snippet}

{#snippet wireless(cx: number)}
	<!-- A wireless set on a desk at y 21: the spark coil with its gap, the helix, and the aerial leading out. -->
	<g transform="translate({cx} 0)" stroke={INK} stroke-width=".3">
		<!-- The aerial: a spreader on insulators, its wires brought down to one. -->
		<path d="M-7.6 1.6 7.2 9.6M-3 1.6 7.2 9.6M2 1.6 7.2 9.6M7.2 1.6V9.6M11 1.6 7.2 9.6" stroke="#3B4246" stroke-width=".5" fill="none" />
		<rect x="-9" y=".9" width="20.4" height="1.1" fill="#5E3C28" />
		{#each [-7.6, -3, 2, 7.2] as x (x)}<rect x={x - 0.6} y="1.8" width="1.2" height="1.6" fill="#F7F3E6" />{/each}
		<!-- The helix. -->
		<path d="M4.9 9.6V20M9.5 9.6V20" stroke="#5E3C28" stroke-width=".9" />
		{#each [10.4, 12.2, 14, 15.8, 17.6] as y (y)}
			<ellipse cx="7.2" cy={y} rx="3.4" ry="1" fill="none" stroke={INK} stroke-width="1.1" />
			<ellipse cx="7.2" cy={y} rx="3.4" ry="1" fill="none" stroke="#D49A2A" stroke-width=".65" />
		{/each}
		<path d="M7.2 9.4V8" stroke={BRASS} stroke-width=".8" />
		<!-- The coil. -->
		<rect x="-7.4" y="19.4" width="18.4" height="1.8" fill="#8A5A3C" />
		<rect x="-5.6" y="14.4" width="8" height="4.6" fill="#8E2F2A" />
		<path d="M-4 14.4v4.6M-2.4 14.4v4.6M-.8 14.4v4.6M.8 14.4v4.6" stroke="#5E2E24" stroke-width=".5" />
		<rect x="-6.8" y="13.4" width="1.4" height="6" fill={BRASS} />
		<rect x="2.2" y="13.4" width="1.4" height="6" fill={BRASS} />
		<path d="M-6.1 13.4V9.4H-3.6M2.9 13.4V9.4H.4" fill="none" stroke={INK} stroke-width="1.2" />
		<path d="M-6.1 13.4V9.4H-3.6M2.9 13.4V9.4H.4" fill="none" stroke={BRASS} stroke-width=".7" />
		<circle cx="-1.6" cy="9.4" r="3.6" fill="#DDEBEE" opacity=".75" stroke="none" />
		<path d="M-2.8 9.4 -2 8.2 -1.4 10.2 -.6 9.2" fill="none" stroke="#3C6E96" stroke-width=".7" stroke-linejoin="round" />
		<circle cx="-3.5" cy="9.4" r="1.1" fill={BRASS} />
		<circle cx=".3" cy="9.4" r="1.1" fill={BRASS} />
	</g>
{/snippet}

{#snippet paradePair(H: number, driver: boolean)}
	<!-- A plumed white pair to the company's best wagon; where there is room, the motor van behind it. -->
	{@const x = H >= 27 ? -11 : -17.6}
	{#if H >= 27}<g transform="scale(-1 1)">{@render van(4)}</g>{/if}
	<g transform="translate({H >= 27 ? 2.4 : 1.6} -1)">{@render horse(x + (H >= 27 ? 15 : 14.6), '#D3DAD8', '#8C9AA2', true)}</g>
	{@render horse(x + 14, '#F7F3E6', '#AEB8B8', true)}
	{@render wagon(x, driver, true, true)}
	<path d="M{x + 13.4} 19.4C{x + 18} 22 {x + 22} 20 {x + 27} 18.6" fill="none" stroke="#3A2A22" stroke-width=".5" />
{/snippet}

{#snippet birdcage(loading: boolean, taken = false)}
	<!-- A birdcage elevator in its open shaft: a domed cage of brass bars between green iron columns. -->
	<g stroke={INK} stroke-width=".3">
		<path d="M0 0V3" stroke="#8C7A5A" stroke-width=".7" />
		{#each [-8.7, 7.1] as x (x)}
			<rect {x} y="0" width="1.6" height="32" fill="#2E4A3A" />
			<rect x={x - 0.3} y="12" width="2.2" height="1.2" fill={BRASS} />
			<rect x={x - 0.3} y="26" width="2.2" height="1.2" fill={BRASS} />
		{/each}
		<circle cx="0" cy="3.6" r="1" fill="none" stroke={INK} stroke-width="1" />
		<circle cx="0" cy="3.6" r="1" fill="none" stroke={BRASS} stroke-width=".6" />
		<path d="M-6.4 12.4C-6.4 7.6-3.4 5 0 5S6.4 7.6 6.4 12.4Z" fill="#F7F3E6" />
		<rect x="-6" y="13" width="12" height="13" fill="#F7F3E6" />
	</g>
	{#if loading}
		{@render crate(-3.6, 19.2, 7.2, 6.6)}
	{:else if !taken}
		<path d="M-3.5 25.8v-3.4l1.2-2.2h3.6l1.2 2.2v3.4Z" fill="#CDBF9C" stroke={INK} stroke-width=".3" />
	{/if}
	<!-- The bars stop at an arch over the doorway, so what it carries can be seen. -->
	{#each [{ c: '#7E5F2A', w: 1 }, { c: BRASS, w: 0.6 }] as b (b.c)}
		<path
			d="M-3.8 12.4C-3.8 8-1.6 5.2 0 5.2S3.8 8 3.8 12.4M0 5.2V12.4M-6.4 12.4C-6.4 7.6-3.4 5 0 5S6.4 7.6 6.4 12.4M-5.9 13V26M5.9 13V26M-4.3 13V26M4.3 13V26M-2.2 13V17M0 13V16.4M2.2 13V17M-4.3 19.4C-4.3 15.4 4.3 15.4 4.3 19.4"
			fill="none"
			stroke={b.c}
			stroke-width={b.w}
		/>
	{/each}
	<g fill="none" stroke={BRASS} stroke-width=".6">{#each [-3.25, -1.1, 1.1, 3.25] as x (x)}<circle cx={x} cy="14.8" r=".7" />{/each}</g>
	<g stroke={INK} stroke-width=".3">
		<rect x="-7" y="12" width="14" height="1.5" fill={BRASS} />
		<rect x="-7" y="25.8" width="14" height="2" fill="#8E2F2A" />
		<path d="M-6.4 26.8H6.4" stroke={BRASS} stroke-width=".6" />
		<path d="M-3 27.8C-2 30 2 30 3 27.8Z" fill={BRASS} />
		<rect x="-7.1" y="30.8" width="14.2" height="1.2" fill="#3B4246" />
	</g>
{/snippet}

{#snippet icePlant()}
	<!-- An ice plant: the compressor and its flywheel on an iron bed, under pipes white with frost. -->
	{@const pipe = 'M-3.4 32V5.6A2.2 2.2 0 0 1-1.2 3.4H15A1.9 1.9 0 0 1 15 7.2H2.6A1.9 1.9 0 0 0 2.6 11H400'}
	<path d={pipe} fill="none" stroke={INK} stroke-width="2.3" />
	<path d={pipe} fill="none" stroke="#DDEBEE" stroke-width="1.7" />
	<path d={pipe} transform="translate(-.2 -.35)" fill="none" stroke="#FFFFFF" stroke-width=".6" />
	<path d="M1.4 12l.6 2.2.6-2.2ZM5 12l.7 3 .7-3ZM15 12l.6 2.4.6-2.4ZM6 8.2l.5 1.7.5-1.7ZM11 8.2l.6 1.9.6-1.9Z" fill="#FFFFFF" stroke={INK} stroke-width=".2" />
	<g stroke={INK} stroke-width=".35">
		<rect x="-2" y="28.6" width="19.6" height="3.4" fill="#3B4246" />
		<path d="M-1.4 30.2H17" stroke={BRASS} stroke-width=".5" />
		<path d="M9.8 28.8 11 21.4h1.6l1.2 7.4Z" fill="#2E4A3A" />
		<!-- The flywheel. -->
		<circle cx="11.8" cy="21" r="6.6" fill="none" stroke={INK} stroke-width="2.4" />
		<circle cx="11.8" cy="21" r="6.6" fill="none" stroke="#B0453A" stroke-width="1.7" />
		{#each [15, 75, 135] as a (a)}<path d="M5.8 21h12" transform="rotate({a} 11.8 21)" stroke="#B0453A" stroke-width="1" />{/each}
		<!-- The cylinder, its rod and the crank. -->
		<path d="M3 23.4 10.4 23.4 13 19.4" fill="none" stroke={INK} stroke-width="1.7" stroke-linejoin="round" />
		<path d="M3 23.4 10.4 23.4 13 19.4" fill="none" stroke="#C9D1CF" stroke-width="1.1" stroke-linejoin="round" />
		<circle cx="11.8" cy="21" r="1.6" fill={BRASS} />
		<rect x="-2.4" y="19.8" width="6" height="7" rx="1" fill="#2E6A4A" />
		<rect x="-1.4" y="19.8" width="1.1" height="7" fill={BRASS} />
		<rect x="1.6" y="19.8" width="1.1" height="7" fill={BRASS} />
		<path d="M-1.4 26.8h4v1.8h-4Z" fill="#3B4246" />
		<!-- The gauge. -->
		<path d="M.6 19.8v-1.4" stroke={BRASS} stroke-width=".8" />
		<circle cx=".6" cy="16.6" r="2" fill={BRASS} />
		<circle cx=".6" cy="16.6" r="1.35" fill="#F7F3E6" />
		<path d="M.6 16.6l.9-.8" stroke="#B0453A" stroke-width=".4" />
	</g>
{/snippet}

{#snippet railroad(c: string)}
	<!-- A model railroad on a long table: a train in the line's colour crossing a viaduct for the tunnel. -->
	<g stroke={INK} stroke-width=".3" stroke-linejoin="round">
		<path d="M6.4 24.6C7 17.6 9 12.6 12 12.4c3 0 4.6 5 5.4 12.2Z" fill="#4E7A52" />
		<path d="M10.2 14c1-1.2 2.6-1.4 3.4-.4l-1 1.4-1.2-.4Z" fill="#F7F3E6" />
		<path d="M-17.4 24.6c.6-4 2-6 4-6s3.4 2 4 6Z" fill="#6E9A6A" />
		<!-- The viaduct. -->
		<rect x="-17" y="19.4" width="26" height="1.3" fill="#C9A46E" />
		<path d="M-17 20.7H9V24.6H7.4a1.9 1.9 0 0 0-3.8 0H1.2a1.9 1.9 0 0 0-3.8 0H-5a1.9 1.9 0 0 0-3.8 0h-2.4a1.9 1.9 0 0 0-3.8 0H-17Z" fill="#B9775F" />
		<path d="M7.4 19.4v-3a2.4 2.4 0 0 1 4.8 0v3Z" fill={INK} />
		<path d="M7 19.4v-3a2.8 2.8 0 0 1 5.6 0v3" fill="none" stroke="#E6DCC3" stroke-width=".8" />
	</g>
	<!-- The train. -->
	<g stroke={INK} stroke-width=".3">
		{#each [-16.4, -9.8] as x (x)}
			<rect {x} y="14.4" width="6" height="4" fill={c} />
			<rect x={x - 0.3} y="13.7" width="6.6" height="1" fill="#5E3C28" />
			<path d="M{x + 0.9} 16.3h4.4" stroke="#F7F3E6" stroke-width="1.1" stroke-dasharray="1 .7" />
			<circle cx={x + 1.4} cy="18.6" r=".8" fill="#3B4246" />
			<circle cx={x + 4.6} cy="18.6" r=".8" fill="#3B4246" />
		{/each}
		<path d="M-3.4 18.2V13.4H-.4V15H4.6l.8.8v2.4Z" fill={c} />
		<rect x="-3.8" y="12.8" width="3.8" height=".9" fill={INK} />
		<rect x="-2.6" y="14.4" width="1.4" height="1.4" fill="#F7F3E6" />
		<path d="M3 15V12.6H2.6l.2-.7h1.8l.2.7H4.4V15Z" fill={INK} />
		<path d="M.4 15c0-1 .4-1.4 1-1.4s1 .4 1 1.4Z" fill={BRASS} />
		<circle cx="5.4" cy="16" r=".7" fill="#F2D88E" />
		<path d="M-3.2 17.6H5.2" stroke={BRASS} stroke-width=".5" />
		<path d="M5.4 18l1.2 1.3H5Z" fill={BRASS} />
		{#each [-2.2, 0.4, 2.8] as x (x)}<circle cx={x} cy="18.5" r="1" fill="#8E2F2A" />{/each}
	</g>
	<!-- The table. -->
	<g stroke={INK} stroke-width=".35">
		{#each [-16.4, -1, 14.4] as x (x)}<path d="M{x} 27h2l-.3 1.2c.7.8.5 1.6-.1 2.2l.4 1.6h-2l.4-1.6c-.6-.6-.8-1.4-.1-2.2Z" fill="#8A5A3C" />{/each}
		<rect x="-17.6" y="24.4" width="35.2" height="1.2" fill="#4E7A52" />
		<rect x="-17.8" y="25.4" width="35.6" height="2.2" fill="#5E3C28" />
		<path d="M-17 26.5H17" stroke={BRASS} stroke-width=".6" />
	</g>
	<!-- A little station and its trees. -->
	<g stroke={INK} stroke-width=".25">
		<rect x="12.6" y="21.6" width="4" height="3" fill="#F7F3E6" />
		<path d="M12 21.8l2.6-2 2.6 2Z" fill="#8E2F2A" />
		<path d="M9.4 24.6l1.3-3.6 1.3 3.6ZM-16.6 24.6l1.2-3.4 1.2 3.4Z" fill="#2E4A3A" />
	</g>
{/snippet}

{#snippet globe(cx: number, r: number)}
	<!-- A library globe as tall as a man: a brass meridian, a wooden horizon, a turned stand. -->
	{@const k = +(r / 9).toFixed(3)}
	<g transform="translate({cx} {+(32 - 18.4 * k).toFixed(2)}) scale({k})" stroke={INK} stroke-width=".35">
		<path d="M-10.8 .8h1.7l-.3 6 .9 2-.5 4.6.5 5h-1.8l.2-5-1-4.6.8-2ZM10.8 .8H9.1l.3 6-.9 2 .5 4.6-.5 5h1.8l-.2-5 1-4.6-.8-2Z" fill="#8A5A3C" />
		<path d="M-8.8 14.4C-4 16.4 4 16.4 8.8 14.4v1.8C4 18 -4 18 -8.8 16.2Z" fill="#8A5A3C" />
		<path d="M-1 10.4h2l.6 5.4h-3.2Z" fill={BRASS} />
		<circle r="10.2" fill={BRASS} />
		<circle r="9" fill="#7FA3AD" />
		<g fill="#E3CB98" stroke-width=".25" transform="rotate(12)">
			<path d="M-6.6-5C-4.6-7.6-1.4-8.6 1-8.2l1 1.2-1.6 1.2 2.4.8-1.4 2-2 1.2-.4 2-1.8-1-1.8-1.8-2.4-.8Z" />
			<path d="M-1 .8C1.2.2 3.4 1.8 3.8 3.2 3.4 5.2 2 6.4 1.4 8.4.4 7-1.4 4.2-1 .8Z" />
			<path d="M6-6.2l2 2.4.8 3-.6 3L6.6.8 5.8-1.4l1.2-1.4-1.4-1.4Z" />
			<path d="M3-8.4l2 .8-1 1-1.4-.6Z" fill="#F7F3E6" />
		</g>
		<path d="M-8.4-3.2C-4-1.6 4-1.6 8.4-3.2M-8.4 3.4C-4 5.4 4 5.4 8.4 3.4M0-9C-4.6-5-4.6 5 0 9M0-9C4.6-5 4.6 5 0 9" fill="none" stroke="#F7F3E6" stroke-width=".25" opacity=".8" />
		<path d="M-11.8-.4C-8 3.2 8 3.2 11.8-.4L11.6 1.4C8 5 -8 5 -11.6 1.4Z" fill="#8A5A3C" />
		<path d="M-10.8 1.4C-7 4.2 7 4.2 10.8 1.4" fill="none" stroke={BRASS} stroke-width=".6" />
		<circle cx="2.4" cy="-10.6" r="1" fill={BRASS} />
	</g>
{/snippet}

{#snippet statue(cx: number)}
	<!-- The founder in bronze, a parcel under one arm and the other hand at the lapel, on a marble pedestal. -->
	<g transform="translate({cx} 0)" stroke={INK} stroke-width=".35" stroke-linejoin="round">
		<rect x="-7" y="30" width="14" height="2" fill="#E6EEEC" />
		<rect x="-6" y="28.4" width="12" height="1.6" fill="#F3F4EC" />
		<rect x="-4.8" y="21" width="9.6" height="7.4" fill="#F3F4EC" />
		<rect x="-5.8" y="19.4" width="11.6" height="1.7" fill="#E6EEEC" />
		<rect x="-3" y="22.6" width="6" height="3.8" fill={BRASS} />
		<path d="M-1.8 24h3.6M-1.2 25.2h2.4" stroke="#5E3C28" stroke-width=".4" />
		<!-- The figure. -->
		<g transform="translate(0 1.1) scale(.945)">
		<path d="M-2 13.6h1.9l-.1 5.8H-2.4ZM.2 13.6h1.9l.5 5.8H.3Z" fill="#8A6A3A" />
		<path d="M-2.9 7.4-1.5 6.4H1.5L2.9 7.4 2.3 11 3.4 15.6H-3.4L-2.3 11Z" fill="#A8854F" />
		<path d="M0 6.8V15.4M-1.4 6.6 0 9.2 1.4 6.6" fill="none" stroke="#6E5236" stroke-width=".4" />
		<ellipse cx="0" cy="4.3" rx="1.6" ry="1.9" fill="#A8854F" />
		<path d="M-2.6 3.2H2.6V2.5H1.7C1.7 0.6 1 .2 0 .2S-1.7.6-1.7 2.5H-2.6Z" fill="#8A6A3A" />
		<rect x="-6" y="9.4" width="4.6" height="3.4" fill="#C9A46E" />
		<path d="M-3.7 9.4v3.4" stroke="#6E5236" />
		<path d="M-2.8 7.6-3.8 12.2-1.8 12.6" fill="none" stroke="#6E5236" stroke-width=".9" />
		<!-- The other arm, bent, its hand at the lapel; the watch chain under it. -->
		<path d="M-.9 12.2Q.4 13.4 1.9 12.2" fill="none" stroke={BRASS} stroke-width=".45" />
		<path d="M1.7 6.7 2.9 7.4 4.9 10.6 4.3 11.7 1 10.3 1.3 8.9 3 9.5 1.9 8.2Z" fill="#8A6A3A" />
		</g>
	</g>
{/snippet}

{#snippet clocks(cx: number)}
	<!-- A wall of clocks on a mahogany panel: the great regulator and four cities' time about it. -->
	<g transform="translate({cx} 0)" stroke={INK} stroke-width=".35">
		<rect x="-11" y="1.6" width="22" height="17.2" fill="#5E3C28" />
		<rect x="-10.3" y="2.3" width="20.6" height="15.8" fill="none" stroke={BRASS} stroke-width=".5" />
		<rect x="-11.6" y=".8" width="23.2" height="1.1" fill={BRASS} />
		<rect x="-11.6" y="18.4" width="23.2" height="1.1" fill={BRASS} />
		{@render clock(-7.9, 5.6, 2.7, 8, 25, BRASS)}
		{@render clock(7.9, 5.6, 2.7, 1, 40, BRASS)}
		{@render clock(-7.9, 14.8, 2.7, 5, 5, BRASS)}
		{@render clock(7.9, 14.8, 2.7, 11, 50, BRASS)}
		<circle cx="0" cy="10.2" r="6.9" fill="#D49A2A" />
		{@render clock(0, 10.2, 6.4, 10, 10, BRASS)}
		{#each TICKS as [x, y], i (i)}<circle cx={x} cy={y + 10.2} r={i % 3 ? 0.3 : 0.5} fill={INK} stroke="none" />{/each}
		<circle cx="0" cy="10.2" r=".6" fill="#B0453A" />
	</g>
{/snippet}

{#snippet tubes()}
	<!-- Pneumatic tubes: brass pipes down from every floor to their mouths over a counter, the carriers in its tray. -->
	{@const pipes = ['M5.6 17.4V4.8A3.2 3.2 0 0 0 2.4 1.4H-400', 'M9.4 17.4V-9', 'M13 17.4V-9', 'M16.6 17.4V-9']}
	<g fill="none">
		{#each pipes as d (d)}
			<path {d} stroke={INK} stroke-width="2.9" />
			<path {d} stroke={BRASS} stroke-width="2.3" />
			<path {d} transform="translate(-.5 -.4)" stroke="#F2D88E" stroke-width=".55" />
		{/each}
	</g>
	<g stroke={INK} stroke-width=".3">
		{#each [5.6, 9.4, 13, 16.6] as x (x)}
			<rect x={x - 1.6} y="6.4" width="3.2" height="1.3" fill="#A8854F" />
			<path d="M{x - 1.3} 16.6h2.6l.5 2.6h-3.6Z" fill="#A8854F" />
			<rect x={x - 1.7} y="13.4" width="3.4" height="1.2" fill="#A8854F" />
		{/each}
		<!-- A carrier just in. -->
		<rect x="8.4" y="18.8" width="2" height="3.4" fill="#8E2F2A" />
		<rect x="8.2" y="21.4" width="2.4" height=".9" fill="#F2D88E" />
		<rect x="3" y="24" width="15" height="1.5" fill="#A8774F" />
		<rect x="3.6" y="25.5" width="13.8" height="6.5" fill="#8A5A3C" />
		<rect x="4.8" y="26.8" width="5" height="4" fill="#5E3C28" />
		<rect x="11.2" y="26.8" width="5" height="4" fill="#5E3C28" />
		<circle cx="8.9" cy="28.8" r=".5" fill={BRASS} />
		<circle cx="12.1" cy="28.8" r=".5" fill={BRASS} />
		{#each [4, 12.4, 15] as x (x)}
			<rect {x} y="20.8" width="1.9" height="3.2" fill={x > 14 ? '#3C5670' : '#8E2F2A'} />
			<rect x={x - 0.2} y="20.3" width="2.3" height=".9" fill="#F2D88E" />
		{/each}
	</g>
{/snippet}

{#snippet piano(cx: number)}
	<!-- A grand piano, its lid up and gilt inside. -->
	<g transform="translate({cx} 0)" stroke={INK} stroke-width=".35" stroke-linejoin="round">
		<path d="M-3.6 18.6 .6 6.4C5 5.6 8.4 7.4 9.8 11 10.6 13.2 11.6 14.4 12 18.6Z" fill="#8A5A3C" />
		<path d="M-2 17.8 1.6 7.8C5 7.2 7.8 8.6 8.8 11.4 9.6 13.6 10.4 14.8 10.8 17.8Z" fill="none" stroke={BRASS} stroke-width=".5" />
		<path d="M6.4 18.6 3.6 9.4" stroke={BRASS} stroke-width=".7" />
		<path d="M-5.6 18.4H11.8V20H-5.6Z" fill={BRASS} />
		<path d="M-6 19.6H12.2C12.6 22 12 24.2 10.2 24.4H-6Z" fill="#2A3034" />
		<path d="M-3.4 22.6H10.4" stroke={BRASS} stroke-width=".5" />
		<!-- The keys, and the music. -->
		<path d="M-8.4 21.2H-4.6V24.4H-8.4Z" fill="#2A3034" />
		<rect x="-8.6" y="20.4" width="4.6" height="1.1" fill="#F7F3E6" />
		<path d="M-5 19.6 -6.2 15.4 -3 15 -2 19.4Z" fill="#F7F3E6" />
		<!-- The legs, on brass castors, and the pedals. -->
		<path d="M-5.6 24.4h2.6l-.8 6.2h-1ZM8 24.4h2.6l-.8 6.2h-1Z" fill="#2A3034" />
		<path d="M.6 24.4h2.6l-.4 5.4H1Z" fill="none" stroke={BRASS} stroke-width=".6" />
		<path d="M-.2 30.4h4" stroke={BRASS} stroke-width=".7" />
		<circle cx="-4.3" cy="31.2" r=".8" fill={BRASS} />
		<circle cx="9.3" cy="31.2" r=".8" fill={BRASS} />
	</g>
{/snippet}
