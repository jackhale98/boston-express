# Audit 11: Commuter Rail's fast lane in town

Question (audit 07, open question 5): should Commuter Rail inside the city get a "fast lane" so it is sometimes the right way, about 10–30% of the time where it is offered? Built behind `BALANCE.crFastLane` (off) and tried in the simulator against today's rules (the second balance). Status: 21 Dec 2026. **Recommendation: don't ship it.** Leave the switch off (section 5).

## 1. What keeps Commuter Rail from winning in town

**Does the game use the real times? Yes.**
- **The engine** (phone and Dispatcher) moves cargo on the real trains as they run.
  - A load boards the Commuter Rail train actually standing at the platform, or one that pulled out after the cargo was ready.
  - Miss it and the load waits for the next real train.
- **The card's minutes** use the exact next scheduled train for that leg (`legTiming` → `nextTrain`).
- **The gauge and the balance harness** also use the exact next train, with one exception: where several lines together run more often than every 30 minutes, the gauge draws a random wait instead. Back Bay→South Station (every 8 min on weekdays) and Ruggles→Back Bay (every 12) fall under this.

**And yes, a miss is very costly.** Real timetables (weekday Tuesday 15 Dec, Saturday 19 Dec, 6 am–10 pm):

| Ride | Lines | Trains, weekday | Usual gap, weekday | Longest gap | Saturday | Ride |
|---|---|---|---|---|---|---|
| Forest Hills → South Station | Needham, Franklin, Providence (the trains that stop) | 19 | 60 min | 105 min | every 2 h | 14–16 min |
| Porter → North Station | Fitchburg | 16 | 60 min | 75 min | every 2–3 h | 14–15 min |
| Ruggles → Back Bay | Providence, Franklin, Needham | 63 | 12 min | 39 min | 36 min | 3–4 min |
| Back Bay → South Station | five lines | 87 | 8 min | 37 min | 17 min | 5–6 min |

**Why it loses.** Measured on 863 in-town city job-moments in Boston (D1 timing, switch off; method in section 6). The candidate causes, in order of weight:

| Candidate cause | Finding | Weight |
|---|---|---|
| The board, and the planner not offering CR | City jobs are posted only at subway and streetcar stations (`onCityRail`). An in-town Commuter Rail way exists for only **51 of 863** job-moments (6%, 7 distinct jobs). The planner finds 47 of them, but the card's shortlist shows **1**: the others are slower and no cheaper. | **Main** |
| Real timetable gaps | 50 of 51 ways reach the railroad by subway and 43 leave it again by subway: two extra changes timed around an hourly train that is no faster than the subway. The quickest CR way is a median **36 minutes slower** (p50), and quicker in **0 of 51**. | **Main** |
| The posted deadline | The deadline is posted from the subway way, so CR lands a median 42 min past it: **12% on time** against 80% for the best other way. | A result of the above |
| The class rate | Only **+1.9% of the job's value** above the best other way (40% of value against 30%). Expected pay is **−41%** of value. | Small |
| Change minutes before the departure | 1–5 minutes (the porters' time), against the 36-minute gap. | Small |
| Standard's cut-off | There is none: `doorMinutes` is 0 for standard. Economy alone has the 12-minute railroad cut-off. | None |

New York is the same, only more so:
- City jobs are at subway stations, and the LIRR and Metro-North stations stand apart from them. An in-town railroad way exists for **5 of 1,231** in-town city job-moments: a harbor job and a late-game job, each reaching the railroad by passages or carts.
- The only in-borough railroad jobs are the railroads' own Mainline cargo between railroad stations (36 job-moments, 2 jobs). There the railroad is the only way, with or without the fast lane.

## 2. Results: how often Commuter Rail is the right way in town

The "careful" player is the oracle: highest expected profit over the engine's own ways. Each cell gives job-moments where the careful player picks an in-town CR way / job-moments where the planner finds one. Stages are early / mid / late.

| City, timing | Today (off) | Fast lane | Fast lane + rate 1.5 | Fast lane + subway-level rate (0.8 + 1.0/km) | Fast lane + bus-level rate (0.3 + 0.45/km) |
|---|---|---|---|---|---|
| Boston, D1 | 0/18 · 0/13 · 0/16 | 0/18 · 0/13 · 0/16 | 0/18 · 0/13 · 0/16 | **1/18** · 0/13 · 0/16 | 1/18 · 0/13 · 0/16 |
| Boston, published records | 0 of 47 | 0 of 47 | | | |
| Boston, owner | 0 of 47 | 0 of 47 | | 1 of 47 | |
| Boston, D1, exact railroad departures (train in sight) | 0 of 47 | 0 of 47 | | 1 of 47 | |
| New York, D1 / records / owner | 0 of 2 | 0 of 2 | | 0 of 2 | |

- **Pick rate where offered:**
  - today: 0%;
  - fast lane: 0%;
  - fast lane with a subway-level rate: 2% (1 of 47 in Boston, 0 in New York).
  - The target was 10–30%.
- **The one pick** is an early-game evening-rush job (Fields Corner to Back Bay: Red to South Station, then the railroad) at a moment when the connection lines up. It is on time 99%.
- **By time of day** (Boston, ways found): peak 19, midday 9, evening 12, weekend 7. All of the near-misses are at the evening rush.

**Live "train in 3 minutes" timing.** With the harness playing every railroad by its actual next departure (EXACT), the best in-town CR ways come within 3–7% of the job's value of the best other way, all at the evening rush when the connection lines up. Even that player takes CR in **1 of 51** job-moments, and only with a subway-level rate. Live timing is necessary but nowhere near sufficient.

## 3. No dominance: margins

Careful play against the best fixed strategy. The fixed strategies include "always take the in-town CR way where offered" (standard, priority or economy).

| Run | Early | Mid | Late |
|---|---|---|---|
| CI pin (`balance.test.ts`, 2 moments), off | – | 1.0425 | 1.0351 |
| CI pin, fast lane | – | 1.0425 | 1.0351 |
| CI pin, fast lane + subway-level rate | – | 1.0425 | 1.0351 |
| Boston harness, D1, off / on | 1.054 / 1.055 | 1.035 / 1.035 | 1.029 / 1.029 |
| Boston harness, records, off / on | 1.044 / 1.044 | 1.028 / 1.028 | 1.026 / 1.026 |
| Boston harness, owner, off / on | 1.051 / 1.051 | 1.027 / 1.028 | 1.025 / 1.025 |
| New York harness, D1, off / on | 1.042 / 1.042 | 1.032 / 1.031 | 1.020 / 1.020 |
| New York harness, owner, off / on | 1.034 / 1.034 | 1.029 / 1.029 | 1.020 / 1.020 |

- **"Always CR where offered"** is 10% under careful play in every stage and city (Boston D1 late: $109.6 against $115.8). It never dominates.
- **The pin** (1.03) holds with the switch on.
- **The harness's own margins** are lower than the pin's: 27 moments, including weekends and evenings, against the pin's 2 weekday moments. The fast lane moves none of them by more than 0.001.

## 4. Income and pacing (player simulation, Boston)

Shop finished (no upgrade left) / ladder ends (last charter), and profit a day for the early, mid and late phases.

| Archetype | Off | Fast lane | Fast lane + subway-level rate |
|---|---|---|---|
| heavy (30 days) | 18 / 24 · $3,094, $5,345, $6,138 | identical (byte for byte) | 18 / 24 · $3,111, $5,322, $6,140 |
| casual+ (90 days) | 52 / 70 · $546, $1,255, $2,619 | identical (byte for byte) | 52 / – (60 days) · $546, $1,256, $2,370 (days 31–60) |
| commuter+ (90 days) | 33 / 64 · $922, $2,202, $3,596 | 35 / 64 · $879, $2,296, $3,683 | 35 / – (60 days) |

- **Commuter+** diverges on day 2. The fast lane trims a rush job's railroad way by a change, the player takes it, and the run cascades from there. The shop finishes +2 days later and the ladder ends the same day. That is within the 2-day bound, and it is chaos, not a trend.
- **In-town railroad ways taken** with the switch on: 4 of 1,017 jobs (casual+) and 8 of 1,157 (commuter+). Most of these are branch canvass jobs to railroad-only stations (Lansdowne, the Fairmount Line), where the railroad is the only rail.
- **Ladder end has drifted** in the current code: 70 and 64, against 51 and 52 in the audit 00 row. The archetype harness itself is unchanged apart from the rent helper (`company.ts` now charges rent per charter). This drift is not from the fast lane, but it is worth a look.

## 5. Recommendation

**Don't ship. Keep `BALANCE.crFastLane = false`.** No setting tested makes Commuter Rail sometimes right in town.

- **The fast lane as briefed** changes nothing measurable in either city:
  - standard has no railroad cut-off to remove;
  - the porters' change minutes it removes are 1–5 against a 36-minute deficit;
  - priority's subway hold is real but rare.
- **The tariff is not the lever.** Even a bus-level class rate on in-town railroads makes it right once in 47.
- **The smallest change that makes CR "sometimes right" is not a rule.** CR loses because city jobs are posted between subway stations that the subway already joins faster than an hourly train with two changes.

If the owner still wants the railroad to matter in town, the levers are elsewhere:
1. **Post some city jobs at the railroad-only stations in town:** Lansdowne, Boston Landing, Newmarket, Uphams Corner, Four Corners, Talbot Avenue, Morton Street, and in New York the in-borough LIRR and Metro-North stations. The branch canvass jobs already do this, and that is where the player simulation takes the railroad. There the railroad is needed rather than chosen.
2. **Fix the gauge's railroad trunks.** Where lines combine to run more often than every 30 minutes (Back Bay–South Station, Ruggles–Back Bay), the gauge draws a random wait instead of the next train. That is a gauge fix, separate from this question.

If it ships anyway, the settings closest to the target are `BALANCE.crFastLane = true` with `CR_FAST_LANE.rate = { board: 0.8, perKm: 1.0, peak: 1.2 }` (the subway's coefficients). It is safe (margins, the pin and pacing unchanged) and almost inert (CR right 2% of the time it is offered).

## 6. What was built and how it was measured

**The switch** (`src/lib/game/engine/tuning.ts`): `BALANCE.crFastLane` (default false) and `CR_FAST_LANE.rate` (default null).

**In town:**
- Each pack gets a `town` setting. Boston is `town: { km: 9 }` from the pack's centre: North Station, South Station, Back Bay, Ruggles, Lansdowne, Boston Landing, JFK/UMass, Chelsea, Porter, Malden Center, Forest Hills and the Fairmount Line to Morton Street (about fare zone 1A). New York is `town: { boroughs: true }`, the stations' borough from the city's neighbourhood map.
- The borough map assigns a station within about 1 km of the line to the nearest borough. So Mt Vernon West, Floral Park, Bellerose, Elmont and Inwood count as in town; Yonkers, Great Neck and Stamford don't.
- A railroad leg with both ends in town is planned as `Leg.town`, only with the switch on (`routing.ts`: `townStations`, `markTown`).

**The rules on a `Leg.town` ride:**
- **Standard and priority** board its train with no porters' change time first (`changeOnto`). Economy keeps its turn at the door and its 12-minute cut-off. This is applied in the engine (`finishLeg`), the card's minutes, the gauge, the projection and the last-trains check.
- **Priority's hold.** The existing 3-minute hold covers *boarding* a railroad or boat. It did not cover the subway after one, so the fast lane adds it (`holdFor`): a priority subway or streetcar change off an in-town railroad is held 3 minutes. Because the engine only catches a train between this station and the next, the gauge counts at most the first hop (`heldOnFrequent`).
- **The class rate** is `CR_FAST_LANE.rate` where set.

**Off is byte-identical:**
- Every test and the balance pin pass unchanged.
- A golden run is identical to the commit before. It covers every job's ways, legs, tariffs, deadlines and play-outs at three moments in both cities (1.1 MB and 2.1 MB of JSON), plus an 8-day heavy-player run through the whole engine (CSV and summary).
- **Note:** `scripts/sim/run.ts` had stopped running (`company.ts` lost `totalUpkeep`); it now uses the engine's `totalRent`.

**The harness** (`scripts/audit/crfast/`). Not kept: with the recommendation to leave the switch off, neither the fast lane code nor this harness was merged. It is described here so it can be rebuilt.
- `moments.ts` plays every way the engine plans on real boards: 9 moments (weekday rushes, midday, evening, Saturday, Sunday) × 3 looks 20 minutes apart × 3 company stages.
- Each way is accepted by the engine (its tariff and deadline) and played out 200 times.
- Timings:
  - D1: the Dispatcher's two-day histograms, the pin's;
  - published records;
  - owner: each histogram divided by its mean, as in audit 07;
  - EXACT: railroads always by their next scheduled train.
- In New York the stages are tiers 3, 4 and 6 (the railroads come with the fourth charter).
- `FORCE=1` also prices the railroad ways the planner never lists, to count where CR could exist at all.
- `players.ts` is the archetype simulation, with the fast lane switches.
- `an.py`, `diag.py` and `players.py` print the tables. The copied sampler (`sampler.ts`) was checked equal to the engine's `tripsOf` on every run.
