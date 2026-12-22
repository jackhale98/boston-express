# Design rules

The look is an 1890s express office: ledger-green paper, slate dispatch boards, brass lamps, waybills, rubber stamps and telegraph slips. The logo is an early Boston streetcar head-on, pole on the wire and headlamp lit, in a slate roundel with a brass ring. It has no lettering; the company name sits beside it, as on a letterhead. The same drawing makes the favicon and the Home Screen icons (`static/icon*.png`, a separate maskable version with more margin). The test for every screen is that it could only belong to this app.

## Tokens

| Token | Day | Use |
| --- | --- | --- |
| Paper | `#dfe6d3` ledger green | Page |
| Ink | `#1d2a23` green-black | Text, rules |
| Slate | `#2f3b3f` | Masthead, tab bar, map frame |
| Lamp | `#f0dc9c` | Anything live: train markers, telegraph |
| Brass | `#a8822f` | Our cargo, focus rings, chart bars |
| Oxblood | `#7d2121` | Stamps, held cargo, closures |
| Signal | `#2e6b3f` | On track |
| Caution | `#a5661a` | Cutting it close |
| Above / below | blue and amber (`--above`, `--below`) | Diverging charts only (stations against the network average). Green against oxblood failed the colour-blindness check, so it is never used as a pair |
| Harbor | `#34506e` muted navy | Ferry routes, always dashed |

Boats and buses join the map quietly: ferries as dashed navy sailing lines, buses as thin lines in their own colour that appear only when zoomed in (or on a planned route). Each has a toggle beside the Commuter Rail one. A boat placed from the published timetable is drawn as an open lamp and called "timetable", never "live".

Night shift swaps paper to slate and ink to lamp-yellow; it is chosen, not inverted.

Type: two families only. Big Shoulders Display for headings, numbers and stamps; Source Serif 4 for reading, with its italic for telegraph slips. Numbers are tabular everywhere.

## The one bold thing

In the app, the line strip: each line drawn as a printed timetable column with trains as lanterns, arrows down each lane showing which way it runs. On the front page, the 1903 survey of Boston with today's lines on it and a way-bill pinned over the harbour, filled in from a train running now. Everything around them stays quiet.

## Patterns

- **The tabs** (Office, Network, Passport: a bar along the bottom, or in the masthead on a wide screen) and the Network's views (Board, Timetable, Almanac) stay put; a room opens over the building as a sheet, docked to the right on a wide screen. Switching jumps straight to the top of the new section if you'd scrolled past it, and the new content fades in for a moment; no long smooth scroll over changing content.
- **Charts** follow the dataviz method: one series in brass, a sequential single hue, values in ink beside the bar end (never paper on brass), no text under 13 px on a 390 px phone, station names wrap rather than truncate, and every chart has "Show as a table".
- **The map** is drawn by the app (no tiles, no WebGL). Zoomed out it shows hubs and terminals only; the game's map is quiet (faint line colours, only your stations and trains), and station names are placed most important first, skipping any that would overlap.
- **Stamps** measure themselves: lettering shrinks to fit its frame (condensing very long names), long names on octagons take two lines, and each picture is scaled to its frame from its own measured extent.
- **A route is drawn along the real track** (`src/lib/tracks.ts`), never station to station. The train or cart carrying your goods is a brass crate in a lamp on that line: faint behind it, bold ahead, all three placed by one sum, so they always meet. It glides to each new report. A quiet map shows only what it was given: with one job or shipment open, that one alone, over only the lines it rides.
- **On a wide screen a job or shipment opens over its list**, and the map beside the list glides to it and back (one map, not a second in the panel). On a phone the sheet has its own map.
- **The survey map** sits under the lines in a sepia multiply, its edges fade into the paper, and the 1903 button turns it off.

## The building (headquarters steps 2 to 4)

- **Drawn in code**, in the house style (`design/headquarters/house-style/`): even ink outlines and flat fills on rooms and props; hatching only on the cut structure (side walls, floor slabs, partitions, the cellar's foundation, the earth), done in CSS. Each room is one small SVG (`src/lib/hq/art/`): `Room.svelte` puts the walls (`Wall.svelte`) or the bare boards (`Unfinished.svelte`) behind what stands in the room (`RoomArt.svelte`), in bays 18 units wide and 32 high, kept at the foot and centre of the room's box with the walls running on past it, so any room shape is filled. Shared patterns (wallpaper, wainscot, brick, tiles, lath) are drawn once (`Defs.svelte`). People have faces, period clothes and something to do (`Folk.svelte`, given their work in `Cast.svelte`): a clerk with a waxed moustache, a customer with a goose, an old porter asleep under his cap. Each room is a file of its own (`DockArt.svelte`, `MailArt.svelte`), and draws itself for any width up to the 72 units of an opened room, which has more people and more to find in it.
- **Three buildings in Boston** (`frames.ts`): the rented room above a shop (old sprig paper, a shop below, a wooden cornice), the small building (painted walls and matchboarding, brick, a flat roof behind a parapet with the flag), and the brownstone downtown (striped paper and panelled wainscot, a slate mansard with cresting over an attic). The sign band, gilt on green, is the page's heading and sits over the street floor; the counter and the dock are always on the street floor, at the foot of the screen, with the cellar under the pavement. A building smaller than the screen stands at the foot, with sky and paler fronts of the street behind it.
- **What the rooms show is the company now** (`scene.ts`): customers at the counter for the work on offer, a crate on the dock for each shipment under way (a red band where it's held), a porter carrying while something loads, the telegraph's green lamp lit while work is under way, the chartered line in its colour, a pin per branch in the map room, a medal and a cup per line medal and record, a tag per Dispatcher rule, a sack per mail route, a client in the parlour's chair when one has work waiting. The customers in line come round by the day, and the office cat sleeps in a different finished room each day.
- **Small movements** (`motion.css`): a goose looks about, an old porter snores, a kettle steams. Those that mean something keep to it: the bell rings with somebody waiting (with nobody, the clerk nods off), the key, tape and call lamp go while work is under way, the trolley goes out when something is being loaded. One clock moves them all, eight held positions a second, like a cut-out film (`alive.ts`): left to the browser they cost a slow phone a third of its time. In the building three rooms move at a time, in turns, and none while a room is open over it. They stop with the device's reduced-motion setting or with Moving pictures in Settings.
- **Clean small, inked large**: in the building a room is the clean drawing. Opened, it is a stage 72 units wide, and the device inks it (`ink.ts`, `Inked.svelte`): each outline twice in an unsteady hand, the colour a hair out of register, engraved hatching on the side away from the light, grain over the paper. Worked out from the clean drawing in some 10 to 30 ms, never drawn or downloaded twice.
- **Every improvement shows** (`RoomArt.svelte`; `RoomArt.test.ts` holds each level apart from the rest at every width a room is drawn): a locker and a porter a level; a depot rack a place, filled as far as the places in use, with a ladder on a rail and lamps as it grows; the telegraph from a bare desk to a corded exchange with two operators; the yard from a handcart to wagons, a horse and a motor van; the hoist from a rope and hook to a lit cab; the cold room from shut and empty to open and stocked; a lever and a station a level in the leased line's box (its track gray until a line is chosen); insurance as fire buckets, the insurer's plaque and a double strongbox in the counting house.
- **Showpieces** (`art/Showpieces.svelte`): one a room at headquarters, the handsomest thing in it, with brass or gilt and a silhouette of its own, drawn together with the room's top level rather than piled on it. They are bought from the picture of the room with the piece in (`rooms/PieceCard.svelte`): paler while it waits for a level, edged in brass once it's installed. The plate on the roof counts them, green when one can be bought.
- **The counting house reads at a glance**: the charters as a line of stations (held filled in green, the one held now ringed, the next ringed in brass, those to come empty), a tap on one showing it in a card under the line, and only the next one's needs as bars with its logbook entries, each opening on a tap to say how; the rank as one bar from this rank to the next, with the next one's perk, the ten ranks in a table behind "All ranks"; this week as a bar a day since Monday with the week and the best week as figures; the history as marks along a dated line, a pile of diamonds a day, the newest in view and the older ones a scroll away, a tap naming that day's milestones. What is still to win stays in the trophy case.
- **The telegraph room holds the wire**: the log as slips on lamp-yellow tape (the same in both themes), a day to a heading, a coloured edge for good, late and held news, under the Telegraph office's row; a delivery's trip is told again in place, with a way back to the wire.
- **Unfinished rooms** are drawing only: bare plaster with the paper half hung, lath, boards, a ladder, a dust sheet, a pot of paint; dimmed by day, dark at dusk. The sheet says what it needs.
- **Day and dusk** by the city's clock (`sun.ts`: the sun under 4° over the city's centre): at dusk the glass goes dark, lamps glow, finished rooms are lamplit and the sky turns. Not the app's theme: the drawing keeps its own colours in both themes, and its names (ink on cream) keep their contrast in both.
- **Names stand on a beam over each finished room** (`.beam` in `Building.svelte`; the counter's and the dock's with their lead line), and the drawing starts under it, so words never cover the art. A flag is a tab at the beam's right end; in a room one bay wide on a phone the whole beam takes the flag's colour instead, so the name keeps its width (a container query). A room's full state shows on hover and focus, and is in its accessible name.
- **Scaffolding** over the roof rises as the next move nears (deliveries toward the charter, then the cash toward the price); the roof is the button for the next move's sheet (`#/?room=move`): the two fronts, the scaffold's progress, the charter, the price, and the move downtown itself.
- **On a wide screen** the street runs on to the right past drawn neighbours (`Front.svelte`, paler), standing on the building's pavement at its scale. The same fronts are moving day's pictures (`MovePicture.svelte`): in the next move's sheet, and on the certificate once the company has moved, where a dust sheet drops from the new front.
- **A certificate arrives at its full size** (`Fanfare.svelte`): its headline, seal and rays only fade and slide, so nothing in it wraps again or grows as it lands.
- **Three buildings in New York** (step 4, `frames.ts`; `art` walkup, loft, castiron, `theme` nyc), in cast iron and brick so the two cities never blur: a rented room in a tenement walk-up over a shop (trellis paper under a strip of pressed tin, a shop lined in tin and varnished beadboard, a pressed-metal cornice with chimney pots), a narrow brick loft of three floors and a cellar (painted brick under the joists, green below the line, raw red brick in its unfinished rooms; a brick parapet with a wooden tank on its stand), and a cast-iron front downtown of four floors over the street (painted plaster under pressed-tin ceilings, a bottle-green beadboard dado; a bracketed cornice painted to pass for stone, a water tower and a stair bulkhead on the roof). Each frame puts the rooms in its own order; the counter and the dock stay on the street floor. The cut walls are hatched in each building's material (tenement brick, loft brick, stone-coloured iron), the sign is cream on oxblood, the sidewalk bluestone flags with a granite curb. The shared rooms take New York's accents: arched back windows, and Manhattan between its rivers on the map room's wall.
- **Fronts** (`Front.svelte`): each city's three, for moving day (drawn to scale, side by side) and for the neighbours on a wide screen, each as many floors tall as it is drawn. New York's: the walk-up with its fire escape, the loft with arched windows, loading doors and a hoist beam, the cast-iron front with its columns and water tower. Their heights are in `scene.ts` (`FRONT_HEIGHT`), and each stage stands at least a quarter taller than the last (a test holds it).
- **Behind the building** (`Skyline.svelte`) each city's haze has its own silhouette, still generic: Boston's mansards and a tower, New York's setback towers and a spire far off and water tanks on the near roofs.

## Avoiding the generated look

Checked against current write-ups of AI-design tells (see the brief's sources). Each rule below names the tell it prevents.

- No meta strings joined with middle dots; write a sentence instead.
- No all-caps eyebrow labels above headings; headings say what follows.
- No single highlighted word inside a headline.
- No gradient text, glassmorphism, glows or soft grey drop shadows under every card.
- No identical rounded cards for everything: waybills, contracts, stamps and tables each have their own form because they are different things.
- No emoji or generic icon sets; the few icons are drawn for this app.
- No fade-and-slide entrances. Motion only where something real moved (a train between stations).
- No `→` on links and buttons; button text says what happens ("Take it for $18 tariff").
- Real data everywhere: real station names, real car numbers, real alerts. No placeholder numbers.
- Copy is plain and specific. Errors say what happened and what to do; empty states invite the next action.
- Line colour never carries meaning alone: every chip has its letter.
- Respect reduced motion, keep focus visible, and keep body text at least 17 px.
