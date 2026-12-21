// How many sheets are open as modal dialogs. A modal dialog sits in the browser's top layer, above anything else
// on the page whatever its z-index, so a refusal is shown inside the open sheet instead (Refusal.svelte).
export const modal = $state({ open: 0 });
