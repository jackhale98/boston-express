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
- The architecture is a Boston commercial block of the 1880s–1900s: granite or cast-iron front, tall windows, a cornice. In New York the building gets a city-appropriate front (cast iron in SoHo, brownstone trim).
- The light is set by the time of day in the city, and lamps come on at dusk. People in rooms are tiny silhouettes, not characters.
- Performance: static SVG, a few dozen paths per floor. No raster images.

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
