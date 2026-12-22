<script lang="ts">
	// An unfinished room: bare plaster with the city's paper half hung (a strip torn), lath where the plaster is
	// off, the panelling half fitted over bare boards; a ladder, a dust sheet over something, a pot of paint. No
	// words: the sheet says what it needs. Mirrored for every other room so a floor of them doesn't repeat.
	import type { Finish } from '#lib/game/hq/frames.ts';
	import Folk from './Folk.svelte';

	let { finish, span, flip = false }: { finish: Finish | 'tile'; span: number; flip?: boolean } = $props();
	const half = $derived(9 * span);
	const PAPER: Partial<Record<Finish, string>> = {
		paper: 'url(#hq-paper)',
		paint: '#E4DAC0',
		rented: 'url(#hq-sprig)',
		shop: '#DCD3BC',
		tin: '#E2DCC4',
		loftbrick: 'url(#hq-pbrick)',
		tenement: 'url(#hq-trellis)',
		tinshop: '#E6E0CC'
	};
	// What goes under the dado rail once it's fitted, and the bare wall behind (raw brick in the loft, plaster elsewhere).
	const LOW: Partial<Record<Finish, string>> = { paint: 'url(#hq-match)', tin: 'url(#hq-bead)', loftbrick: 'url(#hq-pbrick-low)', tinshop: 'url(#hq-beadwood)' };
	const papered = $derived(finish in PAPER);
	const paper = $derived(PAPER[finish as Finish] ?? 'url(#hq-paper)');
	const bare = $derived(finish === 'loftbrick' ? 'url(#hq-rawbrick)' : '#C9BFAD');
</script>

{#snippet brush()}
	<g class="mv-sweep" stroke="#263238" stroke-width=".28"><path d="M5.2 5.4 6.4 2.4" stroke-width=".7" /><path d="M4.4 1.6 8.6 3.2 8.2 4 4 2.4Z" fill="#8A6A44" /><path d="M4.4 1.6 5.2-.6 9.2 1 8.6 3.2Z" fill="#D9B66A" /></g>
{/snippet}

<g transform={flip ? 'scale(-1 1)' : undefined}>
	{#if papered}
		<rect x="-400" y="-400" width="800" height="432" fill={bare} />
		<!-- Three strips hung, the third torn at the foot with its corner curling. -->
		<rect x={-half - 1} y="-400" width="7" height="422" fill={paper} />
		<rect x={-half + 6} y="-400" width="6" height="422" fill={paper} />
		<path d="M{-half + 12}-400h6v410l-2 2-2-1.5-2 2.5-2-1z" fill={paper} stroke="#263238" stroke-width=".25" />
		<path d="M{-half + 16} 12l2-2 .8 3.4-2 .9z" fill="#F7F1E0" stroke="#263238" stroke-width=".25" />
		{#if finish !== 'loftbrick'}<rect x={half - 13} y="4" width="8" height="6" fill="url(#hq-lath)" />{/if}
		<!-- Bare boards at the foot, half panelled. -->
		<rect x="-400" y="22" width="800" height="10" fill="url(#hq-boards)" />
		{#if finish === 'paper'}
			<rect x={-half - 2} y="23" width={half + 2} height="9" fill="url(#hq-wainscot)" />
			<rect x={-half - 2} y="22.4" width={half + 2} height="1" fill="#78533B" />
		{:else}
			<rect x={-half - 2} y="21" width={half + 2} height="11" fill={LOW[finish as Finish] ?? '#8A5A3C'} />
		{/if}
	{:else if finish === 'yard'}
		<rect x="-400" y="-400" width="800" height="428" fill="url(#hq-stone)" />
		<rect x="-400" y="28" width="800" height="4" fill="#B8AD94" />
	{:else if finish === 'tile'}
		<rect x="-400" y="-400" width="800" height="432" fill="#C9BFAD" />
		<rect x={-half - 2} y="14" width={half} height="18" fill="url(#hq-tile)" />
	{:else}
		<rect x="-400" y="-400" width="800" height="432" fill="url(#hq-brick)" />
	{/if}

	<!-- The ladder, leaning on the wall. -->
	<g stroke="#263238" stroke-width=".3" fill="#C9B184">
		<path d="M{-half + 4} 32 {-half + 6.4} 6.5h1.2L{-half + 5.2} 32Z" />
		<path d="M{-half + 8.2} 32 {-half + 10.6} 6.5h1.2L{-half + 9.4} 32Z" />
		{#each [9, 13, 17, 21, 25, 29] as y (y)}
			{@const k = (32 - y) / 25.5}
			<rect x={-half + 4.6 + 2.4 * k} y={y - 0.35} width="4.4" height=".7" />
		{/each}
	</g>
	{#if span >= 2}
		<!-- A dust sheet over the furniture that hasn't been unpacked. -->
		<path
			d="M{half - 15} 32 {half - 14} 26.5 {half - 12.4} 22.8 {half - 8} 22 {half - 4.2} 23 {half - 2.2} 27 {half - 1} 32Z"
			fill="#FBFBF7"
			stroke="#263238"
			stroke-width=".37"
			stroke-linejoin="round"
		/>
		<path d="M{half - 5.4} 22.6 {half - 2.2} 27 {half - 1} 32H{half - 4.8}Z" fill="#C4C8C2" />
		<path d="M{half - 11} 23.3 {half - 11.8} 32M{half - 8} 22.3V32" stroke="#D6D4C6" stroke-width=".4" />
	{/if}
	{#if span >= 3}
		<!-- Planks against the wall and a pair of steps. -->
		<path d="M{-4} 32 0 12h1.4L-2.6 32Z" fill="#D8C9A6" stroke="#263238" stroke-width=".3" />
		<path d="M3 32 6.8 14.5M10 32 6.2 14.5M3.9 27.5H8.9M4.8 23H8" stroke="#C9B184" stroke-width=".8" fill="none" />
	{/if}
	{#if span >= 4}
		<!-- The decorator, getting on with it; and somebody small who has been in the paint. -->
		<g stroke="#263238" stroke-width=".3">
			<path d="M-17.4 24.4h13.6" stroke="#8A6A44" stroke-width="1.2" /><path d="M-15.8 32-13.8 25-11.8 32M-9.4 32-7.4 25-5.4 32" fill="none" stroke="#8A6A44" stroke-width=".8" />
			<rect x="-13" y="21.4" width="7.4" height="2.4" rx=".4" fill={paper} /><ellipse cx="-5.6" cy="22.6" rx=".6" ry="1.2" fill="#F7F1E0" />
		</g>
		<g fill="#F7F3E6">
			{#each [0, 1, 2, 3, 4] as i (i)}<g transform="translate({-1 + i * 3} {i % 2 ? 31 : 29.6}) scale(1.5)"><ellipse rx=".6" ry=".4" /><circle cx=".9" cy="-.3" r=".22" /><circle cx="1" cy=".2" r=".22" /></g>{/each}
		</g>
		<Folk who="decorator" x={-half + 14} pose="reach" act="mv-breathe" holding={brush} />
	{/if}
	<!-- A pot of paint. -->
	<g transform="translate({span >= 2 ? half - 19 : half - 5} 0)">
		<rect y="29" width="3" height="3" fill="#3B4246" stroke="#263238" stroke-width=".3" />
		<rect y="29" width="3" height=".8" fill="#CCC2AA" />
		<path d="M.3 29 1.5 27.5 2.7 29" fill="none" stroke="#3B4246" stroke-width=".3" />
	</g>
</g>
