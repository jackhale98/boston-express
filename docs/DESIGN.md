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

- **The bottom bar** (Office, Network, Passport) and the Network's views (Board, Timetable, Almanac) stay put; a room opens over the building as a sheet, docked to the right on a wide screen. Switching jumps straight to the top of the new section if you'd scrolled past it, and the new content fades in for a moment; no long smooth scroll over changing content.
- **Charts** follow the dataviz method: one series in brass, a sequential single hue, values in ink beside the bar end (never paper on brass), no text under 13 px on a 390 px phone, station names wrap rather than truncate, and every chart has "Show as a table".
- **The map** is drawn by the app (no tiles, no WebGL). Zoomed out it shows hubs and terminals only; the game's map is quiet (faint line colours, only your stations and trains), and station names are placed most important first, skipping any that would overlap.
- **Stamps** measure themselves: lettering shrinks to fit its frame (condensing very long names), long names on octagons take two lines, and each picture is scaled to its frame from its own measured extent.
- **The survey map** sits under the lines in a sepia multiply, its edges fade into the paper, and the 1903 button turns it off.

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
