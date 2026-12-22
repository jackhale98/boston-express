# Design 12: branches that grow

**Built, 22 Dec:** the one level below (an agency, with a freight desk or a baggage room), at the suggested price and rent; changing the room costs $1,000. `docs/GAME.md` (The long game) says how it works.

## What the simulator said (22 Dec), and what it changes

Four companies (two a city) played to day 35, then the same two weeks of trains replayed with different branches. Casual looks in twice a day and fills the depot; regular takes a job every five minutes in two sittings; heavy fills the depot through four. 124 runs in all. Delivery profit doesn't include rent.

**Branches lose money at today's rent.** Change in a day's profit after rent, against one branch:

| Branches | Casual | Regular | Heavy | At $3 a charter: casual | Regular | Heavy |
| --- | --- | --- | --- | --- | --- | --- |
| 4 | -$80 | -$68 | +$192 | +$57 | +$68 | +$329 |
| 7 | -$243 | -$281 | +$245 | +$22 | -$16 | +$510 |
| 10 | -$419 | -$457 | +$352 | -$32 | -$70 | +$740 |
| 13 | -$699 | -$739 | +$302 | -$197 | -$237 | +$804 |

The right-hand columns are the same runs with `RENT_PER_CHARTER` at 3, not 15 (rent doesn't change what is played). The $15 came from everything three branches took in; most of those jobs only took the place of others.

**One more level is enough, with two rooms to choose from.** Four agencies against four plain branches, a day, before any extra rent:

| | Casual | Regular | Heavy |
| --- | --- | --- | --- |
| A third job a day, nothing else | +$130 | not run | +$306 |
| ...and a freight desk (its loads half as big again) | +$495 | +$469 | +$749 |
| ...and a baggage room (a job from or to it takes no depot place) | +$561 | +$175 | +$464 |
| ...and a cold store | +$131 | not run | +$309 |
| ...and a cold store that draws only perishables and VIP | +$52 | not run | +$206 |
| ...and a wagon stand | +$126 | not run | +$300 |
| Three district offices with both rooms, one agency | +$888 | not run | +$812 |

- The cold store and wagon stand add nothing: by then the company owns both at the top level. **Dropped.**
- The district office adds little for a heavy player over agencies with a freight desk ($63 a day for three). **Dropped** for now.
- **Suggested agency: $2,500 and $20 a day more rent**, a freight desk or a baggage room. It pays back in 15 to 26 days, except a baggage room for the regular player, who is rarely short of depot places.

Limits: one way of choosing routes (the quickest), companies five to seven weeks old, two seeds a city.

The rest of this page is the design as first drafted, before these results.

A second thing to do with a branch besides opening the next one: build up the ones that earn. Status: draft, 22 Dec. Nothing is built; every figure here is a starting point for the simulator.

## Why

Two 75-day simulator runs (one bot, one seed a city) opened the 10th branch around day 40 and the 12th around day 67. Over those weeks profit from deliveries rose, but rent rose as fast:

| Boston, a day | Week 5 | Week 7 | Week 9 | Week 11 |
| --- | --- | --- | --- | --- |
| Delivery profit | $2,714 | $2,927 | $3,099 | $3,085 |
| Rent | $466 | $960 | $1,017 | $1,190 |
| Left | $2,248 | $1,967 | $2,082 | $1,895 |

New York's run has the same shape. So late in the game another branch may add little but rent. One bot and one seed can't settle that; the first step below does.

The bot also had about nine jobs to choose from in each session, so more jobs alone would not make a branch worth building up. What it changes about a trip would.

## The three levels

| | Branch office | Agency | District office |
| --- | --- | --- | --- |
| Price | as today ($400, rising with each) | about $4,000 | about $12,000 |
| Limit | none | none | three a city |
| Jobs a day | 2 | 3 | 3 |
| Pay on its jobs | +15% | +15% | +20% |
| Changes there | 1 minute | 1 minute | 1 minute |
| Fittings | none | one | two |
| Rent | as today | about $40 a day more | about $100 a day more |
| Looks like | one floor, a counter | two floors | three floors |

For scale, the 8th branch costs $4,750 and the 12th $10,960.

## Fittings

Each fitting works only for jobs that start, end or change at that branch, so where it goes matters. Each one is a small version of a room the player already knows.

| Fitting | What it does there |
| --- | --- |
| Cold store | Perishables and VIP get a longer window |
| Baggage room | One more depot place, for a job from this branch |
| Wagon stand | Carts to nearby stations when the track is closed |
| Freight desk | Bigger loads from this branch |

A fitting can be changed later for part of its price.

## How it plays

- A tap on a branch in the map room opens its sheet: its picture, the week's jobs, takings and rent, and the next level.
- Closing a branch returns what it does now (40% of the price of the next branch), and 40% of what its levels and fittings cost.
- The headquarters branch doesn't level up: its building already has these rooms.
- Branches already open start at the first level, and nobody loses anything.

## How it looks

The headquarters drawing kit, on a smaller building: the same rooms, sign and brick, in each city's own style. On the map, a branch's mark gains a bar for each level.

## Before building

1. In the simulator, compare stopping at 4, 7 and 10 branches with today's play, over several seeds and both cities. This shows whether late branches pay.
2. Add the levels to the simulator, with a bot that builds up and one that only opens more.
3. Tune prices and rent until an agency pays back in about two weeks, a district office in about four, and neither way of playing is clearly best.

## For the owner to decide

1. Three district offices a city, or no limit? Suggested: three, so the choice of station matters.
2. Can a fitting be changed? Suggested: yes, for part of its price.
