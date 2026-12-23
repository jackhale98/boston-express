# 13: New York up to parity (plan for the owner)

Status: gaps 1 to 3 and the almanac (5) are live. Buses, with their charter, clients and objective (4 and 6), were built 23 Dec on the work branch and aren't live yet. What Boston has that New York doesn't, checked in the code and against the live feeds, in the order I'd build it.

## Already level

Art and history for every station (755), the three headquarters buildings, the old survey map, local events, live trains, railroads and ferries, arrivals, delays, and each city's own ladder, prices and improvements.

## The gaps

| # | Gap | What players notice | What it takes |
| --- | --- | --- | --- |
| 1 | **Broken elevators.** The game reads only the MTA's subway alerts, which on 22 Dec listed no elevator outage; Boston's listed 11. | Heavy freight never meets trouble, and the freight hoist has almost nothing to do | Small. The MTA's elevator feed is free and needs no key: 27 elevators were out, all 27 matched to our stations |
| 2 | **Water on the map.** The harbor and rivers are drawn only for Boston. | The map looks unfinished, and boats cross empty paper | Small to medium. Built from OpenStreetMap as Boston's is |
| 3 | **Service by hour** on a station's page. | The section is missing | Small. The timetable is already built for the app |
| 4 | **Regular clients and daily objectives**: 11 and 12, to Boston's 13 and 13. | A little less variety | Small; two of the clients and one objective come with buses |
| 5 | **Almanac.** Boston's also has the longest waits, elevators out the longest, where trains lose time, the fleet, trip planning and the spacing of trains now. | A shorter page | Medium. The live spacing, longest waits and trip planning can come from data we have; the rest needs a source checked |
| 6 | **Buses.** No bus routes, so no Street routes charter: eight charters to Boston's nine. | One less step on the ladder, no street parcels, no cheap way past a closed stretch | Large. The MTA's live bus feed needs a free key |

## Buses, in short

- **Which:** the Select Bus Service routes and the busiest frequent ones, about 20 to 25, as Boston has 25.
- **Where they call:** at subway stations near their stops, and at a few bus-only terminals, so street parcels have somewhere to go.
- **The charter:** Street routes, third on the ladder, as in Boston. Companies already past it are given it, so nobody loses a step.
- **Server load:** the feed covers every bus in the city. Its daytime size and the time to read it must be measured first, against the $5 plan's limits. If it is too heavy, fewer reads or the timetable alone would do.

## Order

1. **First batch:** elevators, water, service by hour.
2. **Second batch:** the almanac sections we have data for.
3. **Third batch:** measure the bus feed, then buses, the charter, their clients and objective, and a balance check in the simulator.

The first batch in the simulator (one company, 28 days, a real morning's 17 outages all month): every charter came on the same day as without them, and the month's profit was 9% higher, from the hoist jobs Boston already has.

## The bus feed, measured (22 December)

The $5 plan can take it. All figures are for the whole city's feed, before keeping only our routes.

| | Evening (9:30 pm) | Morning peak | Limit |
|---|---|---|---|
| Buses on the road, by the timetable | 1,432 | 3,556 | |
| Positions feed | 214 KB | 517 KB (measured at 7:40 am) | |
| Time to read it | 5 ms | 7 to 13 ms (the evening's feed two and three times over) | 30,000 ms a tick |
| New York's `/live` with 480 buses added, compressed | | 30 KB, from 20 KB | |

- **Skip the arrival-times feed.** It is 1.6 MB in the evening and about 4 MB at the peak, and takes some 120 ms to read. Boston's buses go without arrival predictions too.
- **A key first.** The feed answers without one today, but the MTA's Bus Time page says one is required (free, with an account), so it could stop at any time.
- **Positions are fresh:** half are under 15 seconds old, nine in ten under 26.
- **Trips to record:** about 8,300 a day on the routes below.
- **Billed time was the real risk.** Fetch timers left running kept the server awake 15 to 20 seconds a tick, so production and staging together were on course for about 383,000 of the 400,000 GB-seconds the plan includes in a month. Stopping them cut a staging tick from 20.8 seconds to 1.8.

**Routes to start with (24),** the busiest by riders in October 2025 that also link subway stations, favouring those that cross between lines:

- **Manhattan:** M15+, M14D+, M23+, M42, M86+, M96, M101, M60+
- **The Bronx:** BX6+, BX9, BX12+, BX19, BX36
- **Brooklyn:** B1, B6, B35, B38, B41, B82+
- **Queens:** Q25, Q44+, Q53+, Q58, Q60

Left out though busy: Q27, Q26, Q23, Q88 and B46+, which reach at most one subway station, so a parcel has nowhere to change.
