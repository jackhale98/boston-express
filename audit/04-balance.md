# Audit 04: Game balance, economy, pacing and retention

Scope: the economy (sources, sinks, prices, inflation, dominant choices), pacing for four player types, retention systems, variety in the early and late game, and expansion to a second city. The engine's use of live data and the design of individual shipment choices belong to another audit; overlaps are noted briefly.

This is a read-only audit: no repo code was changed. Simulation harnesses, raw outputs and curves are in `/tmp/claude-0/s/616277899820/scratchpad/balance/` (listed in the appendix).

---

## 1. Executive summary

**What works.** The base is sound. One pure engine serves the phone, the server and the simulator. Late pay degrades softly (OpenTTD-style). Absence is never punished: rent pauses and mail keeps paying. The daily board is seeded, so every company sees the same jobs. The charter ladder adds rules, not just numbers. The costs are believable 1890s amounts. Nothing is monetised and there are no streaks, timers or loot boxes. Ethically the game is clean.

**The five biggest problems:**

1. **Heavy players burn through all the content in one to two weeks.** A player who opens the app 13 times a day reaches charter 3 on day 2 and the last-but-one charter on day 7. They have bought every upgrade ($23,028 in total) by the end of week 1, reach the top charter on day 15, and finish 33 of the 34 history milestones by week 7. Nothing paces their climb: there is no per-day gating, only counts of deliveries. GAME.md promises "something new every day or two" across the first month. For this player that month is compressed into about 7 days.
2. **The money stops meaning anything once the ladder is climbed.** By week 3 or 4 every archetype's income levels off at $3,300 to $7,500 a day. Upgrades are finished, offices cost less than a day's income, and the objective rewards ($30 to $80) are under 2% of a day's income. The only sinks left are branch offices, an exponential ladder ($72k for the 23rd) with rent that grows quadratically. Branches add little play once the depot is full. Cash becomes a score, not a resource.
3. **The service decision barely matters, and thinking is not rewarded.** In controlled 21-day runs (commuter schedule, same seed), "always priority" made $39.2k, "always standard" $38.4k, "always economy" $36.6k, and the thoughtful bot (cheapest route with 6 minutes in hand) only $37.1k. Priority is close to a free option: its surcharge is refunded whenever it misses the window. Once porters are maxed, economy fits the window on 91 to 100% of jobs, so the late game collapses to "always economy". The owner said balance does not mean equal outcomes; at the moment the outcomes are almost equal *and* the smart play loses.
4. **Pay bonuses saturate in week 1 and are invisible.** Line reputation (+20% cap, reached after about 10 on-time runs on a line) and client trust (+20% at trust 6) are maxed for almost every client within 7 to 10 days. Together they become a silent flat +40%. Nothing more can be earned from them and they carry no story.
5. **Variety runs dry.** After the Harbor charter (day 4 for the heavy player, day 12 to 17 for the others) no new cargo arrives. The board has the same 15-slot shape every day. The 13 clients differ only by a trust number. Boston has 8 dated seasonal events, with empty stretches from 21 April to 3 July and from 5 July to mid-October. The second city is the same ladder again with the upgrade shop already empty.

**Session counts are already fair to casual players, perhaps too fair.** Income is capped by depot slots (at most 10) times job length, not by attention. A casual player who opens the app twice a day for 10 minutes and fills every slot ends up at about 45% of the heavy player's daily income: $3.3k against $7.3k at the plateau, for about a ninth of the sessions. That is good for fairness. But each extra session earns the heavy player about $300, and they still empty the content far faster. **The fix is to pace content by days played, not to cap income.**

**Top recommendations** (details in sections 8 and 9):

- Add a "days of standing" requirement to each charter, so content keeps a daily rhythm whatever the session count.
- Make priority's guarantee partial. Make economy cargo respect live crowding. Price small loads fairly, because VIP is currently a trap.
- Scale objective rewards with the company's income, add late-tier objectives, and add a lenient weekly "5 of 7 days" breakthrough (the Pokémon GO Research model, which does not punish missed days).
- Turn trust into a long client-relationship track with client-specific contracts and story beats.
- Give the late game sinks that change how the game is played (specialised branches, rolling stock), not just bigger numbers.
- Make New York a true second act: its own branch cost curve, depot slots per city, mechanics only New York has, and intercity jobs.
- Turn real disruptions that start after a job is accepted into a story rather than a penalty.

---

## 2. Method

- **Static reading** of the files the brief named (tuning, pay, progress, career, boston.ts and nyc.ts, company, contracts, seasons, bookings, messenger, stamps and passport, verify) and of the balance tests.
- **Archetype harness** (`scratchpad/balance/arch.ts`), adapted from `scripts/sim/run.ts`:
  - It runs the real engine on Boston's real network and timetable with synthetic train delays.
  - On 70% of days one line loses a stretch for 1 to 3 hours. On 30% of days the Downtown Crossing elevator fails.
  - The server keeps ticking the company between sessions, as the Dispatcher does.
  - The bot is the repo's "careful" player. Every 5 minutes in a session it fills **all** free depot slots, buys upgrades greedily, opens branches once at most 3 upgrade levels are open, and signs mail and long contracts.
  - Start date: Monday 11 January 2027, outside the Holiday rush, so the early weeks are not inflated by it. One seed per archetype.
  - The run is a little optimistic for real people (the bot never forgets to check in) but structurally faithful.
- **Archetypes:**
  - **Casual:** one 10-minute check at lunch, and a second in the evening on half of days.
  - **Commuter:** two 30-minute rides on weekdays, one 15-minute look on weekend days.
  - **Heavy:** 13 sessions of 10 minutes, every 75 minutes from 7 am to 11 pm.
  - **Lapsed:** commuter for 14 days, away for 21, then back.
- **An earlier variant** took at most one job per 5-minute check (`v1-*` files). It shows the same shape at roughly half the pace and is kept for comparison.
- **Controlled service runs:** the commuter schedule for 21 days, always economy, always standard or always priority.
- **New York runs:** a fresh New York company against a Boston company that has just reached Dispatcher rules (all upgrades bought, 7 branches) opening a New York office. Both use the commuter schedule for 30 days on New York's real network, with the v1 one-job-per-check logic.
- **Static analysis** of 28 days of real boards: pay per minute and tariff share by kind, and whether each service fits the window for a fresh and a maxed company (`kinds.txt`). Also variety counts per tier (`variety.ts`) and price ladders (`static.ts`).
- **Simulator note:** the repo's own `scripts/sim/run.ts` was run (3 days, smoke test). `scripts/backtest.ts` was **not** run: it needs exported D1 trip records, and its subject (whether the miss-chance figures are calibrated) belongs to the engine and live-data audit.

---

## 3. Economy model

### 3.1 Sources and sinks

| | Item | Size (simulated) | Notes |
|---|---|---|---|
| **Source** | Board jobs (10 fixed slots, plus mainline, street and harbor, plus 2 consignments) | ~15 a day, $34–$170 base pay each | `contracts.ts:74-85, 137-201`. Pay = rate × crates × bestMin / 9 (`pay.ts:21-26`), so **pay per minute is fixed by cargo kind** |
| Source | Rush jobs | 22 a day, 1.5× pay, +10/20/30% from career ranks | `tuning.ts:107`, `career.ts`. Mostly a heavy player's work: they delivered ~15 rush jobs a day against about 1 for the commuter and 0.5 for the casual player |
| Source | Branch jobs | 2 per branch per day (1 local, 1 canvassing run) | `contracts.ts:437`. Unused once the depot is full |
| Source | Live jobs and rescues | 0–6 a day, 1.3–2.2× | Elevator jobs need a hoist, shuttle jobs need wagons |
| Source | Long contracts | 2 a week, bonus ≈ 60% of the loads' pay | `contracts.ts` bookingOffers |
| Source | Mail (passive) | ~10 runs a day, $50–$95 profit each | About 25% of a casual player's late income (1,167 runs in 120 days) |
| Source | Objectives | 3 a day, $30–$80 | `boston.ts:131-143`. 28% of a casual player's week-1 income, under 1% of a heavy player's late income |
| Source | Milestones and medals | $48,910 total over 34 milestones; medals $150 + $25 per station | `company.ts:53, 93-140` |
| **Multiplier** | Time factor | 1.2–1.55× on time (on-time bonus 0.2 + 0.05 per telegraph level, +0.1 when early); 0.85 → floor 0.25–0.70 when late | `tuning.ts:82-83`, `pay.ts:12-18` |
| Multiplier | Additive stack | rep ≤ 0.20, trust ≤ 0.20, stamp 0.10, branch 0.15, medals ≤ 0.20/0.25/0.30, rush perk ≤ 0.30 | `pay.ts:47`. **Late game ≈ 2.2–2.7× the same job's early pay** |
| **Sink** | Tariffs | 13–95% of a job's pay (median ≈ 35% standard, 20% economy) | `routing.ts:675-707`. Charged on at least 10 crates (`TARIFF_CRATES`), which punishes small loads |
| Sink | Upgrades | $23,028 for all 38 levels | Heavy player: finished in week 1. Commuter: week 4. Casual: week 6 |
| Sink | Branches | (400 + 250n) × 1.12^n: #10 $7,350, #15 $19,060, #20 $44,360, #25 $97,140 | `company.ts:15` |
| Sink | Branch rent | 12 + 4n a day per branch (quadratic in total), only on days with business | 10–19% of late profit; GAME.md says "about a fifth" |
| Sink | Mail signing fee, office in another city | $120; $2,500 then $4,000 | Both trivial when unlocked |

### 3.2 Inflation

- Income grows about 8–15× from week 1 to the plateau:

  | Archetype | Week 1 | Plateau |
  |---|---|---|
  | Casual | $426/day | ~$3,300 |
  | Commuter | $864/day | ~$4,100 |
  | Heavy | $5,114/day | ~$7,300 |

- The growth has three parts:
  - Depot slots grow from 2 to 10.
  - The pay stack adds 2.2–2.7× on the same job.
  - Tariffs fall (economy, charters).
- Every non-branch price is fixed, so it falls toward zero relative to income:
  - The top level of each upgrade costs $506–$2,637, under one day of plateau income.
  - The New York office costs $2,500.
- Only the branch ladder outruns income. At the plateau the next branch takes 4–8 days of profit around #17–20, about two weeks around #25, and over a month past #30.
- So money matters for about 3–6 weeks. After that the only uses are a branch every week or two and a career rank every few weeks.

### 3.3 Dominant strategies and degenerate choices

**Service level (controlled runs, commuter schedule, 21 days, `svc-*.csv`):**

| Policy | Profit | On time | Charter 6 on day |
|---|---|---|---|
| Always economy | $36,581 | 83% | 20 |
| Always standard | $38,366 | 88% | 19 |
| **Always priority** | **$39,162** | **93%** | 19 |
| Careful (thinking) bot | $37,142 | 84% | 20 |

- The spread is 7%. The no-thought "always priority" policy wins, and the thinking policy loses to it.
- Priority's surcharge is 10% of pay (minimum $3) and is refunded whenever the job misses full pay (`tuning.ts:138`, `routing.ts:824-825`, `movement.ts:243`). Missing the window costs about 35–45% of pay (15% drop plus the on-time bonus). So any job with even a modest chance of being late should go priority.
- Window fit by service, over 28 days of boards (`kinds.txt`):
  - **Fresh company:** economy fits 0–58% of jobs and priority about 100%. This is a reasonable early arc: priority teaches the tight kinds.
  - **Maxed company:** economy fits 91–100% of every kind except perishables (11%) and VIP (14%). The late game becomes "economy unless perishable".
- In the archetype runs, economy jobs earned the most per job ($143–$179 against $93–$154 for standard) because they were chosen on easy jobs.

**Job kind (pay per bestMin, and tariff as a share of pay at standard service):**

| Kind | $/min | Tariff % (std) | Verdict |
|---|---|---|---|
| Consignment heavy / bulk / parcels | 3.16 / 2.67 / 1.98 | 31 / 71 / 47 | Best per minute; bulk margin thin |
| Bulk | 2.20 | 38 | Good, but standard only fits 7% early |
| Heavy, perishables | 1.75 | 25 | Good |
| Multidrop | 1.63 | 24 | Best per job |
| Mainline | 1.53 | 43 | Big lumps; only priority fits early (73%) |
| Rush | 1.38 | 27 | Heavy players' staple |
| Newspapers | 1.27 | 36 | |
| Harbor | 1.16 | 41 | Fine |
| Fragile, programmes | 1.04 | 33–35 | Weak; the fragile client (Copley) stayed at trust 1 in every run |
| Parcels | 0.93 | 43 | Weak |
| Street (bus) | 0.82 | 37 | Weak |
| **VIP** | **0.66** | **63 (91 with priority)** | **A trap: lowest pay, tightest window, and priority is required** |

VIP crates are 1–3 (`tuning.ts:18`), but the tariff is charged as if there were 10 crates (`TARIFF_CRATES`, `routing.ts:820`). On 2027-01-13 a VIP job paid $35 base against a $32 priority tariff, and standard service could not make the window. The blurb "VIP express pays double for a tight window" (`boston.ts:57`) is not true in money terms. Street parcels (2–4 crates) suffer the same way.

### 3.4 Loops and exploits

- **Spamming short jobs:** neutralised. Pay is proportional to bestMin, and the 10-minute floor only helps trips under 10 minutes. Rush jobs (1.5×) are the intended short-job reward.
- **Idle or server farming:** limited to mail (≤ 3 routes, ~10 runs a day). It is generous, at ~25% of a casual player's income, and that is defensible because the game is built to reward absence. Rent is only due on days with business (`progress.ts:144-165`), so a mail-only company that never opens the app pays no rent. This is minor.
- **Ticket-book stamps are trusted from the device.** `worker/src/dispatcher.ts:717-720` merges any station ids the client posts, so posting every id gives +10% on every job (`pay.ts:39`). This matters for the planned leaderboards. Overlaps with the backend audit.
- **Messenger jobs** rely on device GPS. They are capped at one at a time and by riding time (0.6 × the best train time), so GPS spoofing earns about $150/hour on top. Note this for leaderboards.
- **Compounding:** the bonuses add rather than multiply, which is good. But rep and trust saturate in a week (`pay.ts:30`, `meta.ts:114`, `movement.ts:248-253`), so they are a flat tax on new players rather than a progression. The stamp bonus is honest: it needs real-world visits.

---

## 4. Progression curves by archetype

Simulated, Boston, careful bot that fills every slot. CSV for all curves: `scratchpad/balance/curves.csv`. Weekly tables and ASCII charts: `scratchpad/balance/report-v2.txt` (`report-v1.txt` is the one-job-per-check variant).

### 4.1 Day each charter was reached

| Archetype | Heavy freight | Street | Perishables | Mainline | Harbor | Mail | Rules (opens New York) | Rescue |
|---|---|---|---|---|---|---|---|---|
| Casual | 2 | 4 | 8 | 13 | 17 | 27 | 38 | 49 |
| Commuter | 2 | 3 | 5 | 9 | 12 | 20 | 27 | 52 |
| Heavy | 1 | 1 | 2 | 3 | 4 | 5 | 7 | 15 |
| Lapsed (away days 15–35) | 2 | 3 | 5 | 9 | 12 | 40 | 47 | 56 |
| *v1 casual / commuter / heavy* | *3 / 2 / 1* | *7 / 4 / 1* | *16 / 7 / 2* | *31 / 11 / 4* | *48 / 17 / 6* | *– / 30 / 10* | *– / 43 / 15* | *– / – / 20* |

- GAME.md (line 87) says "about five to six weeks of steady play to the top" and "Mail routes in about four weeks". The commuter reaches Mail on day 20. The heavy player reaches the top on day 15.
- Rescue depends on luck (3 rescue jobs during real suspensions), which is why the casual player can beat the commuter to it.

### 4.2 Career ranks (lifetime profit)

| Archetype | Agent $1k | Superintendent $15k | Traffic manager $60k | Vice president $120k | President $250k | Chairman $500k |
|---|---|---|---|---|---|---|
| Casual | 4 | 20 | 37 | 56 | 96 | ~day 170 (projected) |
| Commuter | 3 | 12 | 28 | 44 | 75 | ~day 132 (projected) |
| Heavy | 1 | 5 | 11 | 20 | 38 | ~day 72 (projected) |

### 4.3 Weekly snapshots (profit per day / upgrade levels out of 38 / branches / medals out of 20 / milestones out of 34)

| Week | Casual | Commuter | Heavy |
|---|---|---|---|
| 1 | $426 / 13 / 0 / 0 / 5 | $864 / 20 / 1 / 0 / 8 | **$5,114 / 35 / 9 / 9 / 20** |
| 2 | $759 / 25 / 1 / 0 / 9 | $1,606 / 32 / 3 / 0 / 11 | $6,744 / 35 / 14 / 11 / 26 |
| 4 | $1,813 / 34 / 8 / 6 / 17 | $3,580 / 35 / 12 / 9 / 21 | $7,423 / 35 / 17 / 11 / 29 |
| 8 | $3,251 / 35 / 15 / 9 / 24 | $4,101 / 35 / 17 / 10 / 27 | $6,849 / 35 / 22 / 11 / 33 |
| 12 | $3,378 / 35 / 18 / 10 / 28 | $3,879 / 35 / 20 / 10 / 30 | (run ended day 60) |
| 17 | $3,475 / 35 / 20 / 10 / 31 | $4,128 / 35 / 22 / 10 / 32 | |

Medals stall at 10–11 of 20 by weeks 2–4 in every run. The missing medals are outer Commuter Rail lines: branch canvassing only reaches 30 km and mainline jobs only 12–45 km from the hubs. After that the "network" milestone is the only history entry left.

```
Profit per day, 7-day average (C casual, M commuter, H heavy, L lapsed)
     7649 |             H
     6954 |    H      HHHHHHHHHHHHHHHH HH
     6259 |   HHHHHHHHH               H
     4868 |  H
     4172 | H                           M M          MMMM   MMMM
     3477 | H          MMMMMMMMMMMMMMMLLLLLLLLMMMMMMMMC MMMMM  CMMMMMMM
     2782 |H        MMMM  CCCCCLLLLLLLLL   CCC   CCCCC CCCCCCCC CCCCCC
     2086 |H      MMM    CC   LL              CCCC
     1391 |     LL    CCC    LL
      695 | LLLLCCLLCCC     LL
        0 |LCCCCC  LLLLLLLLLL
          +------------------------------------------------------------
           day 1                                                day 120
```

### 4.4 First session, first days

| | Casual | Commuter | Heavy |
|---|---|---|---|
| First payout | ~30–60 min after the first session **ends** (minute 539 of day 1) | 71 min after the first ride starts (after it ends) | 74 min after the first session starts |
| First upgrade | Day 2 (the next session) | That evening | 85 min in, during session 2 |
| Charters on day 1 | 0 | 0 | **2 (Heavy freight and Street routes, 44 deliveries)** |

- The starter job (`contracts.ts:353-368`) has a best time of 12–18 minutes and a window of 1.5× + 6. A 10-minute session cannot see it pay.
- The bot skipped the starter for bigger jobs. The UI lists the starter first (`+page.svelte:88`), so a real player's first payout comes in about 15–25 minutes. That is fine for a commuter, still too long for a 10-minute check.
- The first "wow" moments come late or offline for casual players: a live job seized, a medal, a train they watched carry their cargo.

### 4.5 When each archetype runs out of meaningful goals

| Archetype | Ladder done | Upgrades done | New content stops | Left after that |
|---|---|---|---|---|
| Heavy | Day 15 | Day 7 | ~Day 15 (medals stall in week 2) | Branches (one every 7–10 days), career ranks (Chairman ~day 72), New York (open from day 7). **Practically dry after ~3 weeks**, apart from New York |
| Commuter | Day 52 (rules on day 27) | Week 4 | ~Day 30 | Branches and ranks. **Dry around weeks 6–8** |
| Casual | Day 49 | Week 6 | ~Day 40 | **Dry around weeks 8–10** |
| Lapsed | Resumes exactly where it left off | | | Nothing lost or gained. With no mail before leaving it earned $0 while away. No welcome-back moment |

### 4.6 Many sessions a day against one

- There is no daily cap or diminishing return, and none is needed for income: depot slots are the natural limit.
- At the plateau the heavy player takes 60 jobs a day against the casual player's 13. They earn 2.2× the profit for 8.7× the sessions.
- Each extra session is worth about $300 late. Early, the heavy player races ahead: 12× the casual player's income in week 1, 2× by week 8.
- The real asymmetry is **content consumption speed**, not income. Charters are gated by counts (deliveries, on-time runs, lines, mail runs) that scale with sessions. Nothing scales with days.

---

## 5. Retention systems against best practice

Reference points:
- Self-Determination Theory in games (Ryan, Rigby and Przybylski 2006): **autonomy, competence, relatedness**.
- The idle-game cost and income maths: exponential costs against polynomial income, then prestige to reset the curve ([Pecorella, *The Math of Idle Games*](https://gamedeveloper.com/design/the-math-of-idle-games-part-i), [part III](https://gamedeveloper.com/design/the-math-of-idle-games-part-iii)).
- Duolingo's streaks: big retention gains, but streak anxiety and the need for freezes ([Duolingo streak research](https://blog.duolingo.com/how-duolingo-streak-builds-habit), [improving the streak](https://blog.duolingo.com/improving-the-streak)).
- Pokémon GO's strict daily catch streak alongside **lenient** Research stamps: 7 non-consecutive days earn a Breakthrough ([daily bonus](https://pokemongo.com/news/daily-bonus), [streak rules](https://pokemongohub.net/post/wiki/daily-weekly-streaks/)).
- Mini Metro's weekly "pick one of two" upgrade, which makes scarcity a choice.
- OpenTTD's time-based cargo payment, which this game already copies well.

| System | State | Assessment |
|---|---|---|
| Daily seeded board | Good | A fair shared board, but its **shape never changes**: the same 10 slot kinds every day (`contracts.ts:74-85`). No "today's special", no daily theme |
| Leaderboards and social | Missing | `daySummary`/`weekSummary` (`store.svelte.ts:363-380`) are not wired to anything. No relatedness pillar at all. Friend groups are listed under "Coming next" |
| Streaks | Absent (good) | Avoids streak anxiety. But there is also no gentle return reward. The Pokémon GO Research model (non-consecutive days) fits a slow game |
| Daily objectives | Weak | 3 a day from 13 templates with flat $30–$80. Most are met by playing normally ("Deliver two contracts on time", "Use three lines"), so they add no new behaviour. No choice, no late-tier variants. They pay 28% of a casual player's week-1 income and almost nothing later |
| Seasons | Thin | 8 Boston events covering ~37 days, 24 of them the Holiday rush. Gaps: 1 Jan–12 Feb, 21 Apr–3 Jul, 5 Jul–mid-Oct (`seasons.ts`) |
| Achievements (company history) | Decent, then exhausted | 34 milestones. Heavy player: 33 of 34 by week 7. The last ("network") is effectively out of reach (see medals). Minor: `d1000` is listed before `d500` (`company.ts:110-112`) |
| Line medals | Good idea, stalls | 20 lines. Subway and streetcar lines are done in weeks 2–4. Outer Commuter Rail lines need branches out on the line, which the game never hints at. There is no progress pull |
| Ticket-book stamps (284 stations and landings) | Under-used | The best real-world hook (you must physically be there), but the reward is only +10% on matching jobs. No set bonuses, line pages, or rare stamps. Not verified by the server |
| Client trust | Weak | Thresholds at 3 and 6 saturate in 7–10 days. Ends at 8–10 for almost every client. No story, requests or unlocks. Lost only when late, which with real delays reads as unfair |
| Career ranks | Good spine | Ranks roughly double in cost, and their perks change play a little (depot slots, rush pay). Chairman at ~72 / 132 / 170 days, then nothing |
| Live jobs (6 types) and rescues | Strongest hook | Real trouble becomes a paid opportunity, which is exactly the owner's thesis. Rescue jobs need a suspension in progress: excitement, but a gate that depends on luck (charter 8 needs 3) |
| Long contracts | Good | Two a week, with a bonus and trust at stake. A good mid-term goal; could carry client stories |
| Absence handling | Good, with no welcome back | Rent pauses and mail pays. There is no "while you were away" summary or homecoming moment |

**Variable rewards.** The game's variable reward is real-world randomness (alerts, crowding, weather), which is the ethical kind. Lean into it: announce live and rescue jobs well, and give rare goods and clients. Do not add paid or chance-based prizes.

---

## 6. Variety in the early and late game

### 6.1 Content available at each tier (Boston; 28 days of real boards, `variety.ts`)

| Tier | Cargo kinds | Clients | Objective templates | Board jobs takeable of ~15 | New mechanic |
|---|---|---|---|---|---|
| 0 City cartage | 3 | 5 | 6 | 4.8 (newspapers only 5–10 am, programmes only 4–8 pm) | — |
| 1 Heavy freight | 6 | 10 | 8 | 9.0 | Elevators, cracking, multi-train bulk |
| 2 Street routes | 7 | 10 | 9 | 10.0 | Buses |
| 3 Perishables | 10 | 12 | 10 | 13.0 | Branches, VIP, multidrop |
| 4 Mainline | 11 | 12 | 12 | 14.0 | Commuter Rail |
| 5 Harbor | 12 | 12 | 13 | 15.0 | Ferries |
| 6 Mail | 13 | 13 | 13 | 15.0 | Passive routes |
| 7 Rules | 13 | 13 | 13 | 15.0 | Standing orders, other city |
| 8 Rescue | 13 | 13 | 13 | 15.0 | 2.2× rescues |

Other pools are small across the whole game:
- About 50 goods names, 2–5 per kind.
- 6 live-job types and 8 seasonal events.
- 22 rush jobs a day, all parcels.
- 2 consignments a day (parcels, heavy or bulk).

### 6.2 Early game

- **Casual players:** variety is thin in the first session or two. At tier 0 a lunchtime check sees about 3 takeable board jobs (two parcels and a consignment) plus one or two parcel rush jobs. Everything is parcels across town, from 5 clients, and the first unlock (8 deliveries) takes a casual player into day 2.
- **Heavy players:** they see the opposite problem, three charters on day 1.
- **Suggestions:**
  - A "first week" curriculum of hand-authored jobs that teach one idea each: watch your crate ride; a change of train; take a live job; pick economy on a roomy job and priority on a tight one.
  - A daily featured client.
  - Put a non-parcel kind in tier 0 (for example a small "letters and documents" kind with a very short window).

### 6.3 Late game

- After Harbor (heavy day 4, commuter 12, casual 17) the ladder adds features (mail, rules, rescue) but no new kinds of work.
- After the top charter there is nothing structurally new: the same board, the same clients, the same 6 live jobs, bigger numbers.
- The late game needs **new decisions**, not new multipliers. Section 9 suggests:
  - specialised branches;
  - client relationship arcs;
  - weekly or seasonal "campaigns" built from the live network;
  - rare cargo;
  - New York's own mechanics.

---

## 7. Expansion to another city (New York)

**How it works** (`reducer.ts:172-183`, `meta.ts:45-48`, `nyc.ts`):
- At the home city's Dispatcher rules charter a company may open an office in New York for $2,500 (a second city costs $4,000).
- The office starts at New York's charter 0 and climbs New York's 8-charter ladder on work done there.
- **Shared** across cities: cash, upgrades, Dispatcher rules, mail (which runs in the home city only), career rank, depot slots, and the branch count that prices the next branch.

**When each archetype reaches it:** heavy day 7, commuter day 27, casual day 38, lapsed day 47. The price is under one day's income for all of them: commuter ~$3.5k a day by then, heavy ~$6k.

**Simulated second act** (commuter schedule, 30 days in New York only, v1 logic):

| | Fresh New York company | Boston company expanding |
|---|---|---|
| Day each New York charter reached (0–5) | 1, 2, 4, 9, 14, 26 | 1, 1, 3, 5, 10, 23 |
| Day-1 profit | $462 | $973 |
| Profit, first 30 days | $44,590 | $47,993 |
| Upgrades bought in New York | 37 levels over 15 days (the novelty driver) | None: everything is already owned |
| Branches | 0 → 9 at $400–$7,350 | 7 → 13 at **$4,750–$13,250** (the company-wide curve) |

**Assessment:**

- **It is a re-climb, not a second act.** Charters are gated by delivery counts, and deliveries are limited by sessions and slots. So the expanded company climbs only 3–4 days faster than a new one. Meanwhile the part of the early game that delivered something new every day, buying upgrades, is gone.
- **What is genuinely new:** trains all night (`allNight`), 47 medal lines over 755 stations, the LIRR and Metro-North, NYC Ferry, and 4 New York seasons.
- **What is the same:**
  - The same 12 cargo kinds and the same board shape.
  - 11 clients, 9 of them Boston's trades under new names.
  - The same 12 objectives.
  - Fewer charters than Boston: no bus charter, and no street jobs because New York has no bus-only terminals.
- **Boston goes stale.** Depot slots are shared and the engine plays one city at a time, so playing New York idles Boston except for mail. Nothing pulls the player back except rescues.
- **Branch pricing carries over.** `branchCost(s.branches.length)` counts every city (`reducer.ts:164`). A company with 12 Boston branches pays $13,250 for its first New York branch. New York's medals depend on branch canvassing, and its lines run to 41–62 stations. So New York medals and the medal-gated charters (rules needs 1, rescue needs 3) are much slower.
- **Bugs found while checking this:**
  - The "Every station on the network served" milestone compares `s.medals.length` (medals in **every** city, `progress.ts:201`) with the current city's line count (`company.ts:137`). New York medals therefore count toward Boston's "network" milestone.
  - `repTotal` sums reputation over every city's lines (`progress.ts:81`). New York's Railroads gate (`repTotal: 40`) is already met by Boston reputation.
- **Recommendations:**
  - Depot slots per city (or "office staff") so both cities run at once.
  - A branch cost curve per city (or count only that city's branches).
  - 1–2 mechanics and upgrades only New York has. A night shift: night jobs pay more and are only possible there. Express against local trains.
  - New-York-only cargo (Garment District bolts, Fulton fish at 4 am).
  - Intercity freight between Boston and New York (an abstracted Amtrak or Fall River Line leg) that ties the two economies together and keeps Boston active.
  - Treat opening a city as a soft prestige: a "New York Branch Manager" career track and a fresh collection book.

---

## 8. Findings with evidence

| # | Finding | Evidence |
|---|---|---|
| F1 | No per-day pacing; heavy players finish the ladder in 15 days and the upgrades in 7 | Charters are gated by counts only (`boston.ts:39-108`, `meta.ts:82-91`); heavy run §4.1 |
| F2 | Priority is close to dominant: its surcharge is refunded on any miss | `tuning.ts:137-140`, `routing.ts:824-825`, `movement.ts:243`; §3.3 table |
| F3 | Economy dominates once porters are maxed (fits 91–100%) | `kinds.txt` (maxed); `PORTER_SHARE` and `ECONOMY_WAIT` in `tuning.ts:126,134` |
| F4 | VIP and street are traps for small loads | `TARIFF_CRATES=10` (`tuning.ts:142`, `routing.ts:820`); VIP $0.66/min and 63–91% tariff |
| F5 | Rep and trust saturate in about a week into a flat +40% | `pay.ts:27-31`, `meta.ts:113-115`, `movement.ts:248-253`; trust ends at 8–10 for most clients in every run |
| F6 | Objective rewards don't scale | `boston.ts:131-143`; 28% of casual week-1 income, ~0% of heavy late income |
| F7 | Fixed prices shrink to nothing; only branches remain as a sink | `static.ts` output; §3.2 |
| F8 | Medals stall at 10–11 of 20; outer Commuter Rail stations are out of reach | Canvassing ≤ 30 km (`contracts.ts` branchContracts), mainline 12–45 km (`contracts.ts:177-187`) |
| F9 | Seasons leave long gaps | `seasons.ts:41-150` |
| F10 | The first payout falls outside a 10-minute session | Starter bestMin 12–18 (`first.ts` output), window 1.5× + 6 (`contracts.ts:366`) |
| F11 | Stamps are not verified by the server (+10% pay) | `dispatcher.ts:717-720`, `pay.ts:39` |
| F12 | Cross-city medal and rep leaks; branch curve shared across cities | `progress.ts:81,201`, `company.ts:137`, `reducer.ts:164` |
| F13 | Doc drift | GAME.md:42 gives priority as 1.6× + $3, but the code charges standard + 10% of pay, refundable. GAME.md:87 timings against §4.1. GAME.md:142 "within 7%" still holds, but the thinking bot is not the winner |
| F14 | No test pins the pacing curves, so balance can drift unnoticed | The balance tests check behaviour, not numbers (`lategame.test.ts`, `content.test.ts`) |
| F15 | Real delays cost trust even when they start after a job is accepted, with no allowance | `allowance.test.ts` ("gives nothing for trouble that starts after the job is taken"); `movement.ts:253` |

---

## 9. Proposed tuning changes (numbers)

Each change should be checked with the archetype harness before it ships. The aim is a 7-day hold on the heavy player and outcomes that differ by service, not equal ones.

1. **Days of standing on charters** (new `need.days`, counting service days with at least one delivery):

   | Charter | Days needed |
   |---|---|
   | Street | 2 |
   | Perishables | 4 |
   | Mainline | 7 |
   | Harbor | 10 |
   | Mail | 14 |
   | Rules | 18 |
   | Rescue | 24 |

   - Casual and commuter players are barely affected: they already take about this long.
   - The heavy player goes from 15 days to the top to about 24, and from 7 days to Rules to about 18.
   - This is the "fair diminishing return": it counts days, never hours, and costs absentees nothing.
2. **Priority guarantee:** refund 50% of the surcharge instead of 100% (`movement.ts:243`). Or keep the full refund only when an alert on the route began after acceptance, which gives live data a role. Raise `PRIORITY_SHARE` from 0.10 to 0.12. Target: "always priority" ends about 5% *below* careful play.
3. **Economy:**
   - `ECONOMY_WAIT` 3 → 5 minutes.
   - In the live engine, economy cargo cannot board a train above about 70% crowding (the crowding data already feeds packed-train jobs).
   - Economy `tariffMul` 0.55 → 0.5 to keep the saving attractive.
   - Target for a maxed company: economy fits 60–75% of jobs, not 91–100%.
4. **Small loads:** charge the tariff on `max(0.4, crates/10)` of a 10-crate load rather than `max(1, …)`, and raise VIP's rate from 3.4 to 5.0. Target: VIP at about $1.2/min with a 35–45% tariff, so it is a premium high-risk job, not a trap.
5. **Trust as a long track:**
   - Standing levels at 5 / 15 / 35 / 70 / 120 on-time deliveries (cumulative, never lost), worth +4% each up to +20%.
   - Unlock client-specific long contracts at level 3 and a named story job at level 5.
   - Take trust away only for lateness the player controlled (no alert on the route after acceptance).
6. **Reputation:** 0.02 → 0.01 per point, cap 0.2 → 0.15 (15 on-time runs per line), and show it as "line familiarity" on the line page.
7. **Objectives:**
   - Reward = max(listed, 6% of the trailing 7-day average daily profit).
   - Add a late-tier pool: "on time through a live suspension", "a harbor job and a Commuter Rail job in one day", "deliver for 4 different clients".
   - Let the player swap one objective a day (autonomy).
8. **Weekly breakthrough:** meet at least one objective on any 5 of 7 days for a "weekly consignment" (about 1.5 days of profit, or a rare collectible good). No penalty for missing a day.
9. **Starter job:** 2–3 stops (best time 5–9 minutes), window 2× + 4, and a second starter as soon as the first lands. The first payout and first upgrade then fit inside a 10-minute session.
10. **Medals:** let canvassing on Commuter Rail lines reach the whole line (drop the 30 km limit for commuter routes), and point 1 in 5 mainline jobs at an unserved Commuter Rail station.
11. **Late-game prices:**
    - Keep the branch formula but add **branch specialisations** for $2k–$20k each (cold store, freight yard, wharf, night office), one per branch. This adds choice, not just numbers.
    - Extend career ranks beyond Chairman ($1M, $2M, $4M) with titles and cosmetic perks.
12. **Seasons:** fill the gaps with Boston events:
    - Opening Day at Fenway (early April)
    - Boston Calling (late May)
    - Harborfest (early July)
    - "Allston Christmas" move-in day (1 September)
    - First Night (31 December)
    - Head of the Charles already exists; widen it to a week

    Aim for one event every 3–5 weeks.
13. **Bug fixes:** city-scope the network milestone and `repTotal`; decide deliberately whether branch pricing should be company-wide; fix the milestone order; update GAME.md.
14. **Pin balance in CI:** a 10-day harness run with assertions on the charter days for the commuter and heavy schedules, and on service spreads (careful ≥ always-X).

---

## 10. New or reworked systems, ranked by impact and effort

| Rank | System | Impact | Effort | Why |
|---|---|---|---|---|
| 1 | Days-of-standing charter gating (9.1) | H | S | Fixes the heavy player's content burn with no punishment for absence |
| 2 | Service decision repair: priority refund, economy crowding, small-load tariff (9.2–9.4) | H | S | Makes the core choice matter; ties it to live data |
| 3 | Disruption as story: no trust loss for trouble after acceptance, "weathered the storm" bonus and milestones, push alerts for rescues | H | S–M | Turns real delays from frustration into excitement (overlaps the engine audit) |
| 4 | Scaled objectives, late pool, swap one, weekly 5-of-7 breakthrough | H | S–M | Daily and weekly cadence without streak anxiety |
| 5 | Friend and daily leaderboards on the seeded board (needs stamp and messenger verification) | H | M | Adds the missing relatedness pillar; the hooks already exist |
| 6 | Client relationships 2.0 (standing track, client contracts, story beats, client of the week) | H | M | Late-game variety and meaning |
| 7 | New York as a second act: depot per city, branch curve per city, New York-only mechanics, intercity jobs | H | L | Gives a real second act and keeps Boston alive |
| 8 | Late-game choice sinks (branch specialisations, rolling stock) | M–H | M | Gives money a purpose after week 4 |
| 9 | Collections: stamp line pages with set rewards, a goods catalogue (~50 goods), rare cargo | M | S–M | Long-tail goals that reward real riding |
| 10 | Seasonal calendar fill (9.12) | M | S | Freshness through the year |
| 11 | First-week curriculum and a shorter starter (9.9) | M | S | First-session "wow" for casual players |
| 12 | Medal reach (9.10) and medal progress hints | M | S | Unsticks the late collection |
| 13 | Welcome-back digest with a small capped "rested" bonus (for example +25% on the first 5 jobs) | M | S | Gives lapsed players a homecoming moment |
| 14 | Career ranks past Chairman | L–M | S | A long tail for veterans |

---

## 11. Risks

- **Over-correcting pacing** could make the commuter's early days slower. Gate only from tier 2 up, and check casual and commuter curves stay within ±2 days.
- **Priority and economy changes** shift on-time rates and trust. Retune `WINDOW` if fully upgraded rail drops below about 80% on time (GAME.md target 88%).
- **Scaling objective rewards** with income adds a little inflation. Cap them at about 10% of a day.
- **Shared seeded content and leaderboards** reward exploits. Server verification of stamps and messenger check-ins should come first.
- **Simulation fidelity:**
  - One seed and synthetic disruptions.
  - The bot never forgets to check in and always fills every slot.
  - No stamps, no messenger jobs, no reroute skill.
  - The New York runs used the one-job-per-check logic.
  - Real players will be slower. Use these as relative curves.
- **The real MBTA disruption rate** (rescue frequency) may differ from the simulated 70% of days. Check against D1 alert history.

## 12. Open questions for the owner

1. What is the intended session length for the core player: a 25-minute ride or a 5-minute check? That decides the starter job and objective design.
2. Should a heavy player be held to roughly the same calendar as a commuter (days of standing), or is racing ahead a feature, with New York as the pressure valve?
3. Is branch pricing across cities meant to be shared (a sink), or should each city have its own ladder?
4. Should trust ever go down for real-world delays the player could not foresee?
5. Are leaderboards coming soon? If so, stamp and messenger verification moves up the list.
6. Is there appetite for a soft prestige (for example "found a new company in another city and keep your career and collections")?

---

## Appendix: files

All in `/tmp/claude-0/s/616277899820/scratchpad/balance/`:
- `arch.ts`: the archetype harness (Boston). `archnyc.ts`: the New York version (fresh or expanding).
- `curves.csv`: daily curves for every archetype and both New York runs.
- `casual-careful-120.csv` / `.json`, `commuter-careful-120.csv` / `.json`, `heavy-careful-60.csv` / `.json`, `lapsed-careful-70.csv` / `.json`: the main runs.
- `v1-*.csv` / `.json`: the one-job-per-check variant.
- `svc-economy.csv`, `svc-standard.csv`, `svc-priority.csv`: the controlled service runs.
- `nyc-fresh-commuter-30.csv`, `nyc-expand-commuter-30.csv`: the New York runs.
- `report-v2.txt`, `report-v1.txt`, `report.py`: weekly tables and ASCII charts.
- `kinds.txt` / `kinds.ts`: pay per minute, tariff share and window fit by kind and service.
- `static.ts`: upgrade, branch, medal and milestone price ladders.
- `variety.ts`: content counts per tier for Boston and New York.
- `medals.ts`, `first.ts`: medal line sizes, and starter and board samples.
