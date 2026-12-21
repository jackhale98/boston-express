# Design 10: image prompts for the headquarters art

For the owner's style rounds in an image tool. The images are **direction only**: the final art is drawn in code (SVG) from the chosen direction, on the shared frame in `09-headquarters.md` (Art kit). Status: draft, 21 Dec 2026.

## How to run the rounds

1. **Round 1: style.** Run prompt 1 once per style (A–D), so there are four images of the same building. Pick one style, or two to mix.
2. **Round 2: the two cities.** Run prompts 2–5 in the chosen style: Boston and New York, phone and wide screen, day and night.
3. **Round 3: the kit.** Run prompts 6–9 for room close-ups, unfinished rooms, the fronts and the street tiles.

Paste the **base** paragraph first, then the prompt, then the **style** line. Add the **avoid** line if the tool has a negative prompt field; otherwise paste it at the end.

Things to judge:

- **Phone test.** Shrink the image to 390 px wide. Can you still tell the rooms apart and find the counter and the dock?
- **City test.** Put Boston and New York side by side as thumbnails. Is it obvious which is which?
- **Redraw test.** Could it be rebuilt from flat shapes, lines and a few hatch patterns? Soft gradients, painted textures and photo detail cannot be.
- **Room test.** Does each room look like something to tap, a clear box with one idea in it?

Keep any image you use as a reference, and log its prompt, tool and date in `docs/ART-SOURCES.md`.

## Base (paste first, every time)

> Orthographic front elevation of a four-storey commercial building from about 1895, drawn as a cutaway: the front wall is removed so every room is visible, like a doll's house. No perspective and no vanishing points; every floor is level and every wall is vertical. The building has a cellar below street level, a ground floor, three upper floors and a roof. Each floor is three equal bays wide, and rooms take one, two or three bays. All floors are the same height except the ground floor, which is a little taller. The floors and partition walls are drawn as clear thick bands, so every room reads as its own box. A freight and parcel express company works here: crates, parcels, ledgers, sorting shelves, a telegraph key, hand trucks. The people are tiny simple silhouettes with no faces. A plain sign band runs across the front edge above the ground floor and is left blank. The background is plain and flat.

## Avoid (every time)

> No text, letters, numbers or words anywhere, including on signs. No logos, no transit or railway branding, no real company names, no maps of real transit lines. No perspective, isometric view or three-quarter view. No photorealism, no 3D render, no soft airbrushed gradients, no lens effects. No faces. No modern objects such as cars, phones or screens. No emoji-style icons.

## Style lines (round 1, pick one per run)

- **A · Engraved.** *Style: an engraved, etched illustration with fine black linework and cross-hatching for shadow, on cream paper (#F3F4EC), coloured with a few flat tints. Like a Victorian trade catalogue plate or a period insurance survey drawing.* This is closest to the station stamps in the app today.
- **B · Clear line.** *Style: a clean, even-weight ink outline with flat colour fills, no hatching and almost no shadow; the European clear-line comic tradition. Crisp and readable at small sizes.*
- **C · Flat poster.** *Style: flat colour shapes with no outlines, built from a limited palette of six colours plus cream. Mid-century travel poster simplicity, with shapes doing the work of lines.*
- **D · Drawing set.** *Style: an architect's measured drawing, with thin precise ink lines on cream, a light watercolour wash in each room, and hatch patterns for cut walls and earth.*

**Palette for every style.** Ink #263238, cream #F3F4EC, sage #E6E9DA, lamp glow #E8C97A, night sky #2A3440. Add the city colours: brownstone #6B4A3B, deep green #2E4A3A and gilt #D9B66A for Boston; iron grey #6E7376 and oxblood #6E2A24 for New York.

## Prompts

### 1 · Style test (round 1)

> [Base] The building is a Boston Back Bay brownstone. The cut side walls show brown sandstone blocks. The roof is a slate mansard with dormers, with an attic room inside. The room interiors have striped wallpaper above dark wood panelling, and square sash windows in the back walls. Ground floor: on the left a front counter with a ledger and a bell; on the right a wide loading dock with crates and a hand truck. Cellar: a depot with shelves of parcels. Upper floors: a parlour with an armchair for clients; a dispatcher's office with a large wall chart and a telephone; a mail room with sorting pigeonholes; a telegraph room with a key and a lamp; a porters' room with benches and caps on pegs. One room on the top floor is unfinished: bare boards, a ladder and a dust sheet. Brick sidewalk and a gas lamp at street level. Daylight. Portrait, 9:16. [Style line]

### 2 · Boston, phone (round 2)

> [Base] Same Boston Back Bay brownstone as before: brownstone side walls, slate mansard roof with dormers and an attic room, striped wallpaper over dark panelling, square sash windows in the back walls, a deep green sign band trimmed in gilt, and a brick sidewalk with a gas lamp. Ground floor: the front counter and the loading dock with crates. Cellar: the depot. Fill all the upper rooms (parlour, dispatcher, mail, telegraph, porters), but leave two rooms unfinished with bare boards, a ladder and a dust sheet. The building fills the frame width, with a little sky and street. Portrait, 9:16. [Style line]

### 3 · New York, phone (round 2)

> [Base] The building is a New York SoHo cast-iron loft building, the same size and floor plan as the Boston one. The cut side walls are painted cast iron in grey. Slender iron columns divide the rooms, the ceilings are pressed tin, and the back walls are painted brick with tall arched windows. The roof is flat, with a wooden water tower on legs and a small stair bulkhead. An oxblood sign band runs across the front edge. The street is laid with granite setts. The same rooms as before: front counter and loading dock on the ground floor, depot in the cellar, and parlour, dispatcher, mail, telegraph and porters above, with two rooms unfinished. Portrait, 9:16. [Style line]

### 4 · Wide screen: desktop and tablet landscape (round 2)

> [Base] Landscape, 16:9. The cutaway building stands on the left third of the image at full height. To its right the street continues past two or three neighbouring buildings, shown with their fronts closed: shops, a bank, a warehouse with a loading door, in the same architecture and style but quieter and a little paler, so the cutaway stays the focus. The neighbours sit on the same street line and are the same storey heights. Leave the right half calm and low in detail, because a panel will sit over it. Make one version in Boston (brownstones and a brick sidewalk) and one in New York (cast-iron fronts, setts, a fire escape on one neighbour). [Style line]

### 5 · Night (round 2)

> [Base] The same building as in the chosen Boston or New York image, at dusk. The sky is #2A3440. Every finished room is lit by a warm lamp (#E8C97A), and the light falls on the floor and walls. The unfinished rooms stay dark. The street lamp is lit. Keep the same flat style; show the glow as a flat lighter tint, with no soft bloom. Portrait, 9:16. [Style line]

### 6 · Room sheet (round 3)

> A sheet of nine room interiors for a freight express company around 1895, each drawn as a square tile on its own, viewed straight on as a cutaway with the front wall removed: a front counter, a loading dock, a depot cellar, a parlour, a dispatcher's office, a mail room, a telegraph room, a porters' room, and a cold room lined with ice blocks and sawdust. Each tile has the same floor band, ceiling band and side walls, so any tile can sit next to any other. The back walls are plain enough to recolour. One clear idea per room. The people are tiny silhouettes with no faces. Arrange the tiles in a 3 by 3 grid with gutters. [Style line] [Avoid]

### 7 · Unfinished rooms (round 3)

> A sheet of six unfinished-room tiles, the same size and framing as the room tiles: bare floorboards, plaster with the laths showing, a wooden ladder, a dust sheet over a shape, a paint pot, and a work lamp. Every tile is a slightly different arrangement of the same few props, so they don't repeat. Muted and pale next to finished rooms, while still clearly a room waiting to be fitted out. 3 by 2 grid with gutters. [Style line] [Avoid]

### 8 · The two fronts (round 3, for moving day and the city switch)

> Two orthographic front elevations side by side of the same four-storey building with its front wall in place, three bays wide, a shopfront on the ground floor and a blank sign band. Left, Boston Back Bay: brownstone, carved window hoods, a curved bow front on one side, a slate mansard roof with three dormers, a brick sidewalk and a gas lamp. Right, New York SoHo: a cast-iron front with arched windows and iron pilasters, a fire escape, a flat roof with a wooden water tower, and setts. The same window positions and storey heights in both. [Style line] [Avoid]

### 9 · Street and roof parts (round 3)

> A parts sheet for a building kit, drawn flat and straight on, each part on its own with space around it. Roofs: a slate mansard with dormers, a flat roof with a wooden water tower, a flat roof with a skylight. Cornices: a small dentil cornice and a deep bracketed iron cornice. Street strips that repeat from side to side: brick sidewalk, granite setts, cobbles. Street furniture: a gas lamp, a hitching post, a fire hydrant from about 1895, a stack of crates, a hand truck. Scaffolding that can sit on top of any roof. [Style line] [Avoid]

## After the rounds

Send back the chosen images and say which parts to keep. The art is then drawn as SVG on the shared frame: rooms as tiles, the city themes as parts and palettes, and the neighbours on wide screens from the front art. Nothing from the images goes into the app as a bitmap.
