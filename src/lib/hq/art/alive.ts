// Runs the small movements inside an element (motion.css), eight held positions a second, as a cut-out film is shot.
// The movements are paused CSS animations and one clock sets them: left to run by themselves they are worked out
// sixty times a second each, which a slow phone can't spare. Of a building's rooms a few are awake at a time, in
// turns, so the cost doesn't grow with the rooms, and the eye is drawn from one to another.

/** Eight a second. */
const HELD = 125;
/** How long a few rooms stay awake before the next few. */
const TURN = 6000;

/** The drawings awake this turn: `few` of them, going round all in order. */
export function awake<T>(all: T[], turn: number, few: number): T[] {
	if (all.length <= few) return all;
	return Array.from({ length: few }, (_, i) => all[(turn * few + i) % all.length]);
}

/** Calls `tick` eight times a second while `node` is on screen and movement is wanted: the clock every drawing goes by. */
export function held(node: Element, tick: (ms: number) => void, running: () => boolean = () => true): () => void {
	const calm = matchMedia('(prefers-reduced-motion: reduce)');
	let seen = true;
	const sight = new IntersectionObserver((es) => (seen = es.at(-1)!.isIntersecting));
	sight.observe(node);
	const clock = setInterval(() => {
		if (!seen || document.hidden || calm.matches || document.documentElement.dataset.still !== undefined || !running()) return;
		tick(HELD);
	}, HELD);
	return () => {
		clearInterval(clock);
		sight.disconnect();
	};
}

/** Runs the movements of the drawings (svg) inside `node`, `few` of them awake at a time, while `running`. */
export function alive(node: Element, { running = () => true, few = Infinity }: { running?: () => boolean; few?: number } = {}): () => void {
	// Each drawing keeps its own time, so one that sleeps wakes where it left off.
	const times = new WeakMap<Element, number>();
	let ticks = 0;
	return held(node, () => {
		// Not the clean drawing an inked one was made from (Inked.svelte): it's out of sight, and would take a turn.
		const lively = [...node.querySelectorAll('svg')].filter((svg) => svg.querySelector('[class^="mv-"]') && !svg.closest('[data-clean]'));
		for (const svg of awake(lively, Math.floor((ticks++ * HELD) / TURN), few)) {
			const at = (times.get(svg) ?? 0) + HELD;
			times.set(svg, at);
			for (const a of svg.getAnimations({ subtree: true })) if (a instanceof CSSAnimation && a.animationName.startsWith('mv-')) a.currentTime = at;
		}
	}, running);
}
