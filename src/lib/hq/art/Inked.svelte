<script lang="ts" module>
	// Inking a buildingful of rooms at once would hold a slow phone up for a second. They are inked a few to a frame,
	// each showing its clean drawing until its turn, and kept: a room gone back to is on paper already.
	const FRAME = 10;
	const waiting = new Set<() => void>();
	let frame = 0;
	function work() {
		frame = 0;
		const from = performance.now();
		for (const job of waiting) {
			waiting.delete(job);
			job();
			if (performance.now() - from > FRAME) break;
		}
		if (waiting.size) frame = requestAnimationFrame(work);
	}
	function soon(job: () => void) {
		waiting.add(job);
		frame ||= requestAnimationFrame(work);
	}
	/** The latest inkings by the drawing they were made from. One still on show is copied for another place. */
	const KEEP = 32;
	const kept = new Map<string, SVGSVGElement>();
	function onPaper(clean: SVGSVGElement, broad: number, key: string): SVGSVGElement {
		let svg = kept.get(key);
		kept.delete(key);
		if (!svg) svg = inked(clean, broad);
		else if (svg.isConnected) svg = svg.cloneNode(true) as SVGSVGElement;
		kept.set(key, svg);
		if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
		return svg;
	}
</script>

<script lang="ts">
	// A drawing on paper: its clean lines inked (ink.ts) and the paper's grain over them, large in an opened room or
	// small on the building, in a nib to suit. The clean drawing stays in the page, out of sight, and is inked again
	// whenever it changes; should the inking ever fail, it is what shows.
	import type { Snippet } from 'svelte';
	import { inked, nib } from './ink.ts';

	let {
		children,
		grain = true,
		flow = false
	}: {
		children: Snippet;
		/** The paper's grain: not over a drawing with nothing behind it, where it would show as a square. */
		grain?: boolean;
		/** A drawing that makes its own height. Any other fills the box it stands in. */
		flow?: boolean;
	} = $props();
	let clean = $state<HTMLElement>();
	let paper = $state<HTMLElement>();
	let done = $state(false);

	$effect(() => {
		const [from, to] = [clean, paper];
		if (!from || !to) return;
		let broad = 0;
		let shown = '';
		const draw = () => {
			const svg = from.querySelector('svg');
			try {
				// Often what changed comes out the same drawing.
				const source = svg ? `${broad} ${svg.outerHTML}` : '';
				if (source === shown) return;
				if (svg) to.replaceChildren(onPaper(svg, broad, source));
				shown = source;
				done = !!svg;
			} catch {
				done = false;
			}
		};
		// Told its size once it's laid out, before it's painted.
		const size = new ResizeObserver(([e]) => {
			const box = from.querySelector('svg')?.viewBox.baseVal;
			if (!box?.width || !e.contentRect.width) return;
			const wants = nib(Math.min(e.contentRect.width / box.width, flow ? Infinity : e.contentRect.height / box.height));
			if (wants === broad) return;
			broad = wants;
			soon(draw);
		});
		size.observe(to);
		const watch = new MutationObserver(() => {
			if (broad) soon(draw);
		});
		watch.observe(from, { subtree: true, childList: true, attributes: true, characterData: true });
		return () => {
			waiting.delete(draw);
			size.disconnect();
			watch.disconnect();
		};
	});
</script>

<div bind:this={clean} class:away={done} data-clean={done || undefined}>{@render children()}</div>
<div bind:this={paper} class="paper" class:flow class:grain={grain && done}></div>

<style>
	.away {
		display: none;
	}
	.paper {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	.flow {
		position: static;
	}
	/* The paper's grain, over everything. */
	.grain::after {
		content: '';
		position: absolute;
		inset: 0;
		opacity: 0.36;
		background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.75' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .22 0 0 0 0 .15 0 0 0 0 .08 1.5 0 0 0 -.62'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)'/%3E%3C/svg%3E");
	}
</style>
