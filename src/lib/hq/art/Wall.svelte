<script lang="ts">
	// A room's back wall and floor, drawn well past the room's edges so any room shape is filled (the room's
	// SVG keeps its drawing at the foot and centre and clips the rest to the room). A floor is 32 units high.
	import type { Finish } from '#lib/game/hq/frames.ts';

	let { finish }: { finish: Finish | 'tile' } = $props();
</script>

{#if finish === 'paper'}
	<rect x="-400" y="-400" width="800" height="423" fill="url(#hq-paper)" />
	<rect x="-400" y="23" width="800" height="9" fill="url(#hq-wainscot)" />
	<rect x="-400" y="22.4" width="800" height="1" fill="#78533B" />
	<rect x="-400" y="31" width="800" height="1" fill="#472D20" />
{:else if finish === 'paint'}
	<rect x="-400" y="-400" width="800" height="421" fill="#E4DAC0" />
	<rect x="-400" y="3" width="800" height=".6" fill="#B9A77F" />
	<rect x="-400" y="21" width="800" height="11" fill="url(#hq-match)" />
	<rect x="-400" y="20.4" width="800" height="1" fill="#5E3C28" />
	<rect x="-400" y="31" width="800" height="1" fill="#5E3C28" />
{:else if finish === 'rented'}
	<rect x="-400" y="-400" width="800" height="430" fill="url(#hq-sprig)" />
	<rect x="-400" y="3.4" width="800" height=".5" fill="#8A5A3C" />
	<rect x="-400" y="30" width="800" height="2" fill="#8A5A3C" />
{:else if finish === 'shop'}
	<rect x="-400" y="-400" width="800" height="430" fill="#DCD3BC" />
	<rect x="-400" y="30" width="800" height="2" fill="#5E3C28" />
{:else if finish === 'brick' || finish === 'cellar'}
	<rect x="-400" y="-400" width="800" height="432" fill="url(#hq-brick)" />
{:else if finish === 'yard'}
	<rect x="-400" y="-400" width="800" height="428" fill="url(#hq-stone)" />
	<rect x="-400" y="28" width="800" height="4" fill="url(#hq-setts)" />
{:else if finish === 'tile'}
	<rect x="-400" y="-400" width="800" height="432" fill="url(#hq-tile)" />
	<rect x="-400" y="30" width="800" height="2" fill="#9AA5A3" />
{/if}
