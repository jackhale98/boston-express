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

**The harness** (`scripts/audit/crfast/`). Not kept: with the recommendation to leave the switch off, neither the fast lane code nor this harness was merged. It is described here so it can be rebuilt. (Section 7's harness, rebuilt for today's engine without the fast lane, is kept there.)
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

## 7. Timed by the player, and with the subway down

The owner's question: would Commuter Rail make sense if the player took the job at the minute that suits the train? Measured 21 Dec 2026 on today's engine (second balance, no fast lane), by the simulator only.

**Answer.** Timing fixes the wait but not the price. Taken at the right minute, the railroad way is as quick as the subway beside it (median 0.6 min quicker) and more often on time (84% against 76%), yet it is the better way in **0 of 13** cases and at 0% of the minutes a job can be taken: it earns the same pay (+1% of the job's value) while its class rate costs **15% of the value** more. With the parallel subway stretch suspended it becomes the right way: the only way for an early company (5 of 5), the careful pick in **5 of 8** for mid and late companies (about **+$7 a job**), and a coin toss once shuttle buses run (4 of 8, two of them by $1 or less).

### How it was measured

**The jobs.** These are the same 51 job-moments as section 1, rebuilt on today's engine: 47 found by the planner, 7 distinct jobs. Each job is taken by the stages that saw it: 13 job-and-stage cases.

**Every minute.** Every minute the job can be taken is tried: a rush job's open hour, or 6 am to 10 pm for a board job.
- **The ways.** Every way the planner finds is tried, plus (FORCE) the railroad ways it finds only when Commuter Rail is made cheap. These ways were gathered every half hour over the job's hours.
- **Re-timed each minute.** Each way is rebuilt for the minute (`replanOption`). The engine then accepts it, which gives its tariff, the posted deadline and any allowance for trouble already in force.
- **Played out.** Each way is played out 80 times on D1 timing. The railroads run by their actual next scheduled train (EXACT). The subway's waits and runs come from the Dispatcher's histograms.

**The comparison.**
- **The railroad's best minute.** This is the minute that gives the best in-town railroad way its highest expected profit. The best other way (no railroad leg) is compared with it at that same minute, and also at the other way's own best minute.
- **Fresh draws.** Those three are played out again on 1,000 fresh draws, so the best minute isn't flattered by its own luck.

**Pay.** Expected profit is pay less tariff, with priority's surcharge refunded when it is due. Pay includes the hour's pay: rush hour +15%, after 10 pm +10%. It also includes the early bonus: +10% for arriving inside 75% of the window. So arriving early does earn a little, and the play-outs count it.

**The subway down.** The stretch beside each job's railroad leg is closed for the whole day, by an alert already in force when the job is taken. The ends of the stretch still see trains from outside it.

| Stretch closed | For the jobs |
|---|---|
| Red, Porter–Park Street | Davis → East Somerville (Fitchburg Line) |
| Orange, Downtown Crossing–Jackson Square | Andrew or Shawmut → Green Street (Providence Line), Fields Corner → Back Bay (Worcester Line) |
| Orange, Back Bay–Forest Hills | Tufts Medical Center → Forest Hills, Forest Hills → Northeastern, Bowdoin → Northeastern (Needham and Providence Lines) |

The stretch is closed two ways:
- **Suspended.** The trains are simply gone: no replacement buses.
- **Shuttle buses.** The MBTA's shuttle timetable shape (`AlertView.shuttle`) with buses at twice the train's minutes plus a minute a stop, one every 6 minutes. The engine's own shuttle rules apply: only a company with wagons or buses can use them.

**New York.** In New York the 2 in-borough cases were run the same way on normal days, on published records (there is no D1 file for New York).

### Results

| Day | Cases | Railroad is the careful pick at its best minute | Railroad beats the other way's own best minute | Minutes the job can be taken where the railroad is best | Railroad − other, same minute | Door to door (p50) | On time |
|---|---|---|---|---|---|---|---|
| Boston, normal | 13 | **0** | 0 | 0% | −$6 a job (−13% of value) | 0.6 min quicker | 84% against 76% |
| Boston, stretch suspended: early company (no buses or wagons) | 5 | **5**, the only way | 5 | 100% | no other way | – | – |
| Boston, stretch suspended: mid and late | 8 | **5** | 5 | 26% | +$1 (+7% of value; +$6 to +$9 where it wins, −$6 to −$12 where it loses) | 7 min quicker | 81% against 52% |
| Boston, shuttle buses: mid and late | 8 | **4** (two by $1 or less) | 1 | 19% | −$2.5 (−4.5% of value) | 2 min quicker | 77% against 72% |
| New York, normal | 2 | **0** | 0 | 0% | −$2 (LIRR) and −$50 (harbor) | – | 99% against 90% |

**Normal days: why a perfectly timed train still loses.**
- **Pay and tariff.** On the 13 cases, pay is +1.4% of value against the best other way at the same minute, and tariff is +14.5% of value (+$6.90).
- **Same tariff.** At the subway's tariff the railroad would come out ahead in 7 of 13 (by 1% to 20% of value; the big ones are where the other way is mostly late).
- **The closest calls.** Andrew → Green Street late (−$1), Fields Corner → Back Bay early (−$2) and Tufts Medical Center → Forest Hills late (−$2).
- **The worst.** Davis → East Somerville, where the 109 bus from Harvard beats the Fitchburg train for mid and late companies (−$14, −$16).
- **What a player can see.** At its best minute the timed railroad way is on the card's shortlist in only **3 of 13** cases. The others are slower at most minutes, so the planner leaves them off. 2 of the 13 are FORCE ways the planner never lists.

| Stage | Job | Take at → railroad train (wait on its platform) | Railroad way, timed | Best other way, same minute | Other way at its own best minute | Railroad − other |
|---|---|---|---|---|---|---|
| early | Davis → East Somerville | 18:25 → Porter 18:34 (1 min) | Red + CR Fitchburg + Green E, priority: 39 min, 93% on time, $74 − $35 = **$39** | Red + Green E, standard: 44 min, 86%, $72 − $29 = **$43** | 09:27: $46 | −4 |
| early | Andrew → Green Street | 21:09 → South Station 21:20 (1 min) | Red + CR Providence + Orange, priority: 30 min, 74%, $34 − $22 = **$12** | Red + Orange, economy: 38 min, 3%, $26 − $9 = **$17** | 22:00: $20 | −5 |
| early | Fields Corner → Back Bay | 17:18 → South Station 17:38 (0 min) | Red + CR Worcester, priority: 25 min, 100%, $72 − $31 = **$41** | Red + Orange, priority: 30 min, 100%, $71 − $29 = **$42** | 17:18: $42 | −2 |
| early | Forest Hills → Northeastern | 14:36 → Forest Hills 14:36 (0 min) | CR Providence + Red + Green B + Green E, priority: 52 min, 74%, $71 − $41 = **$30** | Orange + Green E, economy: 60 min, 33%, $60 − $17 = **$43** | 13:38: $43 | −13 |
| early | Tufts Medical Center → Forest Hills | 11:08 → Back Bay 11:20 (3 min) | Orange + CR Needham, priority: 19 min, 89%, $22 − $10 = **$12** | Orange, standard: 18 min, 84%, $23 − $6 = **$17** | 10:40: $18 | −5 |
| mid | Davis → East Somerville | 18:21 → Porter 18:34 (5 min) | Red + CR Fitchburg + Green E, standard: 43 min, 90%, $71 − $29 = **$42** | Red + 109 bus, priority: 29 min, 100%, $79 − $23 = **$56** | 22:00: $64 | −14 |
| mid | Andrew → Green Street | 21:09 → South Station 21:20 (2 min) | Red + CR Providence + Orange, priority: 28 min, 84%, $47 − $22 = **$25** | Red + Orange, standard: 29 min, 73%, $46 − $18 = **$28** | 22:00: $32 | −3 |
| mid | Tufts Medical Center → Forest Hills | 11:07 → Back Bay 11:20 (3 min) | Orange + CR Needham, standard: 20 min, 79%, $27 − $8 = **$19** | Orange, standard: 18 min, 84%, $29 − $6 = **$23** | 10:40: $24 | −4 |
| late | Davis → East Somerville | 18:23 → Porter 18:34 (5 min) | Red + CR Fitchburg + Green E, standard: 39 min, 95%, $94 − $29 = **$65** | Red + 109 bus, economy: 39 min, 84%, $90 − $9 = **$81** | 18:27: $86 | −16 |
| late | Shawmut → Green Street | 18:27 → South Station 18:55 (7 min) | Red + CR Providence + Orange, standard: 45 min, 81%, $94 − $25 = **$69** | Red + Orange, standard: 40 min, 88%, $97 − $25 = **$72** | 18:09: $72 | −3 |
| late | Andrew → Green Street | 21:09 → South Station 21:20 (3 min) | Red + CR Providence + Orange, standard: 28 min, 74%, $59 − $18 = **$41** | Red + Orange, standard: 27 min, 85%, $60 − $18 = **$42** | 22:00: $47 | −1 |
| late | Tufts Medical Center → Forest Hills | 11:10 → Back Bay 11:20 (2 min) | Orange + CR Needham, standard: 17 min, 80%, $37 − $8 = **$29** | Orange, standard: 18 min, 88%, $38 − $6 = **$32** | 10:40: $32 | −2 |
| late | Bowdoin → Northeastern | 22:00 → Back Bay 22:20 (0 min) | cart + Orange + CR Providence + cart, priority: 29 min, 82%, $41 − $13 = **$28** | cart + Green E, standard: 33 min, 77%, $40 − $6 = **$34** | 22:00: $34 | −6 |

**With the stretch suspended.**
- **The card offers it.** A railroad way is on the card's shortlist in all 13 cases (not always the same service).
- **Early companies.** They have no buses or wagons, so the railroad is the only way left in all 5 cases, suspended or shuttled alike. The cases and their expected profit:
  - Davis → East Somerville, $51;
  - Andrew → Green Street, $22;
  - Fields Corner → Back Bay, $41;
  - Forest Hills → Northeastern, $39;
  - Tufts Medical Center → Forest Hills, $17.
  
  That is about what the same company earns on a normal day ($46, $20, $42, $43, $18). The allowance for the trouble does that (next paragraph).
- **Mid and late companies.** The buses round the gap (the 22, 39, 77 and 109, or the Mattapan trolley and the 31) are slow and seldom on time:
  - **The railroad wins 5 of 8**: Andrew → Green Street twice, Tufts Medical Center → Forest Hills twice, and Shawmut → Green Street, by $6 to $9.
  - **It loses 3**: Davis → East Somerville twice (the 77 and 109 buses round Porter–Harvard are as quick and $9–12 cheaper), and Bowdoin → Northeastern (Green E is not in the closed stretch).

| Stage | Job | Take at → railroad train (wait) | Railroad way, timed | Best other way, same minute | Other at its own best minute | Railroad − other |
|---|---|---|---|---|---|---|
| mid | Davis → East Somerville | 18:21 → Porter 18:34 (5 min) | standard: 43 min, 95%, $76 − $29 = **$47** | Red + 77 + 109, priority: 42 min, 99%, $77 − $20 = **$57** | 22:00: $58 | −10 |
| mid | Andrew → Green Street | 22:03 → South Station 22:45 (13 min) | economy: 66 min, 30%, $42 − $9 = **$33** | Red + 22 + Orange, economy: 80 min, 10%, $36 − $9 = **$27** | 22:00: $27 | **+6** |
| mid | Tufts Medical Center → Forest Hills | 10:44 → Back Bay 11:20 (8 min) | economy: 43 min, 81%, $27 − $4 = **$23** | Orange + 39, standard: 55 min, 17%, $20 − $4 = **$16** | 10:40: $17 | **+7** |
| late | Davis → East Somerville | 15:33 → Porter 15:47 (8 min) | standard: 43 min, 100%, $98 − $29 = **$69** | Red + 77 + 109, standard: 44 min, 100%, $98 − $17 = **$81** | 18:04: $81 | −12 |
| late | Shawmut → Green Street | 17:18 → South Station 17:55 (16 min) | standard: 53 min, 98%, $99 − $25 = **$74** | Red + Mattapan + 31 + Orange, standard: 53 min, 76%, $92 − $24 = **$68** | 18:22: $72 | **+7** |
| late | Andrew → Green Street | 22:04 → South Station 22:45 (32 min) | standard: 59 min, 79%, $64 − $18 = **$46** | Red + 22 + Orange, economy: 76 min, 16%, $47 − $9 = **$38** | 22:00: $38 | **+8** |
| late | Tufts Medical Center → Forest Hills | 10:46 → Back Bay 11:20 (8 min) | economy: 41 min, 87%, $36 − $4 = **$32** | Orange + 39, standard: 53 min, 23%, $27 − $4 = **$23** | 10:40: $24 | **+9** |
| late | Bowdoin → Northeastern | 22:00 → Back Bay 22:20 (0 min) | priority: 29 min, 82%, $41 − $13 = **$28** | cart + Green E, standard: 33 min, 77%, $40 − $6 = **$34** | 06:06: $33 | −6 |

**With shuttle buses.** The shuttle is quicker than the buses round the gap.
- **The railroad's wins** shrink to Shawmut → Green Street (+$7) and Andrew → Green Street late (+$10). It ties Tufts Medical Center → Forest Hills (+$0.4, +$1).
- **It loses the rest**: Davis −$12 and −$14, Andrew mid −$6, Bowdoin −$6.
- **Taking the other way at its own best minute** beats the timed train in 7 of 8.
  - For Andrew → Green Street late, the shuttle way taken at 10 pm earns $49, against the train's $41: after 10 pm the pay rises 10%, and the allowance is back (next paragraph).

**The allowance pays for the wait, so timing matters less when the subway is down.** A job taken with trouble already in force gets extra minutes (`disruptionAllowance`). The extra is how much longer the quickest way is now than usual, and that quickest way includes the wait for the next railroad train.
- **So the allowance shrinks as the train comes.** It falls by about a minute for each minute nearer the train, and the deadline moves with the train.
  - For example Davis → East Somerville, early company, Red suspended Porter–Park: 51 extra minutes when taken at 08:40, 31 at 9:00, 13 at 9:18, 0 at 9:30 (train 9:42), then 51 again once it has left.
  - Taken anywhere from 9:06 to 9:24 the standard railroad way earns the same ($42).
- **The careful pick may take it early.** The best minute often takes the job well before the train and lets the cargo wait. That is up to 32 minutes on the platform in the table above, and 43 for an early company.
- **The reverse.** Taking the job just as a railroad train suits it gives no allowance. That leaves the subway-round way with the bare posted deadline. Andrew → Green Street late with shuttle buses at 21:09 shows this: no allowance, and the shuttle way is 0% on time.
- **Not changed here.** This is a rule's side effect, not changed here.

**New York (normal days, published records).** The two in-borough cases are:
- **The LIRR way, 111 St → Jefferson St.** 7, cart, the LIRR from Woodside (with a change), cart, L. Timed (17:35 for the 17:56 from Woodside), it is 59 min and 98% on time for $79. The subway (7, F, G, L with carts) is 56 min and 100% on time, $81 at the same tariff: −$2.
- **The harbor job.** Boats, carts, subway and Metro-North from Grand Central. It is 58 minutes quicker by the railroad but its tariff is $115 higher: −$50.

The railroads' own Mainline jobs were not run: the railroad is the only way there.

### Could the job card show when to take it?

Not directly. From reading the code:
- **The card** (`src/lib/hq/Jobs.svelte`) shows each way's minutes, tariff, gauge and tags.
  - **The minutes count the next railroad train.** A way's `~N min` is planned with `at: now` (`legTiming` → `nextTrain`), so it already counts the wait for the next scheduled railroad train.
  - **Arrival and deadline.** For the chosen way the card also shows "Live: arrives HH:MM–HH:MM · Deadline HH:MM" (`arrivesOf`, from the gauge's play-outs).
  - **No departure time.** Neither names the railroad train, its departure time or a "take by" time.
  - **Planned once.** The ways are planned once when the sheet opens (`planFor`). A player would have to reopen it to see the railroad way's minutes fall as the train nears.
  - **Usually not listed.** On a normal day the railroad way is usually not on the shortlist at all (3 of 13 at its best minute).
- **The route ladder** (`RouteLadder.svelte`) links every station name to its station page.
- **The station page** (`src/routes/station/[id]/+page.svelte`) lists departures for every line at the station for the next three hours. They are live predictions with the timetable behind, or the timetable kept on the phone when offline.
  - So a player can tap the boarding station (Porter, South Station, Back Bay) on the ladder and read the next Commuter Rail departures.
  - Then they would have to work out the access time themselves.
- **The timetable page** (`src/routes/(network)/timetable`) gives the same by line.

### Harness (kept, simulator only)

`scripts/audit/crfast/` (no engine change; the rules fingerprint is unchanged):
- **`setup.ts`** loads the city, the D1 timing and the stages. It also has the in-town stations, the ways (with FORCE) and a play-out through the engine's accept.
- **`sampler.ts`** is a copy of `tripSamples` with EXACT railroads. It is checked equal to the engine's `tripsOf` with EXACT off.
- **`find.ts`** finds the job-moments with an in-town railroad way. It reproduces section 1's 51 / 47 / 7.
- **`timed.ts`** runs the minute-by-minute scan. Settings:
  - `SCEN=none|parallel|shuttle`;
  - `STEP`, `NSCAN`, `NFINAL`;
  - `CITY=nyc` for New York.
- **`an7.py`** prints the tables.

To run:

```
OUT=crjobs.json node scripts/audit/crfast/find.ts
JOBS=crjobs.json SCEN=parallel OUT=timed-parallel.json node scripts/audit/crfast/timed.ts
python3 scripts/audit/crfast/an7.py timed-none.json timed-parallel.json timed-shuttle.json
```

Run time is about 2 minutes for a normal day and 12 for each disrupted run. A second run gave byte-identical results.
