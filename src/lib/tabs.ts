// Switching a section tab: if the reader has scrolled past the tabs, bring the top of the new
// section into view at once (a long smooth scroll over swapping content reads as a jolt), and
// let the new content fade in briefly where motion is welcome.
import { tick } from 'svelte';

export async function revealSection(anchor: HTMLElement | null | undefined, body: HTMLElement | null | undefined) {
	await tick();
	if (anchor) {
		const header = (document.querySelector('header') as HTMLElement | null)?.offsetHeight ?? 0;
		const top = anchor.getBoundingClientRect().top + window.scrollY - header;
		if (window.scrollY > top) window.scrollTo({ top, behavior: 'instant' as ScrollBehavior });
	}
	if (body && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
		body.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
	}
}
