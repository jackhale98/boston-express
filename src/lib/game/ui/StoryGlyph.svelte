<script lang="ts" module>
	import type { StoryCode, StoryLine, StoryTone } from '../engine';

	/** The ink of each kind of beat: trouble red, a wait or a slip brown, a good end green, the rest plain. */
	export const TONE_INK: Record<StoryTone, string> = {
		info: 'var(--ink-2)',
		good: 'var(--signal)',
		warn: 'var(--caution)',
		bad: 'var(--oxblood)'
	};

	/** Which beat stands for a station when several happened there: trouble first, the plain run of things last. */
	const RANK: Record<StoryCode | 'k', number> = { h: 0, p: 0, e: 0, o: 1, u: 1, n: 2, l: 3, m: 4, s: 5, f: 5, r: 6, d: 7, a: 8, c: 9, x: 10, v: 11, b: 12, k: 13 };
	export const headline = (lines: StoryLine[]) => [...lines].sort((a, b) => RANK[a.code] - RANK[b.code])[0];
</script>

<script lang="ts">
	// A small drawn mark for one beat of a trip's story (engine/story.ts): the same picture on the route while
	// the cargo travels and in the replay afterwards.
	let { line, size = 16 }: { line: Pick<StoryLine, 'code' | 'tone' | 'short'>; size?: number } = $props();
	const early = $derived(line.code === 'd' && line.short === 'Early');
</script>

<svg class="glyph" viewBox="0 0 16 16" width={size} height={size} style:color={TONE_INK[line.tone]} aria-hidden="true">
	<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
		{#if line.code === 'k'}
			<rect x="2.5" y="4.5" width="11" height="9" /><path d="M2.5 8h11M8 4.5v3.5" />
		{:else if line.code === 'b'}
			<rect x="3.5" y="1.5" width="9" height="10.5" rx="2" /><path d="M5.5 4h5v3h-5z" /><path d="M5 14.5l1-2.5M11 14.5l-1-2.5" />
		{:else if line.code === 'c'}
			<rect x="1.5" y="4.5" width="9" height="5.5" /><circle cx="4.5" cy="12.5" r="1.5" /><circle cx="8.5" cy="12.5" r="1.5" /><path d="M10.5 6l4-2" />
		{:else if line.code === 'x'}
			<path d="M2 5h10M9 2l3 3-3 3M14 11H4M7 8l-3 3 3 3" />
		{:else if line.code === 's'}
			<rect x="1.5" y="2.5" width="6" height="6" /><rect x="8.5" y="7.5" width="6" height="6" stroke-dasharray="2 1.6" />
		{:else if line.code === 'l'}
			<rect x="1.5" y="7.5" width="6" height="6" /><path d="M9 6h5.5M12 3l3 3-3 3" />
		{:else if line.code === 'm'}
			<circle cx="8" cy="8" r="6.2" /><path d="M8 4.5V8l2.5 2" />
		{:else if line.code === 'h' || line.code === 'e'}
			<path d="M8 1.8L14.8 14H1.2Z" /><path d="M8 6.2v3.6" /><circle cx="8" cy="11.9" r="0.4" fill="currentColor" />
		{:else if line.code === 'p'}
			<path d="M2.5 3.5l4.5 4.5-4.5 4.5M8.5 3.5l4.5 4.5-4.5 4.5" />
		{:else if line.code === 'r'}
			<path d="M2.5 14V8.5a3 3 0 0 1 3-3h8M10.5 2.5l3 3-3 3" />
		{:else if line.code === 'o'}
			<path d="M12 14V6.5a3.5 3.5 0 0 0-7 0V11M2.5 8.5L5 11l2.5-2.5" />
		{:else if line.code === 'n'}
			<path d="M10.5 1.8a6.4 6.4 0 1 0 3.8 10.4A5.2 5.2 0 0 1 10.5 1.8z" />
		{:else if line.code === 'f'}
			<path d="M4 1.5l3.5 4-3 3 4.5 6M9.5 7.5l3-1.5" />
		{:else if line.code === 'v'}
			<path d="M8 1.5v7.5M5 6l3 3 3-3M2.5 11v3h11v-3" />
		{:else if line.code === 'a'}
			<circle cx="8" cy="8" r="6.2" stroke-dasharray="3 2" /><path d="M5 8.2l2 2 4-4.4" />
		{:else if line.code === 'd'}
			<circle cx="8" cy="8" r="6.2" />
			{#if early}<path d="M3.8 8.3l1.8 1.8 3.4-3.8M7.4 10.1l.6.6 4.2-4.6" />{:else}<path d="M5 8.2l2 2 4-4.4" />{/if}
		{:else if line.code === 'u'}
			<path d="M4 4l8 8M12 4l-8 8" />
		{/if}
	</g>
</svg>

<style>
	.glyph {
		flex: none;
		display: block;
	}
</style>
