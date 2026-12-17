// Switching a section tab: if the reader has scrolled past the tabs, bring the top of the new
// section into view at once (a long smooth scroll over swapping content reads as a jolt), and
// let the new content fade in briefly where motion is welcome.
import { tick } from 'svelte';
import { pageScrollY, pageTopOf, scrollPageTo } from './scroller.ts';

export async function revealSection(anchor: HTMLElement | null | undefined, body: HTMLElement | null | undefined) {
	await tick();
	if (anchor) {
		const top = pageTopOf(anchor);
		if (pageScrollY() > top) scrollPageTo(top);
	}
	if (body && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
		body.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
	}
}
