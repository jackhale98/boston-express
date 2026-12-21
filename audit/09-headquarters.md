# Design 09: the company's building (draft for the owner)

A long-game goal: a building downtown at the player's chosen station, drawn as a period cross-section in code. Floors are bought with large sums. Most of the building **shows** what the company already has; only a few floors add anything, and those work through the live trains. Status: draft, 19 Dec 2026. Prices are set in the simulator after the balance step.

## Decisions (owner, 19 Dec)

- **The building is the Company tab.** The cross-section replaces today's long Company scroll, and existing features move into rooms you tap to open:
  - charters and the logbook go in the counting house;
  - each upgrade goes in its own room;
  - Dispatcher rules, mail routes and long contracts each get an office;
  - line medals and records go in a trophy case;
  - clients go in the parlour.

  Locked rooms show "To let" and what unlocks them. A plain list view sits behind the drawing for screen readers and 200% zoom. New mechanics get a room, never more scroll. Jobs and In transit stay first; the building never stands between the player and taking a job.
- **Headquarters is a promoted branch.** At the right charter, one branch is promoted and moves into the downtown building, where floors are added. Other branches show as small storefronts drawn with the same art system.
- **A humble start on day one.** Every company begins with a desk in a rented room above a shop, and moves downtown at the Mainline charter (Railroads in New York).
- **First step: an information-architecture pass.** Map every current Office feature to a tab or room, then low-detail wireframes for the owner, before any art or mechanics.

## Decisions (owner, 21 Dec)

- **The rooms are the menu.** The building is the Office's home screen and its navigation: no bottom tab per game screen. The front counter opens Jobs (with today's objectives as filter chips at the top; Board, Long contracts and Carry it as three views, not one scroll), the loading dock opens On the way (with the telegraph log and today's deliveries). Other rooms open as popup sheets. A thin strip under the building carries the latest telegraph line. The bottom bar shrinks to Office · Network (Board, Timetable, Almanac) · Passport.
- **Rooms show live state and take one-tap actions (3b):** porters busy, crates on the dock, a lamp in the telegraph room, a client waiting in the parlour; buy the next level or claim a charter from the room's sheet. Still no artificial package moves.
- **One building per city (proposed, pending the owner's reaction to the wireframe):** each city's own rooms (porters, depot, wagons, hoist, cold room, leased line) in that city's building, in that city's architecture from its pack; company-wide rooms (counting house, trophy case, telegraph) at headquarters in the home city; a second city starts again as a rented room. Code: a room registry (floor, gate, scope city/company, drawing, panel, attention check); a plain list view generated from it.
- **Locked rooms (owner, 21 Dec):** an unfinished room is drawn as artwork only (bare boards, a ladder, a dust sheet), with no text on the building; tapping it opens a sheet with what it needs (the charter, what it brings, its first price).
- **Growth: three stages (owner, 21 Dec).** (1) A rented room above a shop on day one; (2) the company's own small building with the branches charter (Perishables in Boston), **free**: three floors and a cellar, some rooms unfinished, and the old room becomes the first branch; (3) downtown headquarters with the Mainline charter (Railroads in New York), **for a price** (about a week's income at that stage, set in the simulator): full height, its rooms finishing as charters are won. Inside a stage the frame is complete and rooms move from unfinished to finished. Scaffolding over the roof rises as the next move nears. The counter and dock stay at the foot of the screen in every stage. **New York (and any later city) goes through the same three stages**, in its own architecture.
- **Wireframe:** claude.ai artifact "Stand Clear headquarters wireframe" (six phone screens, clickable).

## Screens: phone, tablet, desktop (owner, 21 Dec)

The game must look and play well on desktop and tablets too. Today the app is a phone column capped at 900 px.

| Screen | Building | A room opens as | Jobs |
|---|---|---|---|
| Phone, portrait | Fills the width; counter and dock at the foot | Bottom sheet | One column; Board · Contracts · Carry it as views |
| Tablet, portrait | Same, larger rooms | Bottom sheet, capped width | One column, map taller |
| Tablet landscape, desktop | Left third at full height; the street runs on to the right past neighbouring fronts | A panel docked on the right; the building stays live beside it | Board and map side by side |

- **Neighbours.** On wide screens the neighbouring buildings are the city's front art (the same parts as moving day), drawn paler with no rooms. The front art gets a second use, and the width is never empty.
- **Scaling.** The frame scales to the viewport height on wide screens and to the width on phones. Bays stay equal, so rooms keep their shape. Touch targets are never under 44 px.
- **Keyboard and pointer.** Arrow keys move between rooms, Enter opens, Esc closes. Hover shows a room's live state. Focus rings follow the room outlines.
- **`Sheet.svelte`** becomes a docked side panel at the wide breakpoint, so every sheet in the app gains the desktop layout at once.
- **Art prompts:** `10-art-prompts.md` asks for both portrait and 16:9 compositions.

## Plan for the build (draft, 21 Dec)

**Where today's features go.**

| Today | New home |
|---|---|
| Office › Contracts: today's jobs, rush, long contracts, carry it yourself | Front counter → Jobs screen: objectives as filter chips; Board · Contracts · Carry it as three views |
| Office › In transit: under way, recently delivered | Loading dock → On the way screen, with the telegraph log |
| Ledger: today's objectives | Jobs screen, top |
| Ledger: rank, this week, company history | Counting house (company-wide; a small counter in other cities for that city's week) |
| Ledger: the telegraph | On the way screen, and the strip under the building |
| Company: charters (the ladder) | Counting house, and each unfinished room's sheet links to its charter |
| Company: upgrades | Each in its room: porters' room, depot (cellar), telegraph room, wagon yard, hoist shaft, cold room, leased line (a wall map in the dispatcher's office, or its own room) |
| Company: branch offices, other cities | Map room |
| Company: line medals, milestones | Trophy case |
| Company: Dispatcher rules | Dispatcher's office |
| Company: mail routes | Mail room |
| Company: clients | Parlour |
| Board, Timetable, Almanac (bottom bar) | One Network tab with three views |
| Passport | Stays a tab |
| Settings | The gear in the header, as now |

**Code.**
- `src/lib/game/hq/rooms.ts`: the room registry. Each room: `id`, `scope` (`city` | `company`), `stage` (1–3, the earliest stage with space for it), `opens` (a charter, feature or upgrade, read from the city pack), `attention(state, city)` (a short flag or none), `panel` (a Svelte component shown in the sheet) and `art` (a Svelte SVG component for a bay of a fixed size, finished and unfinished).
- `src/lib/game/hq/frames.ts`: each stage's frame per city pack (bays per floor, where each room sits, the front's style), so a new city brings a frame and art, not code.
- `Building.svelte` draws a frame with its rooms; `RoomSheet.svelte` opens a room's panel in the existing `Sheet`; a plain list view comes from the same registry.
- Routes: `/` the building; `/jobs`, `/on-the-way` full screens with a back arrow; `/network` with three views; rooms are sheets over `/` (deep-linkable as `/#room=porters`). This also splits today's 2,500-line Office page by screen (Phase 2.6).
- Save: `building?: { stage: 1|2|3; station?: string; items?: string[] }` per city (home on the company, offices in their office record); engine version bump. The stage-2 move is free and automatic with the branches charter; the stage-3 move is bought.

**Order.**
1. Restructure without new art: the registry, the routes, Jobs and On the way screens, room sheets holding today's panels, with grey-box rooms like the wireframe. Ship this first: it fixes the endless scroll on its own. **Done and live 21 Dec.** Registry `src/lib/game/hq/rooms.ts` and `frames.ts`; the building, its list, room sheets, Jobs and On the way in `src/lib/hq/`. Rooms are addressed `#/?room=porters` (the hash router reads only the path, so the room rides in a query). Insurance sits in the counting house; the trophy case has the milestones to come, the counting house the dated history.
2. The drawing: frames and room art for Boston, stage by stage (the owner's AI style rounds and the public-domain references first). **Done and live 21 Dec for Boston, with step 3.** After the owner's review: the stages to come no longer drawn faded behind the building (they read as buildings to unlock); a generic city skyline in haze in their place, and the ground below the street cross-hatched on wide screens; the wagons redrawn; the leased line a signal box, not a second map room; no clock on the roof. Three frames (`frames.ts`: the rented room above a shop, the small building, the brownstone downtown), room art in `src/lib/hq/art/` showing the company's live state, day and dusk by the city's clock, scaffolding over the roof, drawn neighbours on wide screens and moving day's fronts in the move's sheet. See `docs/DESIGN.md`, "The building".
3. Stages and moves in the engine (the save field, the free move, the bought move), and the scaffold. **Done and live 21 Dec for Boston (engine 16)**, with the owner's defaults: $14,000 for the move, the first branch free. The branch headquarters stands at can't be closed, by the player or for unpaid rent (`isHeadquarters`, 21 Dec). `building: { stage, station? }` per city; stage 2 free with the branches charter, the old room kept as the first branch (free, at the busiest station, rent as usual; none if the company has a branch there already); stage 3 the `move` action with the Mainline charter, $14,000 (about a week of the income at Mainline in the simulator), into one of the company's branches. No feature is hidden by the stage (a test walks both ladders); the list names every room. Old saves take the stage their charters earned, with no branch added. New York stopped at stage 2 until step 4. See `docs/GAME.md`, "The company's building".
4. New York's frames and art. **Done 21 Dec (engine 17), on staging.** New York's Railroads charter carries `headquarters`, so its stage 3 is bought there at the same $14,000 (a week at Railroads in the simulator: $13,700 to $16,000 across strategies and seeds, Railroads on day 7). Engine 17 gives a New York company (or office) that already held Railroads its headquarters free, as engine 16 did for Boston at Mainline. Three frames: a rented room in a tenement walk-up over a shop, a brick loft of three floors and a cellar, a cast-iron front downtown with a water tower; New York's finishes, roofs, fronts (moving day and the neighbours), sign, sidewalk and skyline. See `docs/DESIGN.md`, "The building". The audits (`scripts/audit/hq.mjs`, `a11y.mjs`, companies from `stages.mjs`) walk both cities' three stages.
5. The working floors (cellar store, wagon yard, map room, boardroom) one at a time, through the simulator.

## Principles (owner)

- **The live trains are the game.** No artificial moves for packages. A floor either shows something that exists, or adds a choice that still plays out on real trains.
- **Big goals, not raw power.** No floor makes trips faster or windows wider across the board. Prestige is mostly cosmetic.
- **Fair to remote players.** Any station can be chosen, with no need to be there. Nothing needs a check-in.
- **Per city, in both directions.** Each city where the company holds a charter can have its own building, as with the per-city improvements.

## The building

- **Where:** the station of the branch the player promotes (any station; branches need no check-in). Moving later costs a fee.
  - Jobs touching it get the branch perks there (quick handling, the branch pay bonus), and it counts as a branch.
  - The building shows on the map at that station, and on the Office screen as the cross-section.
- **When:** from day one, a rented room above a shop. The move downtown (promoting a branch) comes with the Mainline charter (Railroads in New York). Later floors are gated by later charters, as below.
- **Growth:** floors stack up from the ground, and a cellar goes down. The drawing grows as you buy.

## Floors

| Floor | Shows or does | Gate | Price (to tune) |
|---|---|---|---|
| Ground: the counting house | The front counter and clerks. The site and the building's name | Mainline | ~1 week of the income at that stage |
| Porters' room | Shows the Porters level: more men on the benches per level | Bought with the upgrade | — (the upgrade's price) |
| Telegraph room | Shows the Telegraph office level: instruments and messenger boys | Bought with the upgrade | — |
| Cold room | Shows Cold storage | Bought with the upgrade | — |
| Hoist shaft | Shows the Freight hoist; runs through every floor | Bought with the upgrade | — |
| **Cellar warehouse** | **Store and forward.** Take a job after the last train; the cargo waits in the cellar and goes on the first train, with the window starting then. Capacity limited by cellar level. Overnight and early-morning work, timed by the real timetable | Harbor | ~2 weeks |
| **Wagon yard** | **Relief wagons.** Builds on the porter's cart: during a live suspension, your wagons can cover the gap from the building's station or a branch (shorter range than the shuttle bus, no wait for it). Real trouble becomes your edge | Rescue division | ~2 weeks |
| **Map room** | **Jobs between cities**, once the company has an office elsewhere. Each runs on both cities' live networks, plus the railroad between (likely Amtrak's published timetable; there's no official live feed) | Dispatcher rules, plus an office in a second city | ~3 weeks |
| **Boardroom** | **House accounts.** A recurring contract with each client at trust ≥ 6, posted to you alone on set weekdays | Mail routes, plus 3 clients at trust ≥ 6 | ~3 weeks |
| Roof and front | A clock, a sign with the company's name, a flagpole, awnings, a painted wagon at the door | After the ground floor | Cosmetic, a range of prices |

**Items** inside rooms are cosmetic money sinks with no effect: a brass sign, a safe, a portrait of the founder, a model locomotive, a station clock.

## Balance guardrails

- Only the four floors in bold change play. Each opens a choice, and each is still decided by the live trains.
- The building goes into the balance simulator and its CI check, which requires careful play to beat the best fixed strategy by at least 6% in the mid and late game, and always choosing Priority to do about 5% worse than careful play. It must not lift on-time rates across the board.
- Prices are weeks of late-game income, so the building is a goal that lasts after the upgrade shop runs out.

## The drawing (in code)

- An SVG cross-section in the app's engraved style, matching the station stamps: hatching, a cream ground, the house colours. Each floor is a component with its own height, slotted into a frame (cellar, ground, floors, roof), so any combination draws correctly.
- Boston is a Back Bay brownstone with shops at street level (Newbury Street), a bow front and a slate mansard. New York is a SoHo cast-iron front with a water tower and fire escape.
- The light is set by the time of day in the city, and lamps come on at dusk. People in rooms are tiny silhouettes, not characters.
- Performance: static SVG, a few dozen paths per floor. No raster images.

### Art kit: one frame, a theme per city (21 Dec)

Theme board on the wireframe canvas ("One frame, a theme per city", with a Night toggle). The home screen is a **cutaway**: the front is off and the rooms are the view. The closed front is drawn only for moving day (a new stage) and the city switch. Three layers:

1. **Shared frame.** Floor heights, bays (3 a floor), window openings, the cornice band, the sign band, the shopfront, the roof slot and the street strip are fixed for every city. Rooms snap into bays, so room art is drawn once.
2. **Shared rooms, city accents.** Each room (Porters, Telegraph, Cold room, ...) is one drawing with a few swappable details: the line colours on a wall map, the posters, the view out of the window.
3. **City theme.** A small set of parts plus a palette, all on the shared frame:

| Part | Boston | New York |
|---|---|---|
| Cut walls | Brownstone (Back Bay) | Cast iron (SoHo) |
| Rooms | Wallpaper, wainscot | Tin ceiling, painted brick, iron columns |
| Back-wall windows | Square sash | Arched |
| Roof | Slate mansard with an attic room | Flat, water tower |
| Sign | Gilt serif on green, a beam across the front | Cream on oxblood |
| Street | Brick sidewalk, gas lamp | Granite setts |
| Front (moving day, city switch) | Carved hoods, bow front, dormers | Arched windows, fire escape |

Boston is brownstone and New York cast iron so the two never blur (Brooklyn brownstone would). A new city is a new theme (about six parts and a palette), not a new building. Night swaps the sky and lights the glass with one colour. In code: `frames.ts` holds the themes by city pack; `Building.svelte` draws the frame and asks the theme for each part.

### House style (owner, 21 Dec)

Chosen from style round 1 (`design/headquarters/style-round-1/`): **clear line with engraved hatching**. Even ink outlines and flat fills for rooms and props, with strong floor and partition bands so every room reads as a button. Cross-hatching only on structure (cut walls, floor bands, cellar, earth, roof slates), which ties the building to the station stamps. Vector, so it scales to phone, tablet and desktop. Round 2 draws Boston and New York in it, by day and at dusk.

### References and rights

- **Public domain (US: published before 1931).** The Historic American Buildings Survey (Library of Congress; measured drawings and sections of Boston buildings), Sanborn fire insurance maps (Library of Congress), and Boston Elevated Railway material from before 1931. Use them for accuracy and as tracing references.
- **Check each item's licence.** The Leventhal Map Center, Digital Commonwealth and Wikimedia Commons.
- **Avoid** the MBTA's and the MTA's trademarks and current branding.
- **Record everything** in `docs/ART-SOURCES.md` (link, licence, date, how it's used), and credit sources in Settings next to the data credits.
- **AI-generated images:** the owner runs a couple of rounds from written prompts to settle the style. The final art is drawn in code from the chosen direction.

## Save shape

A tiny `building?: { station: string; floors: string[]; items: string[] }` per city, kept in the office record. Engine version bump with an optional field.

## Order

1. After the balance step and the per-city improvements, since prices depend on the new economy.
2. Prototype the drawing (frame plus 3–4 floors) for the owner to see before any mechanics.
3. The building, station choice, display floors and cosmetics.
4. One working floor at a time, each with simulator runs: the cellar warehouse, then the wagon yard, the boardroom, and the map room (which needs the city registry refactor from `08`).
