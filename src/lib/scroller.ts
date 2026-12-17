// The app scrolls inside its own frame (.scroll in the layout), not the window: the masthead and tabs sit
// above and below it in the layout instead of floating over the page, so no page change can leave them adrift
// (iPhone moved fixed bars when a page shrank under a scrolled view). Code that scrolls goes through here.

export const scroller = (): HTMLElement | null => (typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.scroll'));

/** Scroll the page frame to a position. */
export function scrollPageTo(top: number, behavior: ScrollBehavior = 'instant' as ScrollBehavior) {
	scroller()?.scrollTo({ top, behavior });
}

/** How far the page frame is scrolled. */
export const pageScrollY = () => scroller()?.scrollTop ?? 0;

/** Where an element sits within the scrolled page, from the frame's top. */
export function pageTopOf(el: HTMLElement): number {
	const box = scroller();
	if (!box) return el.getBoundingClientRect().top;
	return el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
}
