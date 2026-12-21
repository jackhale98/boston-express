# Headquarters style round 1

The Boston cutaway drawn in four styles from one scene, for the owner to choose between: A engraved, B clear line, C flat poster, P pixel. Shown on the "Stand Clear headquarters wireframe" canvas, in the bottom row.

- `scene.mjs`: the shared scene, on a 120×240 grid (1 unit = 3 px). The rooms and props are laid out once.
- `render.mjs`: the four renderers. `node render.mjs <out-dir>` writes `StyleA.dc.html`, `StyleB.dc.html`, `StyleC.dc.html` and `StyleP.dc.html` (design-canvas boards, 360×720).

A study, not app code. Once a style is chosen, the art is redrawn as Svelte and SVG on the shared frame (`audit/09-headquarters.md`, Art kit).
