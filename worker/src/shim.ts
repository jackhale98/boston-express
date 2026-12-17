// The shared game engine imports helpers from Svelte modules (network.svelte.ts, api.svelte.ts) that
// create runes-based stores at load time. The Worker never uses those stores, but their module bodies
// run when bundled, so give the runes harmless stand-ins before anything else is evaluated.
const g = globalThis as any;
if (typeof g.$state !== 'function') {
	const state = <T>(v: T) => v;
	(state as any).snapshot = <T>(v: T) => structuredClone(v);
	(state as any).raw = <T>(v: T) => v;
	g.$state = state;
	g.$derived = <T>(v: T) => v;
	(g.$derived as any).by = <T>(fn: () => T) => fn();
	g.$effect = () => {};
}
export {};
