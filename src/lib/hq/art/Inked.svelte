<script lang="ts">
	// A drawing shown large: its clean lines inked (ink.ts) on grained paper. The clean drawing stays in the page,
	// out of sight, and is inked again whenever it changes; should the inking ever fail, it is what shows.
	import type { Snippet } from 'svelte';
	import { inked } from './ink.ts';

	let { children }: { children: Snippet } = $props();
	let clean = $state<HTMLElement>();
	let paper = $state<HTMLElement>();
	let done = $state(false);

	$effect(() => {
		const [from, to] = [clean, paper];
		if (!from || !to) return;
		const draw = () => {
			const svg = from.querySelector('svg');
			try {
				if (svg) to.replaceChildren(inked(svg));
				done = !!svg;
			} catch {
				done = false;
			}
		};
		draw();
		let frame = 0;
		const watch = new MutationObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(draw);
		});
		watch.observe(from, { subtree: true, childList: true, attributes: true, characterData: true });
		return () => {
			cancelAnimationFrame(frame);
			watch.disconnect();
		};
	});
</script>

<div bind:this={clean} class:away={done}>{@render children()}</div>
<div bind:this={paper} class="paper" class:away={!done}></div>

<style>
	.away {
		display: none;
	}
	.paper {
		position: absolute;
		inset: 0;
	}
	/* The paper's grain, over everything. */
	.paper::after {
		content: '';
		position: absolute;
		inset: 0;
		pointer-events: none;
		opacity: 0.36;
		background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.75' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .22 0 0 0 0 .15 0 0 0 0 .08 1.5 0 0 0 -.62'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)'/%3E%3C/svg%3E");
	}
</style>
