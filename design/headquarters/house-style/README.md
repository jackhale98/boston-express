# Headquarters house style

Clear line with engraved hatching on structure (owner, 21 Dec). Boston and New York, by day and at dusk, from one scene built per city. Shown on the "Stand Clear headquarters wireframe" canvas.

Since 22 Dec (owner): people with faces, clothes and jobs in place of silhouettes, small stepped movements, and opened rooms inked with an uneven line, engraved shading and paper grain. Described in `docs/DESIGN.md`, "The building".

- `scene.mjs`: `buildScene({ city: 'boston' | 'nyc' })`, the shared frame and rooms on a 120×240 grid (1 unit = 3 px), with the city's parts.
- `render.mjs`: the house-style renderer and the dusk pass. `node render.mjs <out-dir>` writes `HouseBoston`, `HouseNewYork`, `HouseBostonNight` and `HouseNewYorkNight` (design-canvas boards, 360×720).

A study, not app code: the app's version is Svelte and SVG on the shared frame (`audit/09-headquarters.md`).
