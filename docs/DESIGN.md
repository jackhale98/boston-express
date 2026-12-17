# Design rules

The look is an 1890s express office: ledger-green paper, slate dispatch boards, brass lamps, waybills, rubber stamps and telegraph slips. The logo is a railroad herald: a BX monogram in a lamp-yellow ring on a brass banner. The test for every screen is that it could only belong to this app.

## Tokens

| Token | Day | Use |
| --- | --- | --- |
| Paper | `#dfe6d3` ledger green | Page |
| Ink | `#1d2a23` green-black | Text, rules |
| Slate | `#2f3b3f` | Masthead, tab bar, map frame |
| Lamp | `#f0dc9c` | Anything live: train markers, telegraph |
| Brass | `#a8822f` | Our cargo, focus rings, chart bars |
| Oxblood | `#7d2121` | Stamps, held cargo, closures |
| Harbor | `#34506e` muted navy | Ferry routes, always dashed |

Boats and buses join the map quietly: ferries as dashed navy sailing lines, buses as thin lines in their own colour that appear only when zoomed in (or on a planned route). Each has a toggle beside the Commuter Rail one. A boat placed from the published timetable is drawn as an open lamp and called "timetable", never "live".

Night shift swaps paper to slate and ink to lamp-yellow; it is chosen, not inverted.

Type: two families only. Big Shoulders Display for headings, numbers and stamps; Source Serif 4 for reading, with its italic for telegraph slips. Numbers are tabular everywhere.

## The one bold thing

The line strip: each line drawn as a printed timetable column with trains as lanterns. Everything around it stays quiet.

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
