# Design 12: branches that grow (draft for the owner)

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
