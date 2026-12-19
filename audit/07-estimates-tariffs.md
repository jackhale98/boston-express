# Audit 07: Estimates, tariffs, windows and pay

Scope: how a job's travel-time estimate, tariff, full-pay window and pay are calculated, how they differ by mode and service level, and how they compare with what the engine settles. Files: `routing.ts`, `engine/planning.ts`, `engine/pay.ts`, `engine/tuning.ts`, `delays.ts`, `engine/movement.ts`, `engine/track.ts`, `contracts.ts`, `schedule.ts`, and the Office page (`src/routes/+page.svelte`).

This was a read-only audit: no repository file was changed apart from this report. The scripts and raw outputs are in `/tmp/claude-0/s/616277899820/scratchpad/estimates/` (listed at the end).

Method:
- Read the code.
- Ran the engine's own planner on 7 hand-picked jobs (one per mode) at midday, 5:30 pm and 9 pm, with an owner-like company (`examples.ts`).
- Built a harness (`sim.ts`) that plays every route × service candidate the engine offers on real Boston boards:
  - 9 moments (Tue/Wed 15–16 Dec at 8, 9, 12:30, 14, 17:30, 18, 21; Sat 13:00; Sun 11:00);
  - 3 company stages, 375 job-moments and about 3,300 candidates;
  - 240 samples each, under the current rules and under the proposed model.
- Ran two timing calibrations. "D1" is the engine audit's sampler, built from the Dispatcher's measured histograms. "Owner" is rescaled so that the median trip beats its estimate by about 3.7 minutes, as in the owner's real play.

---

## 1. Executive summary

**Your suspicion is right.** Choices feel low-stakes because of how tariffs and windows are calculated. The routing itself is not the problem. Three things combine:

1. **Tariffs don't grow with pay.**
   - A tariff is a dollar amount set by kilometres and mode (`routing.ts:673-706`).
   - Pay is the base pay times a stack the tariff never sees:
     - on-time bonus 1.2–1.45;
     - reputation +0.2 and trust +0.2;
     - medals, branches and stamps;
     - rush ×1.15.
   - For a late company, on-time pay is about 1.9× base pay. So a tariff that is 27% of base pay early on is about 13% of what the late company is paid. Economy (0.55×) brings it to about 7%.
   - This is exactly your ledger: $1,125 of tariffs against $10,750 of pay, 10.5%.
   - In the harness, the fastest standard route's tariff falls from 27% of on-time pay (early) to 18% (late). The best choices cost 12–14% late.
2. **Missing the window costs about 37% of pay.**
   - At Telegraph 3, on-time pay is 1.35×. Late pay starts at 0.85×.
   - So one point of miss chance is worth about 0.37% of pay.
   - The whole economy discount (about 6% of pay late) buys only about 16 points of risk. Route price differences (median 3% of pay) buy almost none.
   - **Time is the only axis that matters.**
3. **Windows and estimates are not built from the same distribution as the trip.**
   - The window is the fastest route's timetable minimum at weekday midday, with 3-minute changes, times the cargo's allowance, plus 3 (`contracts.ts:112,126`).
   - Cold storage (+40% at level 2), trust (+10%), an hour allowance and the porters' share are then added.
   - In the harness, the fastest standard route's on-time rate under current rules ranges from **38%** (new company, weekend, D1 timing) to **99%** (late company, midday, owner timing).
   - Your company sits at the easy end: spare at take 7 minutes, at delivery 10.5, 93% on time.

**The gauge disagrees with real play.**
- The engine audit's simulator found trips running about 3 minutes slower than their estimates. Your deliveries came in about 3.7 minutes quicker.
- Both are consistent with the code:
  - The planner's wait (0.6 × the scheduled headway) is close to a random arrival.
  - The gauge draws its waits from two days of Dispatcher gap histograms, which are inflated by missing trip records. It also adds a 12% "left behind at rush" that the engine never applies to a load that fits.
  - Your quicker deliveries most likely come from taking jobs when a train is already in sight, which the quote ignores. That needs live data to confirm (section 4).

**Twelve mismatches** between the card, the gauge, the window and the engine are listed in section 3. The worst:
- **Economy's 3-minute wait is added after the timetable lookup** (`routing.ts:815`). On Commuter Rail or a ferry, the card can say "~57 min, 42 min to spare" while the gauge says 100% miss: economy misses the train and waits an hour.
- **Board pay understates real pay** by about 24% for a late company (`+page.svelte:144`).
- **Rush-hour capacity** is missing from the planner (F3 again).
- **The in-transit spare drops by a minute every minute** the cargo waits on the platform (`track.ts:76-81`). This explains why 11 of your 45 shipments dipped below zero and then recovered.

**Proposal: one `quote()` used everywhere**, plus tariffs priced as a share of the job's value.
- `quote()` gives an arrival distribution from timetable, measured pace, live first train, crowding and trainloads. The card, the gauge, the Pareto shortlist, the window, the projection and catch-up all use it.
- **Value tariff:** 25% of the quoted on-time pay × a route index (mode, distance, peak) × service.
  - Bus routes cost about 13% of pay, the Green Line about 15–28%, heavy rail about 25–40%.
  - Commuter Rail costs 27% on a mainline job and 40–60% in town. Priority costs 1.2× plus priced delay cover.
- **Window:** a quantile of the company's own fastest standard quote, by cargo tightness (0.65 / 0.75 / 0.85), plus half of what upgrades save.
- **Service levels:**
  - Economy waits 4 minutes, skips crowded trains and has a freight cut-off for railroads.
  - Priority makes half-time changes, holds railroad and boat connections for 3 minutes, and buys 50% delay cover priced from the quote. This replaces the free refund.

**Results** (oracle "careful" player against the best fixed strategy, per job; full tables in section 7):

| Calibration | Rules | Early | Mid | Late |
|---|---|---|---|---|
| Owner | Current | +7.6% | +4.7% | **+1.9%** |
| Owner | Proposed | +5.7% | **+10.4%** | **+8.3%** |
| D1 | Current | +4.6% | +4.3% | +4.7% |
| D1 | Proposed | +8.2% | +9.7% | +6.6% |

- Under the current rules the late game collapses: economy is best for 62% of job-moments, and the careful player beats "always economy" by 1.9%. This matches your two days of play.
- Under the proposal, each service level wins in recognisable situations:
  - economy on weekends and with slack;
  - priority at rush and for bulk;
  - standard at midday.
- The fastest standard route makes full pay 74–92% of the time in every stage and hour, **under both calibrations**: the window follows the trip, not the timetable minimum.
- The cost: profit per job falls by about 15–20%. Tariffs become a sink that grows with income, which the balance audit asked for. Upgrade prices or base rates need retuning alongside.

---

## 2. How the numbers are made today

### 2.1 The estimate, per component

`makeOption()` (`routing.ts:806-836`) → `estimateMinutes()` (`709-718`) → `legTiming()` (`131-144`), then `withLoads()` and `withLastCall()` (`planning.ts:264-297`).

| Component | Subway (Red, Orange, Blue) | Green Line | Mattapan | Commuter Rail | Ferry | Bus and Silver Line | Cart or passage (walk) |
|---|---|---|---|---|---|---|---|
| Ride | Timetable hop minutes (`runMinutes`, midday stopping order) × `pace[band]` × measured pace `m[band]` (`rideFor`, `routing.ts:200-206`). Red m = 1.01–1.09, Orange 0.96–1.0, Blue 0.95 | Same; m = 0.95–1.01 | Same; m = 0.85 | That train's own timetable time × m (`legTiming`, `routing.ts:138`) | That sailing's time (m absent → 1) | Timetable × pace × m (route 1: 1.06; 39: 1.02; 743: 1.15–1.19; 741: 0.9). Otherwise `legMinutes` 4.3 min/km + 1 | `legMinutes(km, 'walk')` = 14 min/km + 1, minimum 3; Winter Street passage 4 min (`routing.ts:344`) |
| Wait for first train | 0.6 × the scheduled headway for that band, all accepted routes pooled (`waitFor`, `routing.ts:99,108-124`). On the 4 dated days: max(0.6 × gap, minutes to next) | Same; pooled across B/C/D/E on the trunk (e.g. Gov't Ctr→Park: 8 min headway → 1.2 min wait) | Same (9 min headway → 5.4) | **Exact** wait to the next scheduled train (`nextTrain`) | Exact next sailing | 0.6 × headway | 0 |
| No timetable | `WAIT` table: 5 / 7 / 7 / 40 / 30 / 8 (`routing.ts:82`) | | | | | | |
| Change | Porters' handling `max(1, 5 − porters)` (`tuning.ts:80`): 5, 4, 3, 2, 1 min; priority min(1, handling); own branch 1 (`movement.ts:18-23`) | | | | | | Same handling either side of a cart |
| Economy | + `ECONOMY_WAIT` 3 min × number of legs, **added after the timeline** (`routing.ts:815`) | | | | | | Counts as a leg |
| Load larger than a train | + (trainloads − 1) × a full headway on the worst leg (`planning.ts:264-283`). Space = (8 + 4 × porters + charter) × `CAPACITY_MUL` (1, 1, 1, 1, **2.5** ferry, **0.4** bus) × 2 for priority. **No rush or crowd cut** (F3) | | | | | | |
| Snow | + leg minutes × `SNOW_SLOW` (0, 0.1, 0.1, 0.05, 0.1, 0.35, 0.2) | | | | | | |
| Night | Next morning's first train where the timetable shows the line closed (`legTiming` 139-141); `lastTrains` flags close or missed connections and adds 0.25–0.9 to `risk` (`planning.ts:285-297`) | | | | | | |
| Telegraph | No effect on the estimate. Only on the in-transit range: ± `etaSpread` 35 / 20 / 15 / 12 / 10 / 8%, × 0.6 with predictions (`tuning.ts:115`, `track.ts:91`). Predictions only on the phone, Boston, riding leg | | | | | | |

`risk` (the Pareto axis and the "Safest" label) is a separate model: monthly reliability, alert nudges and 0.97 per change (`routing.ts:728-749`). Economy adds 0.03 per rail leg and priority multiplies by 0.75 (`818-819`). The card's percentage gauge is a third model: `missChance()` (`delays.ts:221-265`), which effectively returns P(arrival > window).

### 2.2 The tariff, per component

`tariffFor()` (`routing.ts:691-706`) then `makeOption()` (`820-830`):

```
leg     = boarding[mode] + perKm[mode] × km(leg) × (0.7 + 0.35 × reliability)    (walk: × 1)
tariff0 = round((Σ legs + $1 × changes) × 1.25)                                     (TARIFF.scale)
base    = tariff0 × max(1, crates / 10)                                             (TARIFF_CRATES floor)
economy = round(base × 0.55);   standard = base
priority = standard + max($3, round(10% × basePay))    (refunded if late)
```

| Mode | Boarding | Per km | Per km × scale | Notes |
|---|---|---|---|---|
| Subway | $1 | $1.50 | $1.88 | The dearest per km |
| Green Line | $0.50 | $0.85 | $1.06 | |
| Mattapan | $0.50 | $0.595 | $0.74 | Priced as light × 0.7 |
| Commuter Rail | **$9** | **$1.00** | $1.25 | Cheaper than subway beyond 16 km. The header comment says "fastest per km and dearest" (`routing.ts:669-672`); it isn't |
| Ferry | $3 | $0.40 | $0.50 | |
| Bus, shuttle | $0.50 | $0.50 | $0.63 | |
| Cart | **$3** | 0 | $3.75 flat | A 300 m cart costs more than a 3-stop Red Line hop |
| Change | $1 | | $1.25 | |

The "dependable line" factor runs from 0.96 (bus, reliability 0.74) to 1.03 (0.94): a ±3.5% effect, too small to notice. Charters take 6% per level off the chartered line. A reroute charges 50% of the new legs' tariff (`movement.ts:462`).

### 2.3 Window and pay

- **Board window** = round(bestMin × kind allowance (0.85–1.3) × `WINDOW.mul` 1 + `WINDOW.add` 3) (`contracts.ts:126`).
  - bestMin = `estimateMinutes(legs, 3)` at weekday midday on the board graph (rail, plus bus or ferry for street or harbor jobs), including the 0.6 × headway first wait.
  - Consignments add 9 minutes per extra 8-crate trainload (`contracts.ts:223`). Rush jobs: ×1 + 4. Starter: 1.5× + 6.
- **Company window at take** = window × snow 1.25 × (1 + 0.2 × cold) for perishables and VIP × 1.1 at trust 6, − porters' share, + `disruptionAllowance` (`movement.ts:315-321`, `reducer.ts:74-78`).
  - Porters' share: half of (3 − handling) per change if quicker; all of it back if slower.
  - The allowance is quickTrip(now) − quickTrip(midday), only when it is 3 or more, plus minutes for trouble already present, capped at the window (`planning.ts:185-209`).
  - `forCompany` shortens bestMin and the window where buses, boats or carts beat the board (`movement.ts:331-353`).
- **Pay** = basePay × timeFactor × (1 + rep + local + trust + branch + medals + rush) × payMul × cracks (`pay.ts:195`).
  - basePay = rate × crates × max(10, bestMin) / 9 (`pay.ts:169-173`).
  - timeFactor: 1 + bonus + 0.1 if within 75% of the window; 1 + bonus if on time; then 0.85 sliding to the floor over decay × window (`pay.ts:160-166`).
  - bonus = 0.2 + 0.05 × Telegraph; floor = 0.25 + 0.15 × Insurance.
  - **Telegraph raises the cost of lateness**: the step from on time to late is 29% of on-time pay at Telegraph 0 and 41% at Telegraph 5.
  - Insurance pays back 30% per level (up to 90%) of the non-priority tariff when the delivery takes more than twice the window (`pay.ts:197`).

### 2.4 Worked examples

The owner-like company: tier 5, porters 4 (1-minute changes, 24 crates a train), Telegraph 3, Insurance 3, Wagons 3, Cold 2, rep and trust maxed. "On-time pay" = basePay × 1.35 × 1.4. Tuesday 15 December. Output from `examples.ts` and `proposed-examples.ts`.

**A. Heavy rail: 6 parcels, Harvard → Andrew, 12:30.**
- Estimate: Red, wait 3.0 (5 min headway) + ride 17.2 (17 × 1.0 × 1.01) = **20 min**. Window 25 (20 × 1.1 + 3), spare 5. Gauge 11%.
- Tariff: (1 + 1.5 × 8.4 km × 0.987) × 1.25 = **$17**. That is 80% of base pay ($21) and 42% of on-time pay ($40).
- Economy: $9, 23 min, spare 2, gauge 35%. Priority: $20, 20 min (no time saved at porters 4), gauge 11%.
- Proposed: index 1.01 → standard $10, economy $5, priority $12 + cover. That is 25% of on-time pay.

**B. Green Line: 6 perishables, Boston College → Park Street, 12:30.**
- Estimate: Green-B wait 4.8 + ride 44.1 = **49 min**.
- Window: posted 50, **70 for this company** (cold ×1.4). Spare 21, gauge 4%.
- Tariff: (0.5 + 0.85 × 9.6 × 0.976) × 1.25 = **$11**, 7% of on-time pay ($148).
- The same distance as A costs 7% instead of 42% of pay, because the slow line raises bestMin and therefore pay. The tariff ignores that.
- Proposed: index 0.65 → $24 standard (16%), $12 economy.

**C. Mattapan trolley + Red: 8 heavy, Mattapan → Downtown Crossing.**
- At 12:30: Mattapan wait 5.4 + ride 9.5 (11 × 0.86), change 1, Red wait 6.0 + ride 17.2 = **39 min**. Window 47 (48 − 1 porters' share), spare 8, gauge 16%.
- Tariff: (2.91 + 13.45 + 1) × 1.25 = **$22**.
- Alternative: bus 31 → Orange, 43 min, $20, gauge 24%.
- At 5:30 pm, economy on the bus route shows 50 min against a 47-minute window: **100% miss**.
- Proposed at midday: Mattapan+Red index 0.93 → $32 (23%). Bus+Orange 0.89 → $31. At rush, peak pricing makes Mattapan+Red $43 (27%).

**D. Commuter Rail: 12 mainline, South Station → Framingham.**
- Board bestMin **87** = 0.6 × 55-min headway (33) + 54 ride. Window 99.
- At 12:30 the next train is 25 minutes away: **74 min**, spare 25. At 5:30 pm: 44 min, spare 55. At 9 pm: 54 min, spare 45.
- Tariff: (9 + 1.0 × 33.6 × 0.997) × 1.25 = $53, × 1.2 (12 crates) = **$64** (22% of on-time pay).
- **At 9 pm, economy shows "57 min, 42 spare" next to a 100% miss gauge.** The engine holds economy cargo 3 minutes at the door (`movement.ts:293`), the train goes, and the next one is too late. The card adds 3 minutes after timing the train (`routing.ts:815`).
- Proposed: index 1.10 → $78 standard (27%), $39 economy.

**E. Ferry: 20 harbor, Hingham → Park Street, 12:30.**
- F2H ferry wait 30 (0.6 × 60) + sail 55, Blue 4.8 + 2.8, Green 1.2 + 2.0, plus 2 changes = **98 min**. Window 131, spare 33.
- Tariff: (10.62 + 1.99 + 0.91 + 2) × 1.25 = $19, × 2.0 (20 crates) = **$38** (16%).
- The shortlist also offers a 185-minute F1 route with two carts and a **100% gauge, labelled "Safest"**, because `riskFor` says 0.23 (C2 in the engine audit).
- Proposed: index 0.56 → $33 (14%).

**F. Bus and Silver Line: 3 street, Nubian → Courthouse.**
- At 12:30: SL5 (751) wait 6.6 + ride 23.0, change 1, SL1 (741) 1.9 + 1.8 = **34 min**. Window 42, spare 8, gauge 16%.
- Tariff: (2.31 + 0.84 + 1) × 1.25 = **$5**, floored to the 10-crate price (it would be $1.50 for 3 crates).
- At rush: the fastest route (23 → Orange → Red → 746, 3 changes) is 30 min at $16, the cheapest 33 min at $5. Both show a 9–10 minute spare.
- Proposed: index 0.52 → $6 (13%). The rush 4-leg route index 1.59 → $23 (40%).

**G. VIP: 2 crates, Kenmore → Downtown Crossing.**
- Posted window 21 (0.85 × 21 + 3); **29.4 for this company** (cold ×1.4).
- Green-C, cart through the Winter Street passage: 19 min, $9 (57% of base pay, 30% of on-time pay). The 2 crates pay as if they were 10.
- Proposed: index 0.88 → $7 (22%); economy $3.

---

## 3. Mismatches between card, gauge, window and engine

| # | What differs | Where | Effect |
|---|---|---|---|
| M1 | **Economy's wait is added after the timetable lookup.** Card: wait and ride from `at`, then + 3 per leg. Engine and gauge: 3 minutes at the door, then the next train | `routing.ts:815` vs `movement.ts:293`, `188`; `delays.ts:230` | Small on frequent lines. On Commuter Rail and ferries the card can promise 40+ minutes of spare while the cargo misses its train (example D: 57 min shown, 100% gauge). Same for the spare bar and "early bonus" tag |
| M2 | **Rush capacity (F3).** Planner space has no 0.75 rush or crowd factor; engine and gauge do | `planning.ts:254-257` vs `movement.ts:563-566`, `+page.svelte:465-468` | Minutes and spare bar assume one train where the engine needs two (new company, 7–8 crates at rush) |
| M3 | **Left behind at rush.** The gauge adds a whole gap 12% of the time for non-priority cargo at rush. The engine never leaves a load that fits behind (only the company's own crates fill a train) | `delays.ts:247,268` vs `movement.ts:566-574` | The gauge is pessimistic at rush; priority looks more valuable than it is |
| M4 | **Gap model.** Planner: 0.6 × scheduled headway. Gauge: U × g × h with g size-biased from the D1 histograms, mean 0.51h (Orange) to 1.27h (Blue) | `routing.ts:99,120,469` vs `delays.ts:241-246` | The gauge charges +1.5 to +5 min per frequent leg. Main source of the "estimates are 3 min optimistic" finding (section 4) |
| M5 | **Fallback ride on top of measured pace.** Lines without a histogram draw a ratio of mean ≈ 1.06–1.10 on a ride already × m | `delays.ts:177-179, 257` | Pessimistic gauge for buses, Commuter Rail and ferries |
| M6 | **Three risk models.** `riskFor` drives the shortlist and the "Safest" label; the gauge uses `missChance`; the engine uses neither | `routing.ts:728-749, 854-881` vs `delays.ts:221` | "Safest" on a 100%-miss option (example E). Shortlists keep dominated options |
| M7 | **Board pay is not what is paid.** `payOf` = basePay × 1.2 × (1 + trust). It ignores the Telegraph bonus (up to 0.45), the early bonus, reputation, medals, branches, stamps and rush ×1.15 | `+page.svelte:144`, used by `rateOf` (`182`) vs `pay.ts:195` | Late company: shows 1.44× base against 1.89× paid (−24%). "$/min" and sort order are off. The priority surcharge is priced on `jobPay` = bare basePay (`planning.ts:162`) |
| M8 | **The window is not from the trip's distribution.** Window = timetable minimum at midday with 3-minute changes, then fixed multipliers. Allowance only adds (≥ 3 min), never subtracts, and is the company's own quick trip now vs midday | `contracts.ts:112,126`; `movement.ts:315-321`; `planning.ts:185-209` | On-time for the fastest standard route ranges 38–99% by stage and hour. Cold storage turns tight kinds into easy ones (×1.4 on the whole trip). For railroads the allowance absorbs a bad next-train wait, so timing a mainline job doesn't matter |
| M9 | **The in-transit projection has no memory of waiting.** A waiting lot is charged a fresh full expected wait at every tick. A riding lot advances by stops, not minutes. No predictions on the server | `track.ts:76-81, 72-74, 210` | Spare falls a minute per minute on the platform, then jumps up when the cargo boards: the 11 of 45 shipments that "dipped below zero and recovered". Can trigger false "running late" pushes |
| M10 | **The Telegraph range is a fixed ± share**, symmetric around the point ETA | `tuning.ts:115`, `track.ts:162-163` | Real outcomes are right-skewed (p90 +8 to +34 min in the engine audit); the range is too narrow on the slow side |
| M11 | **Catch-up times differ from the estimate.** It rides `leg.minutes` (midday timetable, no pace or m) and charges a full wait from `lastTick` | `movement.ts:686-694` | After a gap, trips settle quicker than estimated on slow lines (743: m 1.19) and slower on waits already half-served |
| M12 | **Small-load floor.** Tariff is charged on at least 10 crates | `routing.ts:820`, `tuning.ts:142` | VIP and street: tariff 30–80% of pay. Small loads look like traps |
| M13 | **Doc drift.** GAME.md:42 says priority is 1.6× + $3 (only used without a pay figure, `routing.ts:825`); the TARIFF header says Commuter Rail is "dearest per km"; GAME.md:68 says late night lengthens windows 1.1× (code: `windowMul` 1) | as cited | Players and designers reason from the wrong prices |

---

## 4. The estimate bias: quicker in real play, slower in the simulator

**What the estimate assumes.**
- Ride = timetable × pace × measured pace. The measured paces are close to 1: Red 1.01–1.09, Orange 0.96–1.0, Green 0.95–1.01, Blue 0.95. The run histograms' means relative to the timetable are 0.90–1.05 for rapid transit.
- **So rides are calibrated; the difference is in the waits.**
- The planner charges 0.6 × the scheduled headway for each frequent leg. For a random arrival with trains as scheduled and modest bunching (coefficient of variation about 0.4), the expected wait is 0.58h. So the planner is about right *for a random moment*.

**Why the simulator ran about 3 minutes slow.** I re-ran the same sampler on the board.

| Stage | Midday | Evening | Weekend | Rush | Careful picks overall |
|---|---|---|---|---|---|
| Early | +0.9 | +3.1 | +0.4 | +4.6 | +2.1 |
| Mid | +0.9 | +2.3 | +1.6 | +3.9 | +1.5 |
| Late | +0.9 | +1.0 | +1.3 | +3.7 | +1.7 |

The table shows the median sampled trip minus the shown estimate, in minutes. The extra time comes from:

- **Inflated gap histograms (M4).** The two days in `/stats` give expected waits of 0.76–0.78h (Red), 1.04–1.08h (Green-B, Green-D), 1.27h (Blue), 0.83h (Mattapan) and 0.85–1.0h (buses 1, 39, 66), against the planner's 0.6h.
  - The mean gap ratios exceed 1: Red 1.09, Green-B 1.30, Blue 1.48. The sample counts are far below the number of trains passing.
  - Blue|1 has 274 gaps in two days, against roughly 2,500 train-station passages one would expect. Blue|0 has none.
  - A trip record rejected by `measureTrip` merges two gaps into one at every station. Size-biasing the draw then counts the merged gap twice over.
  - **This is a data artefact, not lateness.**
- **Left behind at rush (M3)**: 12% of trains are skipped by non-priority cargo in the gauge only. This is most of the rush excess.
- **Fallback runs (M5)** on lines without histograms: +6–10% ride.
- **F3 / M2**: extra trainloads at rush for small companies (early rush +4.6).

**Why your deliveries came 3.7 minutes quick.**
- In the harness, waits had to be about 0.6× a mean-normalised gap draw (about 0.35–0.4 of a headway) to reproduce your numbers.
- With that calibration, the median trip minus estimate is −3.9 to −4.4 at midday, evening and weekend, −1.8 to −2.5 at rush, and −3.5 to −4.1 over careful picks. Your real distribution: 32 quicker, 13 slower, 21 within ±5.
- That is about half the planned waiting. The likely causes, in order:
  1. **Selection on live information the quote ignores.** You play with the live map and station pages open, and a job taken when a train is in sight waits 0–2 minutes, not 0.6h (3–6 minutes). This is the engine audit's F5 / idea 1 showing up in real play: the player already uses live data, the quote doesn't.
  2. **Trains more frequent than the band's average headway.** Orange's measured gap ratio is 0.91. Band averages also blur a shoulder: the first hour of "evening" is more frequent than its end.
  3. **Small engine leniencies.** Cargo can board a train seen "just left" within one poll (`movement.ts:163-168`), and boards at the first 15-second tick after accept if a train is standing there.
- **Mid-trip dips** (11 of 45) are M9, not real lateness.
- **Both late shipments were economy**, as expected: economy runs with 3 minutes less spare per leg and, on railroads, can miss the train (M1).

**What needs live data** (all available to the Dispatcher):
1. Split each of your shipments into first wait, rides and transfer waits, from the log's "loaded" and "delivered" timestamps (`movement.ts:590`), against `legTiming` at accept. This alone settles hypothesis 1 against 2.
2. For the same accept moments, the wait a random arrival would have had, from D1 `trips` arrivals at the origin. If it is near 0.6h while your waits are near 0.3h, it was selection.
3. Recount the D1 gap histograms with trip-coverage checks: trips recorded per station against the timetable. Refold excluding rejected trips; expect mean gap ratios near 1.0–1.1.
4. Measure how often a fitting load is really left behind at rush. The engine says never, unless the company's own crates fill the train.

---

## 5. Tariff analysis

**Why it is about 10%.** The tariff is a dollar figure from km and mode. It is never multiplied by anything the pay is multiplied by.

| Stage | Pay stack on time | Fastest standard tariff / on-time pay | Careful pick | Cheapest |
|---|---|---|---|---|
| Early (Telegraph 0, no rep or trust) | 1.2× base | 26.8% | 21.5–25.2% | 14.7% |
| Mid (Telegraph 1, rep 0.1, trust 0.1) | 1.25 × 1.2 = 1.5× | 21.1% | 17.4–20.8% | 10.3% |
| Late (Telegraph 3, rep 0.2, trust 0.2) | 1.35 × 1.4 = 1.89× | 17.7% | **11.8–14.0%** | 8.9% |
| Your ledger | | | **10.5%** (2:1 standard to economy) | |

The share also varies about 6× between similar jobs: 42% for 8 km of Red (A) against 7% for 9.6 km of Green-B (B). Pay follows minutes, while the tariff follows kilometres.

**Consequences:**
- The median expected-pay gap between the best and next service on the same route is 2.7–3.0% of pay. Between routes it is 8.5–13%, but that difference is time, not price.
- In the current-rules harness, "always economy" is within 1.9% of the oracle in the late game (owner calibration), and the oracle picks economy 62% of the time (76% at midday, 74% at weekends).
- **Priority is a free option** while the refund stands. With the D1 gauge it is the oracle's pick in 76% of mid-game rush moments.
- **Mainline is always economy** (18 of 18 job-moments, both calibrations). Its window includes 0.6 × a 55-minute headway, and economy's 3-minute door wait rarely changes which train it catches.

**What share makes the trade-offs bite.** I swept the proposed model's value share (owner calibration, 6 moments; careful pick's tariff as % of on-time pay):

| Value share | Careful pick's tariff | Careful vs best fixed (early / mid / late) | Careful's service split, late (economy / standard / priority) |
|---|---|---|---|
| 0.10 (≈ today's late game) | 12–17% | +0.4 / +1.9 / +2.3% (priority dominates: 69–87% early and mid) | 13 / 52 / 34 |
| 0.18 | 19–27% | +1.9 / +5.5 / +5.4% | 20 / 50 / 28 |
| **0.25** | 24–32% | +5.7 / +10.4 / +8.3% (full run) | 28 / 54 / 17 |
| 0.35 | 29–34% | +6.5 / +14.0 / +10.5% | 43 / 43 / 12 |

**Recommendation: 25–30% of on-time pay for a standard trip on an average route**, so that:
- a 10-point change in miss chance (about 3.7% of pay) and a change of route or service (5–15% of pay) are of the same size;
- the cheapest way is about half the dearest.

The lever is roughly linear. Above 0.35, profits fall about 35% and the early game feels expensive.

**How modes should differ** (proposed route index coefficients, relative to the job's straight-line km):

| Mode | Board | Per km | Peak (rush) | Identity |
|---|---|---|---|---|
| Subway | 0.8 | 1.0 | ×1.2 | Quick, dependable, dear at rush |
| Green Line | 0.5 | 0.7 | ×1.2 | Slower, cheaper, branch waits |
| Mattapan | 0.4 | 0.45 | — | Cheapest rail |
| Commuter Rail | 3.0 | 1.1 | ×1.2 | Fast but dear; hourly; freight cut-off for economy |
| Ferry | 1.5 | 0.35 | — | Cheap bulk (2.5× hold), weather-exposed (snow, wind cancellations) |
| Bus and Silver Line | 0.3 | 0.45 | — | Cheapest, least dependable (0.74), snow ×1.35 ride |
| Cart | 0.6 | 1.5 | — | Labour: short and costly per km, no wait |
| Change | 0.3 | | | |

Route index = Σ legs (board + per km × km × (0.8 + 0.25 × reliability)) × peak ÷ (1 + 1.15 × job km). A direct subway trip scores about 1.0, bus about 0.5, Commuter Rail 1.1 on mainline and 1.5–2 in town.

**The window rule.** The window should sit at a quantile of the realistic arrival distribution, not at the timetable minimum. Section 6 has the rule; section 7 shows it holds full pay at 74–92% for the fastest standard route in every stage and hour, under both timing calibrations.

---

## 6. Proposed model

### 6.1 One `quote()`

New `src/lib/game/quote.ts`: pure and seeded, so phone, server and simulator agree.

```ts
interface Quote {
  legs: Leg[]; service: Service;
  t: { p10: number; p50: number; p80: number; p95: number; mean: number }; // door to door from `at`
  samples: Float32Array;                       // sorted minutes, N = 200-300
  pOnTime(window: number): number;
  expectedPay(window: number, payAt: (min: number) => number): number;
  sources: Array<'timetable' | 'measured' | 'prediction' | 'vehicles' | 'crowding' | 'alerts'>;
}
quote(ctx, company, legs, service, at, live?: { vehicles?, predictions?, alerts?, crowd? }, seed): Quote
```

One timeline per sample, leg by leg, in the engine's order:
1. **Handling** at each change: the porters' minutes; priority half (minimum 0.5); own branch 1.
2. **Economy queue**: 4 minutes before every leg, **inside** the timeline (fixes M1).
3. **Wait:**
   - first leg with live data: the next boardable departure from predictions, or vehicles approaching with timetable distance;
   - timed legs (Commuter Rail, ferry): the actual next train after the cut-off, skipping cancelled trips (F6); priority may take a train up to 3 minutes "gone" (hold);
   - frequent legs: U × g × h, with g from the coverage-corrected gap histogram, normalised, and λ from calibration.
4. **Crowding**: for economy only, skip a train with crowding above 60% (live), or 50% of trains at rush and 10% off-peak where unknown. Standard and priority are never skipped while their load fits. This matches the engine (fixes M3).
5. **Trainloads** at the engine's space, including the rush or crowd factor (fixes M2). Each extra load waits a drawn gap.
6. **Ride** = timetable × pace × m × a draw from the normalised run histogram; × 1.25 on DELAY alerts; snow slow-down.
7. **Night**: next morning's first train.

It replaces the minutes on the card (show p50 with a p10–p80 range), `missChance` (= 1 − `pOnTime`), `riskFor` in `choose()` (Pareto on p80, tariff, P(miss); "Safest" = lowest P(miss), fixes M6), the spare bar, `tradeoffWords`, the window (6.3), the in-transit projection (re-quote from the lot's state, conditional on the wait already served, fixes M9), catch-up and the Telegraph range (show the quote's p10–p90, narrowed by Telegraph's live sources, fixes M10).

**Calibration loop:**
- The server stores {p50, p80, window} on each shipment at accept.
- Nightly, per mode × band, fold actual ÷ p50 and P(actual ≤ p80). Adjust λ_wait and the run scale so that the median of actual ÷ p50 lands in 0.95–1.05 and P(≤ p80) in 0.75–0.85.

### 6.2 Tariff

```
V        = quoted on-time pay for this company = payAt(company, job, window)   (no early bonus; includes rep, trust, payMul)
tariff   = round(0.25 × V × routeIndex(legs, jobKm, band) × svc) + cover
svc      = economy 0.5 | standard 1 | priority 1.2
```

- There is no crate floor. Small loads pay their value's share (fixes M12). VIP goes from 57% of base pay to 22% of on-time pay. Bulk and harbor no longer double by crate count.
- Charters keep their −6% per level on the chartered line. A reroute charges 0.5 × the index of the new legs.
- Commodity pricing by value is period-correct: 19th-century railroads classed freight by its value ("what the traffic will bear"). It can be explained on the card as "class rate".

### 6.3 Window

```
T_cf  = quote of the company's fastest standard route, on the timetable for the hour (no live first train)
T_ref = the same route for a porters-2 company (3-minute changes, 16 a train)
W     = Q_q(T_cf) + 0.5 × max(0, median(T_ref) − median(T_cf))
spare = W − median(T_cf);  × (1 + 0.25 × cold) for perishables and VIP;  × 1.2 at trust ≥ 6
q     = 0.65 tight (VIP, perishables, newspapers, programmes, rush) | 0.75 normal | 0.85 generous (bulk, mainline, harbor, consignments)
```

- This replaces `disruptionAllowance`'s hour part and the porters' share. Trouble already present at take is in the quote, so the trouble allowance also goes.
- The window uses the **scheduled** quote while the option uses the **live** one, so a train in sight is the player's edge. The same holds for "the 5:40 leaves in 3 minutes".
- Upgrades still help: half of their time saving becomes spare, and cold storage and trust widen the margin, not the whole trip.

### 6.4 Service levels

| | Economy | Standard | Priority |
|---|---|---|---|
| Tariff | 0.5× | 1× | 1.2× + cover |
| Changes | porters + 4 min queue | porters | half the porters' minutes (min 0.5) |
| Packed trains | won't board above 60% crowding (live); at rush with no data, half the trains; 10% off-peak | as now | always; 2× space |
| Railroads and boats | must be on the platform 12 min before departure | as now | train held 3 min for it |
| Late | nothing back | nothing back | **delay cover**: 50% of the shortfall from on-time pay, priced at 1.1 × its expected cost from the quote (cheap when sure, dear on a coin flip; Insurance takes 10% off the premium per level) |

Priority's refund-if-late (`movement.ts:243`) goes. Its late-game identity comes from faster changes, held connections and space, so it still saves time from Porters 4 (the engine audit's point).

### 6.5 What the card shows

For each option:
- "~32 min (28–41)";
- tariff;
- "pays ~$96 on average, 84% full pay" (`expectedPay` − tariff);
- for priority, "cover $4".

On the board, the job row's $/min = expected pay − tariff over p50, with one `payOf` shared with the engine (fixes M7).

---

## 7. Simulation results

Settings:
- Harness `sim.ts`, final parameters: N = 240, 9 moments, 375 job-moments.
- Stages:
  - early: tier 0, no upgrades;
  - mid: tier 4, porters 2, Telegraph 1, Insurance 1, rep 0.1, trust 4;
  - late: tier 5, porters 4, Telegraph 3, Insurance 3, Wagons 3, Hoist 2, Cold 2, rep 0.2, trust 8.
- "Careful" is the oracle pick (highest expected profit with the true distribution). It is an upper bound on careful play.
- Under the current rules a real careful player sees biased minutes and only a gauge. Under the proposal the card shows expected pay, so the oracle is far easier to approach.
- The heuristic strategy is: economy if the fastest standard spare is at least 25% of the window; priority if under 10% or at rush; otherwise standard.

**Expected profit per job and on-time share, owner calibration:**

| Rules | Stage | Careful | Fastest standard | Always economy | Always priority | Cheapest | Heuristic | Careful vs best fixed |
|---|---|---|---|---|---|---|---|---|
| Current | Early | $53.7, 80% | $46.3, 71% | $48.8, 52% | $49.5, 90% | $48.8, 52% | $49.9, 87% | +7.6% |
| Current | Mid | $91.5, 88% | $84.9, 85% | $86.7, 68% | $85.9, 95% | $75.9, 51% | $87.4, 93% | +4.7% |
| Current | Late | $123.5, 94% | $117.4, 94% | $121.2, 88% | $113.9, 97% | $109.8, 72% | $120.1, 92% | **+1.9%** |
| Proposed | Early | $45.3, 74% | $42.2, 76% | $39.7, 19% | $42.9, 91% | $39.7, 19% | $42.5, 90% | +5.7% |
| Proposed | Mid | $74.2, 83% | $66.4, 79% | $64.4, 29% | $67.2, 90% | $58.8, 21% | $67.0, 88% | **+10.4%** |
| Proposed | Late | $100.0, 86% | $92.3, 90% | $90.1, 45% | $88.7, 94% | $86.0, 35% | $92.4, 86% | **+8.3%** |

**The same, D1 calibration** (careful vs best fixed):
- Current: +4.6% / +4.3% / +4.7% (best fixed: always priority / always priority / always economy).
- Proposed: +8.2% / +9.7% / +6.6%.
- Careful on-time, proposed: 66% / 75% / 80%.

**Fastest standard route, full-pay share by time of day** (current D1 / current owner → proposed D1 / proposed owner):

| Stage | Midday | Rush | Evening | Weekend |
|---|---|---|---|---|
| Early | 68 / 91 → 75 / 76 | 42 / 66 → 74 / 74 | 57 / 90 → 77 / 77 | 38 / 51 → 77 / 78 |
| Mid | 71 / 92 → 78 / 80 | 59 / 82 → 76 / 77 | 70 / 91 → 78 / 81 | 57 / 81 → 81 / 82 |
| Late | 93 / 99 → 90 / 92 | 81 / 94 → 86 / 87 | 90 / 97 → 90 / 92 | 78 / 88 → 89 / 91 |

Under the current rules the result depends on the hour, the stage and which timing model is right (38–99%). Under the proposal it is 74–92% whichever is right.

**Which service the careful player picks** (economy / standard / priority %, owner calibration):

| Stage and time | Current | Proposed |
|---|---|---|
| Early, all | 52 / 20 / 26 | 25 / 27 / 47 |
| Early, rush / weekend | 36 / 21 / 42 · 76 / 23 / 0 | 21 / 15 / 63 · 46 / 38 / 15 |
| Mid, all | 37 / 36 / 26 | 16 / 35 / 48 |
| Mid, midday / rush / weekend | 37 / 50 / 12 · 28 / 28 / 42 · 51 / 39 / 9 | 6 / 53 / 40 · 10 / 18 / 71 · 39 / 42 / 18 |
| Late, all | **62 / 30 / 7** | **28 / 54 / 17** |
| Late, midday / rush / evening / weekend | 76 / 20 / 2 · 50 / 37 / 12 · 62 / 31 / 6 · 74 / 25 / 0 | 23 / 70 / 5 · 25 / 41 / 33 · 18 / 75 / 6 · 42 / 57 / 0 |

With D1 timing, proposed late: 38 / 47 / 14 (current 42 / 40 / 17). Mid: 28 / 34 / 36 (current 19 / 30 / 50).

**By cargo** (proposed, D1; economy / standard / priority):
- VIP 1 / 13 / 4 (current 8 / 6 / 4): no longer a trap.
- Bulk 4 / 0 / 14: priority for space.
- Fragile 0 / 15 / 3.
- Rush jobs 13 / 15 / 5.
- Mainline 17 / 1 / 0, and harbor 6 / 1 / 0: economy unless the train is imminent. With a 12-minute economy cut-off this becomes 10 / 2 / 0.

**Routes:**
- Where more than one kind of route was offered (216 job-moments), bus routes won 36% of the times they were offered under the proposal, against 30% now (owner). Subway-only routes won 36%, against 52%.
- Commuter Rail inside the city never won under either model (0 of 20). It needs live "train in 3 minutes" timing to be right, which the harness doesn't model.

**How much the choice matters:**
- The median gap between the best and next-best service on a route is 2.7–2.8% of pay. Most of a careful player's edge comes from route and service *together* across the day.
- The best fixed strategy is the careful pick in 34–45% of job-moments, so in the rest the choice is non-trivial.
- Further levers (not simulated): live first-train quotes, value share 0.3 (+2–4 points of margin), and the economy cut-off. The early game stays at +6–8%: it only has city rail and is meant to be simple.

**Economy-wide cost:**
- Careful profit per job, owner calibration: −16% early, −19% mid, −19% late.
- Tariffs become 24–32% of on-time pay, and the share stays level through the game. It is a sink that grows with income, which the balance audit found missing.
- Pair it with the upgrade re-pricing you mentioned, or raise base rates about 1.15×.

---

## 8. Implementation notes

Order (each step ships on its own):

1. **Fixes with no balance change** (S each; add tests):
   - M1: economy queue inside `estimateMinutes`. Pass `economy` to it and add the wait before `legTiming`; delete `routing.ts:815`.
   - M2: rush or crowd factor in `trainSpace` (`planning.ts:254-257`); share one helper with `movement.ts:563-566` and `+page.svelte:465-468`.
   - M3: delete `LEFT_BEHIND` (`delays.ts:247`), or make the engine apply it.
   - M5: divide the fallback by its mean.
   - M7: one `quotedPay(s, ctx, c)` in `pay.ts`, used by `payOf`, `rateOf` and the priority surcharge.
   - M6: "Safest" from the gauge.
   - M9: conditional wait in `projection` (remaining wait = E[gap − elapsed | gap > elapsed]); time-based ride fraction.
   - M13: GAME.md.
2. **D1 coverage fix** (S): refold gap histograms excluding rejected trips; add a coverage metric to `/stats`. Run `scripts/backtest.ts` once 7 days exist.
3. **`quote.ts`** (M):
   - Seeded by `hash(jobId | optionKey | minute)`, so phone and server get the same numbers from the same `/stats` version. Store `statsVersion` on the shipment.
   - Swap callers one at a time: gauge, then card minutes and shortlist, then projection, then catch-up.
   - Performance: 250 samples × 3–4 routes × 3 services per opened job, about 5 ms in Node. The board list uses an analytic mean (p50 ≈ estimate + calibration), not samples.
4. **Value tariff and service rules** (M; balance change, feature flag):
   - `tariffFor` → `valueTariff` in `routing.ts`. `TARIFF` becomes the coefficient table; remove `TARIFF_CRATES`.
   - Service rules in `movement.ts`:
     - economy crowd and cut-off in the boarding loop (563-574);
     - priority hold in `boardable` (readyAt − 3 min on timed legs);
     - priority handling in `changeMinutes`.
   - Replace the refund in `maybeComplete` (243) with the cover payout. The ledger keeps tariff and cover separately.
   - Mail (`movement.ts:649`) uses the same rule, with V from the mail rate.
5. **Window rule** (M): `windowFor` takes the scheduled quote. Remove `porterShare` and `disruptionAllowance`'s hour part. Contracts keep `bestMin` only for pay (basePay), so pay doesn't change.
6. **Card** (S–M): p50 with a range, expected pay, cover price. The waybill strip shows quote against actual (the engine audit's delay replay).
7. **Calibration loop** (S): store the quote on the shipment; nightly fold; a weekly report.
8. **Save migration**: bump `ENGINE_VERSION`. Active shipments keep their tariff, window and guarantee. New fields are optional.

**New York:** everything is city-agnostic.
- Commuter Rail coefficients cover the LIRR and Metro-North. The ferry coefficients suit NYC Ferry. The Staten Island Ferry is free in life; perhaps board 0.5.
- The quote's alert input needs the MTA Mercury classification first (engine audit). Otherwise New York delays never reach the quote.
- All the fixes above carry over automatically. The New York office price is a separate lever.

**Risks:**
- An income drop of 15–20%. Retune upgrades or rates in the same release.
- Value tariffs can read as unfair ("same trip, dearer cargo"). Name it a class rate on the card.
- Determinism between phone and server needs identical `/stats`. The server's quote at accept is authoritative and stored.
- Sampling on old phones: cap N and memoise per minute.
- The window from the company's own quote makes windows company-specific. They already are, but leaderboards should compare on-time share and profit, not raw windows.

**Tests to add:**
1. Engine against quote: on a synthetic line with scheduled vehicles, the settled time distribution has a p50 within ±1 min of the quote and P(≤ p80) in 0.75–0.85, for economy, standard and priority, including a timed leg with the train leaving in 2 minutes (M1).
2. At rush, `option.trainloads` equals the engine's split count (M2).
3. `payOf` on the board equals `payAt(window)` for a state with rep, trust, Telegraph and rush.
4. Over 28 days of boards, standard fastest tariff ÷ V is in [0.18, 0.40] for every kind; no VIP or street job is above 0.45.
5. `choose()`: "Safest" equals the lowest P(miss); no option with P(miss) > 0.95 is shortlisted unless it is the only one.
6. Projection: while a lot waits for a frequent train, the projected arrival time does not move later than one minute per minute waited.
7. A balance pin in CI: a 2-moment harness run asserts careful ≥ best fixed × 1.06 in mid and late, and fastest-standard on-time in [0.7, 0.95].

---

## 9. Open questions

1. **Tariff level.** 0.25 or 0.3 of on-time pay? Is a 15–20% income drop acceptable, with upgrades re-priced to match?
2. ✅ *Decided 19 Dec: no.* Tariffs are priced from the job alone. The cost is that the share drifts from 25% to about 18% late in the game. The late-game pressure has to come from the upgrade retune and the windows, not the tariff. Original question: **Should reputation and trust raise tariffs?** V including them keeps the share flat. V from base × on-time bonus only would let bonuses keep lifting margins: the share drifts from 25% to about 18% late, and choices soften again.
3. ✅ *Decided 19 Dec: scheduled, set when the job is posted, with the live estimate shown beside the deadline. Disruptions already announced at accept get a small allowance.* Original question: **Windows from the scheduled quote** (live timing is the player's edge) **or the live quote** (live trouble is compensated)? I recommend scheduled for the first train and live for trouble already in force.
4. **Delay cover:** bundle it with priority (as simulated), or offer it on any service as a separate purchase? Separate is more flexible but adds a fourth decision.
5. **Commuter Rail in town:** should it get a "fast lane" role (no cut-off for standard, a held connection for priority) so it is sometimes right inside the city? Today it never is.
6. **Data:** can you export your company's log (loaded and delivered timestamps) for the two days? That alone tells whether the quick deliveries were train-in-sight selection or a general wait bias (section 4). It also sets λ for the calibration loop.

---

## Appendix: scratch files

All in `/tmp/claude-0/s/616277899820/scratchpad/estimates/`:
- `examples.ts`: the per-leg breakdown of the worked examples. Run with `HOUR=12.5`, `17.5` or `21`.
- `proposed-examples.ts`: proposed tariffs for the same jobs.
- `sim.ts`: the current-against-proposed harness. Environment variables: `CALIB` (d1 or owner), `LAM`, `N`, `MOMENTS`, `STAGE`, `SHARE`, `ECO`, `PRI`, `COVER`, `CREDIT`, `ECOWAIT`, `ECOLR`, `ECOLO`, `ECOCUT`, `CRB`, `QT`, `QN`, `QG`.
- `analyze.py`: strategy tables, service and route shares, on-time by hour, estimate bias.
- `classes.py`: route-class wins and best service by kind.
- `sim-d1-final.json`, `sim-owner-final.json` with `final-d1.txt`, `final-owner.txt`: the section 7 results (N = 240, 9 moments).
- `sim-*-cut.json` with `cut-*.txt`: the economy cut-off variant.
- `sh-0.1.txt`, `sh-0.18.txt`, `sh-0.35.txt`: the tariff-share sweep.
- `t1-*.txt`, `v-*.txt`: the tuning runs.
- `sim-owner-lam1.json`, `sim-owner-lam0.6.json`: the calibration of the owner timing.
