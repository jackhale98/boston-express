// Press and hold a chart, then slide: the finger reads the chart instead of scrolling the page.
// A quick swipe still scrolls; a still finger for a moment takes the chart. Mouse and pen are untouched.
import type { Action } from 'svelte/action';

const HOLD_MS = 180;
const SLOP_PX = 8;

export const holdToScrub: Action<Element, ((clientX: number) => void) | undefined> = (node, onx) => {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let held = false;
	let startX = 0;
	let startY = 0;
	const stop = () => {
		if (timer) clearTimeout(timer);
		timer = null;
		held = false;
	};
	const start = (e: TouchEvent) => {
		if (e.touches.length !== 1) return stop();
		startX = e.touches[0].clientX;
		startY = e.touches[0].clientY;
		timer = setTimeout(() => {
			timer = null;
			held = true;
			onx?.(startX);
		}, HOLD_MS);
	};
	const move = (e: TouchEvent) => {
		if (held) {
			e.preventDefault(); // hold the page still while the finger reads the chart
			if (e.touches[0]) onx?.(e.touches[0].clientX);
			return;
		}
		// Moving before the hold is up: the reader means to scroll.
		const t = e.touches[0];
		if (timer && t && Math.hypot(t.clientX - startX, t.clientY - startY) > SLOP_PX) stop();
	};
	// The long-press menu and text selection would otherwise open under a held finger.
	const menu = (e: Event) => e.preventDefault();
	node.addEventListener('touchstart', start as EventListener, { passive: true });
	node.addEventListener('touchmove', move as EventListener, { passive: false });
	node.addEventListener('touchend', stop);
	node.addEventListener('touchcancel', stop);
	node.addEventListener('contextmenu', menu);
	return {
		update(next) {
			onx = next;
		},
		destroy() {
			stop();
			node.removeEventListener('touchstart', start as EventListener);
			node.removeEventListener('touchmove', move as EventListener);
			node.removeEventListener('touchend', stop);
			node.removeEventListener('touchcancel', stop);
			node.removeEventListener('contextmenu', menu);
		}
	};
};
