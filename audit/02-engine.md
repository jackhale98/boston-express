# Audit 02: game engine, data fidelity and decision design

Scope: `src/lib/game/engine/*`, `routing.ts`, `delays.ts`, `reliability.gen.ts`, `contracts.ts`, `offers.ts`, the feed layer (`feed.ts`, `gtfsrt.ts`, `schedule.ts`, `live.svelte.ts`, `livewire.ts`), `store.svelte.ts`, and `worker/src/dispatcher.ts` / `worker/src/nyc.ts`. This was a read-only audit: no repository file was changed apart from this report.

Method:
- Read the code.
- Ran the test suite: 28 files, 1,285 tests, all passing.
- Ran three demonstration scripts in the scratchpad (`demo-bugs.ts`, `decision.ts`, `analyze.mjs`).
- Pulled the live `/live` and `/stats` snapshots from the Dispatcher (both cities).
- Ran three small aggregate SQL queries on the D1 `trips` table (it holds only 2026-12-17 and 2026-12-18).
- Made no requests to the MBTA API.

The decision analysis played every job on the real board for 2026-12-15 (a Tuesday) through the engine's own planner:
- at 8:00, 12:30, 17:30, 21:00 and 23:45;
- for three company stages: early (tier 0, no upgrades), mid (tier 4: porters 2, telegraph 1, insurance 1) and late (tier 7: porters 5, telegraph 3, insurance 2, cold 2, wagons 2);
- 244 job-moments and 1,899 route × service candidates in all.

Each candidate's door-to-door time was sampled 400 times with a copy of `delays.ts`'s `missChance` model, using the measured histograms the Dispatcher serves. That turns each candidate into an expected profit, a spread and an on-time chance.

---

## 1. Executive summary

- **The engine is well built, but live data barely shapes the choices.**
  - It is deterministic and well tested. Phone and server run the same `settle()`, and the server re-plans every accepted route itself.
  - The timetable (`schedule.ts`) and measured run-time histograms (`delays.ts`) are used carefully.
  - Live data is used to *move* cargo: real vehicle ids, real stops, express trains that skip a stop, trains that turn back short.
  - Live data is almost never used to *decide*. Route options, minutes, tariff, risk and the full-pay window all come from the timetable, monthly reliability figures and alerts. The current vehicle positions and MBTA predictions play no part.
  - So the same job at the same hour offers the same options on every day without an alert, whether the next Red Line train is 1 minute or 17 minutes away. In D1 on 12-18, the longest gaps at Park Street northbound reached 13 to 27 minutes, and route 1 at Hynes had seven gaps over 20 minutes in the daytime.
- **Live predictions are used in one place only:**
  - the arrival range on the shipment card, on the phone, for Boston, with Telegraph level 1 or more, and only for the leg the cargo is riding now (`store.svelte.ts:303-330`);
  - server push notifications ("running late") never use predictions (`track.ts:210`);
  - New York never gets them, even though the Dispatcher already decodes New York's trip updates.
- **There are real fidelity holes, three of them shown by running the engine:**
  1. A train that drops out of the feed in mid-ride (pulled from service during a suspension) delivers the cargo at its destination, on time, once the leg's planned minutes plus 3 have passed (`movement.ts:618-622`). The scratch demo: a train vanished at the second stop while the line was suspended, and the cargo was delivered on time for full pay.
  2. Catch-up after more than 4 minutes away finishes a riding leg at boarding time plus the leg's *midday timetable* minutes. It does this even while the real train is visible in the feed, stalled short of the stop. It ignores alerts entirely, so cargo "rides" a line that was suspended the whole time (`movement.ts:675-705`; demos 2 and 3). This hits device-only players on every return to the app, and Dispatcher players after any outage.
  3. At rush hour the planner's minutes leave out that crowded trains take fewer crates. The engine (`movement.ts:566`) and the job card's miss gauge (`+page.svelte:465-468`) both apply it; the planner (`planning.ts:254-257`, `withLoads`) does not. Early-game 8 am example (an 8-crate parcels job):

     | | Card shows | Sampled reality |
     | --- | --- | --- |
     | Standard minutes | ~52 min | median 83 min |
     | Spare | 7 min | |
     | Miss gauge | about 97% | |

     The spare bar and the gauge on the same card contradict each other.
- **The service levels do produce distinct, situational outcomes, with two caveats.**
  - For coin-flip trips (standard on-time chance 30 to 70%), priority is the right call in about two thirds of cases.
  - Economy is right when the trip is either certain (beats standard in 70% of cases) or hopeless (86%).
  - The best choice for a given job changes with the time of day for 24 of the 45 jobs seen at three or more hours.
  - Caveat 1: the shape comes almost entirely from fixed structure (porters' minutes, the rush-hour capacity cut, tariff shares), not from today's trains.
  - Caveat 2: priority collapses in the late game. From Porters 4 the porters' change already takes 1 minute (`tuning.ts:80` against `PRIORITY_HANDLING = 1`). Priority is the best choice in only 16 of 85 late-game job-moments, against 44 of 77 early.
  - Also, because the surcharge comes back whenever the delivery is late, priority is a free option whenever being late is likely. The only gamble is "am I sure enough to skip it?"
- **Estimates run optimistic.**
  - The sampled median comes in 3 minutes over the shown estimate (90th percentile +8 to +34 minutes, by stage).
  - The fastest standard route makes full pay 59% of the time at midday for a new company and 73% for a mid-game one. At 8 am a new company makes it 32%. GAME.md's design target is about four in five.
  - The "Safest" label, which comes from `riskFor`, disagrees with the card's measured gauge in 9% of shortlists. Rank correlation is 0.66.
- **New York** inherits the good mechanics but has weaker live fidelity:
  - every MTA alert in the live snapshot was classified `SERVICE_CHANGE`, including "trains are delayed" and "disrupted", so delays and planned work never affect risk or routing;
  - vehicle id is the trip id, so a train whose trip is renamed simply vanishes, and the vanish-to-delivery rule (finding F1) applies;
  - crowding is a fixed hourly average.

The biggest opportunity: put the live state into the decision itself (a live wait for the first train, the current gap, predictions, alerts dropping mid-ride), and let players act while cargo is aboard. Section 6 ranks 13 mechanic ideas; the top five are cheap given what the app already has.

---

## 2. Data flow: live and historical data into the engine

```
                 ┌──────────── HISTORICAL / STATIC ────────────┐
 GTFS (CI) ──► schedule.json (per band headways, run times, first/last, CR & ferry train by train,
               4 real dates train by train, pace[], m[] = measured pace)  ─► schedule.ts (global table)
 Dispatcher trips (D1, 30 d) ─► measured-pace.ts (CI) ─► schedule.m[]
                            └─► foldDay() nightly ─► /stats DelayStats (run & gap histograms, ~90d decay)
                                                        └─► app only: missChance() → job-card gauge
 Monthly published reliability ─► reliability.gen.ts ─► riskFor() (Pareto/labels), tariff "dependable"
 LAMP (performancedata) ─► Almanac history/*.json  ─► NOT used by the engine
                 └──────────────────────────────────────────────┘

                 ┌──────────────── LIVE ────────────────┐
 MBTA V3 /vehicles (15 s) ─► normalizeVehicles (parent stn, prevStop, leftAt, 15-min stale drop)
 MBTA V3 /alerts (60 s)   ─► normalizeAlerts (lifecycle, ends, trips)   ─► + shuttle runs (/schedules)
 MBTA /schedules ferries  ─► timetableVehicles ("tt:" boats where none report)
 MTA GTFS-RT (30 s)       ─► nycVehicles (id = trip id), nycAlerts (effects mostly SERVICE_CHANGE),
                             estimateCrowding (hourly averages)
            │
            ▼  Dispatcher DO (one writer)
   settle(state, tick{vehicles, alerts}, ctx)  every 15 s for players with cargo   ◄── same code ──►  phone (device-only players)
            │                                                                      ▲
            ├─ boarding: boardable(v, leg) STOPPED_AT / just left; crowd → capacity │ /live snapshot every 10 s
            ├─ riding:   reached(), skipped (seen[]), turned (dir/trip change)       │
            ├─ vanish:   !v && boarded > leg.minutes+3  → delivered (estimated)  ◄── F1
            ├─ gap > 4 min: catchUp() → timetable legTiming, leg.minutes, no alerts ◄── F2
            └─ checkTrack → projection() (timetable + vehicle stop index, NO predictions) → push

   Planning (phone; server re-plans on accept):
     plan()/options(): Dijkstra on timetable run times + 0.6×headway waits; avoid suspended/closed
     makeOption(): estimateMinutes (timetable, pace, m) ; riskFor (monthly reliability + alerts)
     withLoads(): trainloads WITHOUT rush/crowd capacity  ◄── F3
     choose(): Pareto on (minutes, tariff, riskFor) ; labels
     job card: missChance(measured histograms, DELAY alerts ×1.25, rush capacity) ; spare bar from minutes
   Shipment card (phone): projection(..., predicted[lot]) ← /mbta/predictions (current leg, Telegraph ≥1, Boston)
```

---

## 3. Findings

Severity: **H** high, **M** medium, **L** low. "Demo" means shown by running the engine (`scratchpad/engine/demo-bugs.ts`).

### Data fidelity

| # | Sev | Finding | Evidence |
| --- | --- | --- | --- |
| F1 | **H** | **A vanished train delivers the cargo, on time.** A riding lot whose vehicle leaves the feed is finished at its leg's end once `leg.minutes + 3` have passed since boarding. A train pulled from service in a meltdown, a vehicle that loses its trip, or a New York trip that gets renamed all hand the player a clean delivery. This erases exactly the real-life drama the game is built on. Demo: the train vanished at a2 with line A suspended, and the cargo was delivered on time for full pay 13 minutes after boarding. | `movement.ts:618-622` |
| F2 | **H** | **Catch-up rewrites what really happened.**<br>(a) A riding leg ends at `boardedAt + (lot.rideMinutes ?? leg.minutes)`. `leg.minutes` is the midday timetable sum, not `rideFor()` with pace and measured pace, so catch-up runs quicker than the planner's own estimates at rush hour.<br>(b) It runs before the tick's vehicle check, so a train still in the feed, stalled two stops short, is ignored (demo 2).<br>(c) It takes no alerts: a lot waiting for a line suspended throughout still rides it and is delivered on time (demo 3).<br>(d) It is applied whenever the gap since the last tick is over 4 minutes: every time a device-only player reopens the app, and on the Dispatcher after an outage, a deploy or a Durable Object restart. | `movement.ts:478`, `675-705` (686, 690-694) |
| F3 | **H** | **Rush-hour capacity is missing from the planner's minutes.** `trainSpace()` applies only the priority multiplier. The engine boards `cap × crowdFactor or conds.capacityMul` (0.75 at rush), and the card's gauge does the same. For a new company (8 crates a train, so 6 at rush) any 7 to 8 crate job is two trainloads at rush, but the shown minutes, spare bar and "early bonus" tag assume one. Early-game 8 am fastest standard: shown 52 min against a sampled median of 83 min; heavy 67 against 92. This explains most of the 8 am on-time collapse below. | `planning.ts:254-283`, `movement.ts:563-566`, `routes/+page.svelte:465-468` |
| F4 | M | **Predictions are used narrowly:**<br>(a) only the riding leg's end, only on the phone, only Telegraph 1+, only Boston (`city.mbta`);<br>(b) requests run one after another, one per riding lot, every 30 s;<br>(c) nothing for waiting cargo ("next train in 4 min") or onward legs;<br>(d) the server's projection, which drives "running late" pushes, never sees predictions, so a push can disagree with the card;<br>(e) `predict()` uses `Date.now()` while the rest uses `serverNow()`. | `store.svelte.ts:303-330`, `track.ts:208-210` |
| F5 | M | **Planning ignores the moment.** The first leg's wait is 0.6 × the scheduled headway (`routing.ts:466-470`, `waitFor`), well calibrated on average: D1 mean waits / mean gaps ≈ 0.63. But a train standing at the platform and a 15-minute gap give the same option, minutes and miss chance. Vehicle positions for the origin are already in memory. | `routing.ts:108-124`, `458-473` |
| F6 | M | **Cancelled trips and skipped stops are only half handled.**<br>- Ferry: whole-day cancellations and cancelled trips are handled (`movement.ts:108`, `feed.ts` `timetableVehicles`).<br>- Commuter Rail: cancelled trips arrive as alerts with `trips`, but they only lower `riskFor`. `legTiming`/`nextTrain` and the projection still count on the cancelled train, so the card says "next train 5:40" for a train that will never come.<br>- Expresses: cargo boards a train that will run through its stop and is then put off at the next stop where that train stops (`reached` → 'skipped' → `offShort`). Faithful, but avoidable: the trip's stop list (from /trips, or predictions' SKIPPED) would let the dispatcher wait for the local. | `movement.ts:139-153`, `600-616` |
| F7 | M | **A train re-planned short is re-planned blind.** `offShort()` calls `plan()` without the day's constraints (no avoidRoutes/avoidStops from alerts), so cargo put off a train that turned back short of a suspension is often routed straight back onto the suspended stretch. It is stranded on the next tick, and is then held or rerouted. Correct in the end, but noisy, with an extra "held" log line. | `movement.ts:211-226` |
| F8 | L | **Ghost and frozen vehicles.** A vehicle whose position has frozen stays in the feed for up to 15 minutes. If frozen as "STOPPED_AT X", cargo can board it, then waits for it to drop out and gets the F1 delivery. A vehicle with no known stop is placed at the nearest station on its route, which can make a yard move look like a stop. | `feed.ts:155`, `nearest()` |
| F9 | L | **Ferries placed by the timetable.** If any boat on a route reports a live position, every timetabled boat on that route is dropped, even sailings with no reporting boat. | `feed.ts` `timetableVehicles` (`reporting.has(s.routeId)`) |
| F10 | L | **The Almanac's history isn't used by the engine.** LAMP segment p10/p50/p90 by hour, station waits by hour and elevator outage history are built nightly. The engine instead uses 2 days of Dispatcher histograms (the `/stats` `days` list holds only 2026-12-16 and -17; many bus, ferry and Commuter Rail series are under the 40-sample threshold and fall back to the published reliability figure) plus monthly reliability. `Blue|0` has 0 run samples while `Blue|1` has 90, which suggests `measureTrip` rejects that direction. Worth a look. | `history.ts` (Almanac only), `delays.ts:150-160`, `/stats` |

### Correctness and robustness

| # | Sev | Finding | Evidence |
| --- | --- | --- | --- |
| C1 | M | **Estimates run optimistic.** On real jobs, the sampled median minus the shown minutes is +3.3 / +3.9 / +2.8 min by stage (early / mid / late), with a 90th percentile of +34 / +16 / +8. The size-biased wait in `missChance` and its run-time draws sit above the planner's point estimate. Players learn that "~52 min" means about 55, and the spare bar overstates the margin. | `routing.ts:709-718` against `delays.ts:203-245` |
| C2 | M | **Two risk models.** `riskFor` (monthly reliability, alert nudges, 0.97 per change) drives the Pareto shortlist and the "Safest" label; the card's gauge comes from `missChance`. Rank correlation is 0.66; the label disagrees with the gauge in 22 of 244 shortlists. The `DELAY` effect lowers `riskFor`, but planning minutes ignore it and the card applies ×1.25. | `routing.ts:728-749`, `854-881` |
| C3 | L | **Two-stop reroute.** After the first drop, a *second* reroute recomputes the target as the first drop, because `lot.legs` was replaced and `lot.leg` reset to 0, so the legs ridden before are gone. That can send cargo back to the first drop. Read from the code; the toy network had no detour to show it in the demo. | `movement.ts:432`, `463-464` |
| C4 | L | **When the day turns.** The code turns the service day at **4 am** (`clock.ts:101-104`, `contracts.ts:33-36`, `feed.ts serviceDayOf`), while GAME.md and three code comments say 3 am. Docs only, but the daily board and leaderboard day hang on it. DST is handled correctly: `midnight = now − hour` matches GTFS's "noon minus 12 h". | as cited |
| C5 | L | **A module-level cache.** `elevatorOutCache` is set by `tick()`. A `catchup` event (sent by the phone) uses whatever city ticked last. | `movement.ts:202`, `477` |
| C6 | L | **Stale docs.** DATA.md describes a direct-MBTA fallback after four minutes without the Dispatcher; the code now throws without `SERVER_URL` and has no fallback (`live.svelte.ts:132`). The staleness badge in the layout is fine. | `live.svelte.ts:128-149` |
| C7 | L | **Server authority mostly holds.**<br>- The server re-plans every accept at its own time, so the tariff charged can differ by a dollar or two from the card. Should be shown as "priced by the Dispatcher".<br>- The server settles players only after a successful vehicle fetch (`dispatcher.ts` `alarm()` order), which is good.<br>- But an *empty* successful response (MBTA returning `data: []`) would trigger F1 for every rider. A sanity check (vehicle count dropped by over 80%: skip this tick) is cheap.<br>- Device-only players are trusted entirely, by design (leaderboards use `checkedSince`). | `verify.ts:57-78` |
| C8 | ok | **What works well:**<br>- Boarding requires the train to be standing at the station, or to have just left after the cargo was ready (`boardable`).<br>- Branch trains are told apart by headsign.<br>- Express run-throughs are detected (`seen[]`), and turn-backs short by direction or trip change.<br>- Ferry sailings come from the timetable.<br>- Shuttle buses are timed from the MBTA's own shuttle schedule.<br>- Night service and last trains go by each line's real timetable.<br>- The determinism story is solid: the same pure `settle()` on phone and server, seeded fragile-crate rolls, server-side re-planning.<br>- Migration runs one step per version and is tested. | |

---

## 4. Decision design, with numbers

Prices as they stand (medians over all candidates):
- the standard tariff is **27%** of the job's pay;
- economy saves **14%** of pay;
- priority adds **9.3%** of pay, refunded if late.

**Which service has the best expected profit** (route × service, from the sampled time distribution and `payAt` with its floor and refund):

| Stage | Economy | Standard | Priority | Priority's share at 8 am / 5:30 pm | Priority's share midday / evening |
| --- | --- | --- | --- | --- | --- |
| Early | 16 | 17 | **44** | 27 of 33 | 11 of 44 |
| Mid | 18 | 26 | **38** | 27 of 35 | 11 of 47 |
| Late | 32 | **37** | 16 | 13 of 37 | 3 of 48 |

**When each level wins** (against standard on the same route):

| Standard's on-time chance | n | Economy beats standard | Priority beats standard |
| --- | --- | --- | --- |
| under 30% (hopeless) | 275 | 86% (cheap salvage: late pay has a floor) | 76% (speed may rescue it; surcharge refunded if not) |
| 30 to 70% (coin flip) | 162 | 21% | **65%** |
| 70 to 90% | 96 | 27% | 25% |
| over 90% (certain) | 60 | **70%** | 0% |

Other measures:
- **How much the choice matters.** The median gap between the best and next-best service on the same route is **5 to 6.5% of pay**. A quarter of cases fall under 2%, where the choice barely matters. The best and second-best *route* differ by **9 to 19%** of pay. Both are big enough to matter and small enough that no option is dominated.
- **It is situational.** The best choice changes with the time of day for 26 of the 45 jobs seen at three or more hours (24 by service).
- **The shortlist is good.** It contains the overall best candidate 95 to 97% of the time, and shows 3 to 4 options. But 136 of the 894 options shown were already too slow for full pay.
- **Fastest standard, on-time chance** (target about 0.8):

  | Stage | 8 am | 12:30 | 5:30 pm | 9 pm | 11:45 pm |
  | --- | --- | --- | --- | --- | --- |
  | Early | 0.32 | 0.59 | 0.38 | 0.55 | 0.53 |
  | Mid | 0.53 | 0.73 | 0.61 | 0.70 | 0.68 |
  | Late | 0.72 | 0.87 | 0.76 | 0.87 | 0.86 |

  By kind (mid stage): bulk **0.00** (16 to 28 crates are always more than one train; windows ignore trainloads, so bulk is a priority-only job); mainline 0.98; perishables 0.56.

What this means:
1. **The three levels describe a sensible decision rule:** economy if it's certain or hopeless, priority if it's a coin flip. But the player can't see which zone they are in from the card: the minutes are optimistic (C1, F3) and the gauge is the only honest signal. Showing **expected pay** (or "pays about $X, $Y if late") beside each option would make the trade-off legible without adding new mechanics.
2. **The zones come from structure, not from today.** What decides each option is porters' minutes, the rush-hour capacity cut, the crate count against train space, and the tariff shares. Live data enters only afterwards, as noise. The owner's "real choices from live data" needs live inputs at decision time (section 6, ideas 1 to 3).
3. **Priority needs a late-game identity.** From Porters 4 it offers no time saving. What remains is double space, a place on packed trains and half the cracking, and with late-game capacity that rarely matters. Options: priority holds a connection (the Commuter Rail or ferry waits up to N minutes for the feeder, using predictions), or priority means "first call on live re-routing" (idea 2). The refund-if-late also removes all downside when lateness is likely. Pricing the cover from the live miss chance (idea 4) turns it into a real bet.
4. **Economy is clean and readable**: cheap, 3 minutes a leg, more cracking. Its "salvage" use (hopeless jobs) is legitimate but reads as a loophole. Consider letting the late-pay slope depend on the service level.

---

## 5. Second city (New York): does fidelity hold up?

| Aspect | Boston | New York | Effect |
| --- | --- | --- | --- |
| Vehicle feed | MBTA V3, stable vehicle ids, real `STOPPED_AT` and GPS | GTFS-RT, **vehicle id = trip id** (`gtfsrt.ts:437`), positions derived from stops | "Turned back short" by trip change can't fire; a re-signed or renamed trip vanishes, giving the **F1 free delivery** |
| Alerts | Typed effects (SUSPENSION, SHUTTLE, DELAY…) with `ends`, shuttle timetable | `nycAlerts` maps only NO_SERVICE→SUSPENSION and SIGNIFICANT_DELAYS→DELAY; everything else → `SERVICE_CHANGE` (`gtfsrt.ts:544`). **All 32 alerts live at 2 am Saturday were SERVICE_CHANGE**, including "trains are delayed" and "disrupted in Manhattan". | Delays and planned work never touch risk, routing, the disruption allowance or "held"; cargo just waits for trains that aren't coming. The MTA's Mercury extension (`alert_type`: Delays, Part Suspended, Stops Skipped, Express to Local…) would classify them. |
| Predictions | Shipment card, Telegraph 1+ | **None**: `predict()` is gated on `city.mbta` (`store.svelte.ts:306`), although the Dispatcher already builds `nycDepartures` from trip updates | Telegraph's "live predictions" do nothing in New York |
| Crowding | Per-car occupancy from the feed (some lines) | Hourly average by line from turnstile counts (`worker/src/nyc.ts:219`) | "Packed train" decisions are fixed by the hour, not live |
| Measured histograms | 2 days, many series thin | 2 days; 57 of 92 line-directions reach 40 run samples | Similar; both lean on the fallback |
| Reliability | MBTA monthly by mode | MTA "riders >5 min late" (journey-based) | Different meaning, the same use |
| Shuttle buses, buses | Shuttle timetable, frequent buses | No bus mode in the network, no shuttle runs; `ctxFor('nyc')` passes no `offRoutes` or `shuttles` | Weekend shuttle-bus work strands cargo unless the company has Wagons |
| Clock | `bostonClock`, `America/New_York` hard-coded (`meta.ts:127`, `schedule.ts:190`) | Same time zone | Works by coincidence; `CityPack.timezone` exists but nothing reads it. A third city in another zone would break. |
| Boston-only content in the engine | `DEFAULT_RELIABILITY` (Boston lines), `routeFamily` regexes, Foxboro and `place-sstat` live jobs, the Winter Street passage | New York lines fall through to defaults, which is harmless | Only live jobs are affected: New York has no Foxboro-style event job, and its packed-train jobs come from estimated crowding |

Verdict: in New York the movement mechanics and the decision structure carry over, but the live-data story is clearly weaker (alerts, predictions, crowding, vehicle identity). Two fixes would close most of the gap: classify MTA alerts by Mercury `alert_type`, and give vanished vehicles a defined outcome (F1). Feeding New York trip updates into `predicted` is small, because the Dispatcher already parses them.

---

## 6. Mechanic ideas: live and historical data as real choices

Ranked by value against cost. "Have" means the app already has the data in memory or on the server.

| Rank | Idea | Data (have?) | Player decision | Cost | Fit |
| --- | --- | --- | --- | --- | --- |
| 1 | **Live first train.** Each option's first wait and minutes come from the vehicles approaching the origin and MBTA predictions: "Red in 1 min, then a 14-min gap" or "Orange train at the platform now". Recompute the miss gauge with that wait in place of the drawn one. | Have: vehicles in `/live`; `/mbta/predictions?filter[stop]` is already used on station pages | Take it now on the line with a train coming, or the "faster" line in a gap; the options really change from minute to minute | M | Excellent: fixes F5 and makes the board feel live |
| 2 | **Pull the cord (live reroute aboard).** When an alert drops, a prediction slips past N minutes, or the train sits for X minutes, the shipment card and a push offer: stay aboard, get off at the next stop and reroute (priced), or switch to priority at the next change. A countdown until the next stop. | Have: alerts, `lot.seen`, predictions (Boston) | Commit or bail mid-trip under uncertainty: the "drama of real delays" made playable | M | Excellent: reuses `offShort` and `reroute`; Dispatcher rules can automate it in the late game |
| 3 | **Split the lot (hedge).** Send part of the crates by a second route or train; pay is by crate on arrival (each lot paid by its own time), or a bonus if the first lot makes the window. Costs a second boarding fee. | Have: the engine already supports several lots per shipment | Diversify against one line's meltdown and pay for it; a big lever for consignments and bulk | M | Good: lots exist, but pay needs a per-lot formula |
| 4 | **Delay cover quoted live.** Replace priority's flat refund with a premium priced from `missChance` at take-time: "Cover the full pay for $6 (31% chance of missing)". The premium jumps when an alert lands; Insurance levels discount it. | Have: `missChance`, alerts | A real bet: the player's read of the network against the quoted odds; the decision stays alive in the late game | S to M | Very good: fixes "priority is a free option", gives the Telegraph and Insurance upgrades a clear purpose |
| 5 | **Connection gamble.** For Commuter Rail and ferry jobs, show "makes the 5:42 Providence train if the Red runs to prediction (68%)". If it misses, the next train is an hour away. Priority (late game) can *hold* the connection up to 3 minutes. | Have: `nextTrain`, predictions | Ride a tight connection for a big job, or take the slower sure route | M | Good: gives priority a late-game identity |
| 6 | **Delay replay and drama log.** On delivery, a strip shows what really happened: "Held 9 min at JFK/UMass (real), the 08:14 Ashmont"; push when the cargo's real train is held. A "survived" medal for real meltdowns. | Have: `lot.seen`, the recorded trips in D1, `margin[]` | Emotional payoff; teaches which lines bite | S | Excellent: cheap; reuses `MarginChart` |
| 7 | **Wait for an emptier train.** At the platform: board the packed train now (risk being left behind, crates split) or wait for the next, using live occupancy (Orange and Red cars report it). | Have: `carriages[].pct` (some lines) | A short-term bet on the headway; turns the crowd rule into a choice | S | Good; New York only by estimate |
| 8 | **Hour-by-hour forecast on the job card.** From the Almanac's LAMP segments (p10/p50/p90 by hour): "Green-B at 5 pm: 1 in 4 trips run 10+ min long". Use it for `missChance` where the Dispatcher's history is thin. | Have (built nightly, unused by the engine) | Choose when to take a job, or wait an hour for a steadier line | S | Good: also fixes F10's thin samples |
| 9 | **Booked departures (futures).** Reserve a specific Commuter Rail train or ferry sailing for a job that starts later; the window is tied to that train; a cancellation alert refunds or penalises. | Have: `nextTrain`, alerts with trips | Plan ahead; a planner-and-tracker crossover | M | Good, ties to the trip-planner goal |
| 10 | **Programmable dispatcher rules (late game).** "If a delay alert lands on my line, reroute; if the miss chance tops 40%, buy cover." Extends the existing rules. | Have | Strategy for players who play many times a day; depth in the late game | M | Good |
| 11 | **Pay that floats with the network.** Tariffs and pay move with live trouble: an Orange delay alert makes Orange 20% cheaper and its jobs pay 30% more (rescue-lite, without the charter gate). | Have | Ride trouble for profit or avoid it | S | Medium (economy agent should weigh it) |
| 12 | **Morning forecast.** Predict before 9 am whether a named line will have a delay alert by 6 pm, or the Red Line's on-time share today; settled against the real alerts and trips. | Have (alerts, D1 trips; LAMP history for odds) | Fantasy-sports-style daily hook, the same for every player | S to M | Side mode; good for daily return |
| 13 | **Car-number spotting.** Collect the real car numbers that carried your cargo (new Orange and Red cars, Type 10s, Commuter Rail cab cars); sets for each line. | Have: `label`, `carriages[].label` | Collecting; reason to follow particular trains | S | Medium: collection layer (balance agent) |

Patterns behind these ideas, from other games and products:
- **Commitment under live uncertainty**, with a chance to act again mid-trip: flight-tracking and air-traffic games; Mini Metro's in-play reroutes.
- **Priced risk instead of fixed rules:** prediction markets; insurance mechanics in logistics games such as Euro Truck's cargo damage or OpenTTD's time factor.
- **Diversifying across carriers:** portfolio hedging in trading games such as Offworld Trading Company.
- **Real events as rare, collectible drama:** Pokémon Go's weather boosts, sports apps' live moments.
- Subway Builder is the closest live-data game found. It uses live data for congestion, not for player bets, so the betting angle is open ground.

---

## 7. Recommended next steps

| Step | Effort | Impact |
| --- | --- | --- |
| **Fix F1:** a vanished vehicle unloads at its last seen or next stop (`lot.seen`, `prevStop`) and the cargo is held ("train taken out of service"), with an option to reroute. Treat a mass vanishing (over 80% of vehicles gone) as a bad feed and skip the tick. | S | H |
| **Fix F3:** `trainSpace()`/`withLoads()` take the hour's capacity cut (and live crowding for the first leg), so minutes, the spare bar and the gauge agree. Review bulk windows against trainloads. | S | H |
| **Fix F2:** catch-up first hands riding lots whose vehicle is still in the feed back to the live tick; uses `rideFor()` (pace × measured pace); honours alerts present at return (hold, or route around them); prefers the D1 recorded trips (the Dispatcher has them) to replay what actually happened. | M | H |
| Show **expected pay per option** (from the sampled distribution) and switch the "Safest" label to the measured gauge (C2). Bias the estimate toward the median (C1). | S | H |
| **Idea 1 (live first train)** and **idea 6 (delay replay)** | M / S | H |
| **Idea 4 (live delay cover)** replacing the flat priority refund, with a late-game identity for priority (idea 5's connection hold) | M | H |
| New York: classify alerts by the MTA Mercury `alert_type`; feed New York trip updates into `predicted`; read `CityPack.timezone` instead of a hard-coded `America/New_York` | M | M to H (New York) |
| Predictions: run requests in parallel (or use one `filter[trip]=a,b,c` request); include waiting lots and onward legs; let the server use predictions for push notifications | S to M | M |
| **Idea 2 (pull the cord)** | M | H |
| Feed the Almanac LAMP segments into `missChance` where the Dispatcher has few samples (idea 8); look into `Blue|0` having no run samples | S | M |
| Commuter Rail cancellations by trip in `nextTrain` and the projection (F6); `offShort` re-plans with the day's constraints (F7); two-stop reroute target (C3); doc fixes (C4, C6) | S each | L to M |
| Run `scripts/backtest.ts` once D1 has 7 or more days, to calibrate `missChance` (only 2 days exist today) | S | M |

---

## 8. Open questions

1. Should a real meltdown ever cost the player, or only delay them? Fixing F1 and F2 makes real disruption bite. Insurance and the disruption allowance soften it, but the owner should choose how harsh it gets.
2. Device-only play: should catch-up stay a "dispatcher's estimate", or should the app ask the Dispatcher for the recorded trips of the time away (the server has them for every player)?
3. Is the 4 am service-day turnover intended (the docs say 3 am)? It decides when the daily board and leaderboard day change.
4. Priority's role in the late game: holding connections, first call on live reroutes, or retire it into a priced-cover system?
5. Should the job card show money (expected pay) rather than only minutes and a miss percentage? It would make the three levels obvious, and might make choices feel solved.
6. In New York, is the Mercury extension decoded anywhere today? If not, is it acceptable to add it to `decodeFeed`?
7. Should "lots" become a player-facing concept (idea 3), or stay an engine detail for capacity splits?

Scratch artefacts (not in the repo): `/tmp/claude-0/s/616277899820/scratchpad/engine/demo-bugs.ts`, `decision.ts`, `analyze.mjs`, `an2.mjs`, `decision-{early,mid,late}.json`, `stats.json`, `stats-nyc.json`, `live.json`, `live-nyc.json`.
