# Stand Clear audit: combined findings and draft plan

19 December 2026. This draws on five read-only audits in this folder: `01-ui.md`, `02-engine.md`, `03-backend.md`, `04-balance.md` and `05-transit.md`. A daytime recheck (`06-daytime.md`) is scheduled for 12:30 pm Boston time today and will confirm or correct the overnight findings. This plan is for discussion: nothing has been changed.

Limits on the evidence:
- The live-site tests ran at about 1:30 to 2:30 am on a Saturday. So the Commuter Rail and ferry findings, and the daytime route-choice screen, were judged from the code.
- The engine and balance numbers come from 2 days of recorded trips and from a simulator bot that never forgets to check in. Treat the percentages as relative, not as forecasts.
- Real play (the owner's own company, read-only, 16–18 Dec) outweighs both models. Of 94 jobs, 87 were on time (93%), including 62 of 65 on the busiest day. Deliveries came in a median 3.7 minutes *quicker* than the estimate shown when the job was taken. Tariffs were only 9–10% of pay. Priority was never used. 11 of 45 tracked shipments dipped below zero spare mid-trip and then recovered. So the game errs on the easy side, not the hard side (section 1a).
- The app's 1,285 tests all pass.

---

## 0. Status (kept up to date)

Branch: `claude/busy-dijkstra-6hr45z`. **Merged to `main` and live on 19 Dec (`69d735f`)**: standclear.org and the live Dispatcher both run it, with no tick errors. Later work stays on the branch until the next merge. Last updated 19 Dec 2026.

**Legend:** ✅ done on the branch · 🔄 in progress · ⏳ waiting on something · ⬜ not started

### Done
| Item | Plan ref | Commit(s) | Notes |
|---|---|---|---|
| ✅ Five audits and the combined plan | — | `audit/01`–`05`, this file | Read-only |
| ✅ The owner's ledger analysed | 1a | — | 93% on time; estimates about 4 min pessimistic; tariffs 9–10% of pay; Priority never used |
| ✅ Staging Dispatcher | 0.1 | `dd7b22d` | `boston-express-staging.fonur.workers.dev`: its own Durable Object and D1 (`boston-express-staging`, created via the Cloudflare connector). Ticks every 60 s, no cron. Deployed from any branch but `main` by `worker-staging.yml` |
| ✅ CI audit and local builds off production | 0.1 | `dd7b22d` | `audit.yml` builds against staging. Production CORS drops localhost; this takes effect on production only when merged to `main` |
| ✅ Tick stages isolated, per-company failures isolated, stale feeds not settled | 0.2 | `8e27134` | A city is skipped if its trains are older than 2 min |
| ✅ Timeouts | 0.2 | `ded6cef` | MBTA 10 s (was 25 s), pass-through 10 s, push 5 s |
| ✅ Pass-through hardened | 0.3 | `0c0e4fe` | `worker/src/proxy.ts`: allowlisted parameters, canonical cache key, 120 requests a minute per IP (ratelimit namespaces 4170 production, 4171 staging). **If the app's MBTA calls change, update `PARAMS` in `proxy.ts`** |
| ✅ Ticket book and stamps checked and capped | 0.4 | `be0b523`, `ec9b06e` | Only new stamps from a device are checked; stamps a company already holds are never dropped |
| ✅ Docs match the code | 0.6 | `abe1faa`, `ec9b06e` | README, DATA.md, GAME.md, schema comments |
| ✅ Estimates, tariffs, windows and service levels analysed | 3.4 | `audit/07-estimates-tariffs.md` | Tariffs are flat $/km while pay grows about 1.9×. Windows come from the timetable minimum. 13 mismatches between the card, gauge and engine. The proposed `quote()` model, at a 0.25 tariff share, turns a late-game careful-play margin of +1.9% into +8.3% and full pay on the fastest route into 74–92% everywhere. It costs 16–19% of profit per job, so it needs the upgrade retune |
| ✅ Engine fixes | 1.1–1.6, 4.6 | `bf4773b`…`a75a91d`, merged `b92653f` | F1: a train that leaves the feed delivers only on evidence (seen at the end, or the last hop of a trip ending there, after 3 min). Otherwise the cargo is put off at its last known stop, or waits while the line's feed is down. F2: catch-up follows trains still in the feed and holds cargo on lines suspended now. Route tags are re-read after load time. Milestones, reputation and branch prices are scoped per city (engine 11 migration). A New York office costs $50k, the next $80k (provisional). Every clock reads the city's own time zone. New York's alerts are classed as Boston's are. Root tests 1,285 → 1,322 |
| ✅ Engine follow-ups | — | (this commit) | The office page's next-branch price counts only this city's branches; New York's crowding estimate uses New York's clock |
| ✅ UI fixes | 0.5, 1.5, 1.7 | `a9da4da`…`21e191b`, merged `4fab0e5` | **Board:** shows "No live data" (with the reason and since when) when offline, when the Dispatcher is down, or when data is over 2 min old (5 min overnight), instead of "Running normally"; the masthead dot is lit only while data arrives. **Station pages:** line-wide alerts with line chips; the time always shows, with the MBTA status underneath; service by hour counts both directions and the folded stops (Long Wharf, Hingham, Braintree now right); offline it lists departures from the timetable on the phone. **Search:** Long Wharf, Central Wharf, Lovejoy Wharf and Logan aliases. **Pinch zoom** back, and no sideways scrolling at 200%. **Music** off unless chosen. The station page's service-by-hour call changed but fits `proxy.ts` `PARAMS` as is. Root tests 1,326 |
| ✅ Estimate fixes with no balance change | 3.4 (07 step 1) | `64ae17f`…`9882404` | The changes:<br>• M1: Economy's wait comes before the train lookup (South Station→Framingham at 9 pm: card 53 → 110 min, as the engine does it).<br>• M2: one train-space rule for the engine, card and gauge.<br>• M3: no phantom "left behind".<br>• M5: pace isn't counted twice.<br>• M6: the shortlist and "Safest" come from the gauge, and ways over 95% are dropped (5 of 39 at 5:30 pm before, 0 after).<br>• M7: the board shows real pay (+55% for a late company at rush).<br>• M9: the projection remembers waiting, so fewer false "running late" pushes.<br>• M13: docs fixed.<br>• A 2.6× speed-up in local-time lookups.<br>No amounts changed. The simulator's bots earn 2–15% more only because the shortlist is better. Root tests 1,338 |
| ✅ Server tests 16 → 42 | — | — | A real Dispatcher harness in `worker/test/support/`. Verified on staging: no tick errors; a junk parameter gets 400 |
| ✅ Slow gates on the charter ladder | 4.1 | `98d978b`, `1f80924`, `048c584` | Good days per charter (Street 2 … Rescue 24), the Commission's logbook (7 entries, field or desk way, one table in `tuning.ts`), probation on new cargo (one at a time until 3 good days). Charters stored by ladder id. Engine 12 migration keeps every held charter and backfills from the ledger. Heavy player tops out on day 24 (was 15); casual and commuter players stall at entries tied to hours they never play: an owner decision |
| ✅ The second balance, built behind a switch (off) | 3.4 (07 step 2), 3.5 | `2361cb5`…(this branch) | `BALANCE.rules` in `tuning.ts`, default 1 (today's rules, unchanged: v1 sims match the old code day for day). Rules 2: class-rate tariffs (25% of V × route index × service, capped at 45% of V for standard), Priority sells certainty (3-min hold on railroads and boats, half change time, packed trains, surcharge back only for trouble after acceptance), Economy's 60% crowd rule and 12-min cut-off, deadlines posted from the timetable for a porters-2 company (q 0.65/0.75/0.85, spare stretched 2.25×), upgrade price table (about $100k for all levels). Card shows "Live: arrives … · Deadline …". Engine 13 (fields optional, nothing rewritten). CI pin `balance.test.ts` in the worker workflows. Careful play beats the best fixed strategy by 3.5–4.5%, short of 07's 6%: see GAME.md and the report. Root tests 1,370 |
| ✅ Second balance switched on, live 21 Dec (`c98767d`) | owner 19 Dec | (this branch) | Owner's calls on the report: keep the 3.5–4.5% careful-play margin (pin at 1.03); the first two charters' cargo is timed for a company with no porters (`WINDOW_Q.earlyKinds`, `earlyPorters: 0`), lifting a new company's fastest standard way from 44% to 51% on time with the margin intact (early 1.066, mid 1.041, late 1.035); upgrade levels past the first charter's at 0.75 of the harness table (all levels about $75k, was $100k; today $23k), so casual players finish about when the ladder ends and heavy ones early: their late game is the building. Player simulation (shop finished / ladder ends): heavy day 18 / 24 (today 18), casual+ 49 / 51 (today 38), commuter+ 32 / 52 (today 27); early profit a day at or above today's (casual+ first charters $521, $666 against $501, $589), late about 6% under. Old-rules tests pinned to rules 1 (`firstBalance()`); CI late on-time bound 0.97 (96% on its two moments, 87% across the harness) |
| ✅ Trains running past a platform | owner 21 Dec | `fe7356a` | On 19 Dec southbound Orange trains bypassed Mass Ave with no readable alert (0 of 153 trips called; 70 of 147 on the 20th); a 48-crate consignment waited a day. Two subway or light rail trains seen going past a waiting lot's station now hold it as closed that way (auto-reroute with the rule on); a train that calls clears it |
| ✅ MBTA arrival predictions on the server | 2b, 3.1 | `e30fcdc`, `6b08724`, `777e4a2`, `4564640`, `3bd33f1`, `87bb761`, `2fcde7d`, `a8c03d3` | The Dispatcher fetches V3 `/predictions` for the rail and boat routes once a tick (about 80 KB gzipped, ~10 ms to parse; the CDN's `TripUpdates.pb` is 320 KB and ~40 ms to decode, buses included). Each train carries its next three predicted stations within 30 min and its trip's SKIPPED stations in `/live`: Boston +1.7 KB gzipped (18 KB, +9%), New York +4.8 KB (21 KB, +23%), from the MTA feeds already read. Uses: where a train is in words ("arriving at" within 30 s of its predicted arrival or past it), the Telegraph's estimates (cargo aboard: its train's arrival at the leg's end; on the platform: the next train predicted there), and the next two trains both skipping a waiting lot's subway or light rail station hold it as the passing rule does. The phones' per-lot `/predictions` calls are gone. Skipped stations ride on the vehicles the tick is given, so phone and server read the same; predicted times never reach the engine. Unmapped terminal and railroad tracks (20, e.g. `Alewife-02`, `NEC-2287-03`) are looked up once. Root tests 1,375 → 1,403, worker 42 → 45 |
| ✅ Details open in sheets, the list stays put | owner 21 Dec | `1299d89` | Jobs, the trip's story (Recently delivered and the telegraph) and the in-transit waybill open in one `Sheet.svelte` (Close, Escape, tap outside, back button; focus returns to the row). Taking a job keeps the scroll; its row goes and focus moves to the next job. The job sheet has a small map of the job's ends. The telegraph strip no longer shows over the office (it pushed the page down 58 px after each job taken) |
| ✅ The trip's history on the route ladder; explanations swept | owner 21 Dec | `ba91ba8` and the next | A finished trip opens as a one-column route ladder of the legs it really rode (`storyLegs` in `engine/story.ts`), each line in its colour and badge, changes ringed, what happened beside each station with its clock time, coloured by tone. Replay controls and `StoryGlyph` pictograms gone; the waybill strip and in-transit ladder use tone dots and the same labels. Explanatory notes removed under the owner's rule (rush note, "What these mean", "How long contracts work", "How offices work", "How branches work", medal and trust notes); facts not shown elsewhere became short labels ("13% late" on the gauge, "3 trains", economy/priority effects, "+15% pay · 1 min changes · 2 jobs a day") |
| ✅ Office and job sheet fast on a mid-range phone | 2.5 | `0210490`, `1645cbc`, `cf23cb1`, `3578668` | Measured with Playwright, Pixel 5, CPU throttled; a new company (9–10 jobs) and a late one (24–25 jobs, 14 branches); the same build before and after. **4×:** Office rows 1.9–2.6 s → 0.67–0.89 s new, 3.6–3.8 s → 1.16–1.18 s late; longest load task 1.6–2.3 s → 0.39–0.56 s new, 3.0–3.2 s → 0.76–0.77 s late; job sheet open 0.4–2.0 s → 0.16–0.54 s new, 1.0–2.2 s → 0.24–0.54 s late. **6×:** rows 3.6 → 1.6–2.1 s new, 5.4 → 2.2–2.4 s late; job open 0.8–2.7 s → 0.2–0.8 s new, 2.0–2.7 s → 0.34–0.9 s late. No long tasks while idle (was up to 0.46 s). The cost was the gauge's 300 played-out trips re-reading the timetable, not the route search: timetable lookups (headways, service spans, next trains, calendar day, the stopping orders) are remembered per minute, per day or per stopping order and forgotten when a timetable is loaded; the planner shares board waits between searches; the network is held as raw state (the deep proxy's `get` was the largest single cost); a job's card reuses the gauge the shortlist computed (`gaugedOptions`); maps share line paths, water and the old survey. Same answers: engine outputs for Boston and New York at six moments are byte-identical before and after (the golden run itself 123 s → 25 s). No Web Worker: not needed at these numbers, and the engine's module state would have to be mirrored. Left: the daily board (~0.3 s at 4×) and the first sheet's first layout. Root tests 1,428 → 1,436 (`lookups.test.ts`, `schedule.test.ts`) |
| ✅ Ready for more players: batched saves, idle eviction, a lighter `/live`, pull back-off, no push while open | 0 leftovers, 6 (early) | `f926108`, `8d6c6e9`, `ffabd7a`, `e30d18d`, `e695c2f` | **Saves:** the tick settles in memory and writes once, in one `db.batch`: saves that are due, `last_seen` (from device requests, at most every 15 min) and the trips. Weighty changes (cash, a shipment taken or finished, news worth a notification, and every lot boarding, leaving, changing or left behind) go in at once, other progress (margin, trains in sight) at an 8-min checkpoint, the clock alone every 10 min; every change still moves the revision, so devices see progress as before. Revisions never stand below the clock in seconds (safe across restarts); D1 keeps the newer of two copies. Simulated day, three companies (`worker/test/measure.test.ts`): **206 → 18.5 rows written per hour of cargo moving** (production measured 57 saves, 114 rows, an hour in the audit). A deploy never loses a boarding or alighting, so trip stories stay true. **Memory:** no cargo and no device for 10 min leaves memory (dirty state written first), cap 1,000 with the least recently seen out first; cargo never leaves; reload is transparent. Change key is a 53-bit hash. **`/live`:** packed once per snapshot in the DO, strong ETag, 304; `?v=3` without the alerts plus `alertsTag` and `next`, `/alerts` apart; `?v=2` unchanged for old apps. The app asks just after the server's `next` with `If-None-Match` and fetches alerts only on a new tag. Staging daytime (300 vehicles, 75 alerts, brotli): **7.0 → 3.3 MB an hour** with the app open (by day the trains are 13.4 KB of the 19.5 KB; the alerts changed 4 times in 12 min); night estimated 3.6 → 0.15 MB. **Pull:** rides on the `/live` cycle; every cycle while cargo moves and the app is in view; otherwise 15 s for 2 min, then 60 s, then 120 s, back to 15 s on any action, touch or server change. **Push:** none while a device pulled in the last 30 s; one VAPID token per push service, reused for up to 12 h. Root tests 1,436 → 1,450, worker 45 → 77 |
| ✅ Headquarters step 1: the Office is the company's building | 2.6, `09` step 1 | `33eb8c9`, `d85e0dd`, `654cf25`, `7321f74` | Grey-box building from one room registry (`src/lib/game/hq/`), a plain list view, rooms as sheets with their own address (docked beside the building on a wide screen), Jobs (`#/jobs`) and On the way (`#/on-the-way`) screens, bottom bar Office · Network · Passport with the old `#/board`, `#/timetable`, `#/almanac` addresses kept. The 2,500-line Office page is split by screen and room. Checked at phone, tablet and desktop sizes (`scripts/audit/hq.mjs`) and with axe in both cities and themes. No save change and no engine change; the rules fingerprint still moves (the new files under `src/lib/game/hq/`, `Sheet.svelte`'s docked layout, `MessengerDesk.svelte`'s background for contrast) |
| ✅ Headquarters steps 2 and 3, Boston: the building drawn, and its three stages | 2.6, `09` steps 2–3 | `598ca73`, live 21 Dec | Boston's three buildings drawn in code in the house style (`src/lib/hq/art/`, frames in `src/lib/game/hq/frames.ts`): the rented room above a shop, the small building, the brownstone downtown, each room finished or unfinished and showing the company's live state, by day and at dusk by the city's clock, scaffolding over the roof as the next move nears, drawn neighbours on wide screens. Engine 16: `building: { stage, station? }` per city; the move into the company's own building is free with Perishables (the old room stays on as the first branch, free, at the busiest station); the move downtown is the `move` action with Mainline, $14,000 (about a week of the income at Mainline in the simulator), applied by the server, with worker tests. No feature is hidden by the stage (a test walks both ladders); the list names every room. Old saves take the stage their charters earned, with no branch added. New York keeps the grey boxes and stops at stage 2 until step 4. Checked with `scripts/audit/hq.mjs` and `a11y.mjs` at every stage, by day and at dusk; the balance pin is unchanged |
| ✅ Headquarters' branch kept, and where it is shown | `09` step 3 | this branch | The branch headquarters stands at can't be closed, by the player or for unpaid rent (the other branches go, newest first): `isHeadquarters` in `engine/building.ts`, tests in `src/lib/game/hq-branch.test.ts`. Its station is on the building's sign once downtown, and it is a brass square on the map room's map, with a key. Rules fingerprint moves (server redeploy, apps reload once) |
| ✅ The live site checked after every deploy | ops | this branch | `scripts/audit/live.mjs`, run by `.github/workflows/live.yml` when the site's or the Dispatcher's deploy succeeds: waits for the deployed commit to be served, reads the server's health, then in a browser the Board (lines live, trains, the Alerts count) and the Almanac in both cities, and the Office with a change of city, with a company kept on the device alone. Stops every request but a GET. Would have caught the weak-ETag "No live data" and the city-switch crash of 21 Dec. Failures email like any failed run, with screenshots attached |

### In progress
| Item | Plan ref | Owner |
|---|---|---|
| ⏳ Daytime check (Commuter Rail, ferries, buses, daytime data use) | — | Scheduled 12:30 pm Boston, 19 Dec, on a cheaper model → `audit/06-daytime.md` |

### Next, in order
1. ✅ Engine and UI workstreams merged; every suite passes; staging runs the build.
2. ✅ Build the estimates model, in `07`'s order (balance live 21 Dec):
   - (a) the fixes that need no balance decision: M1 economy wait order, M2 rush capacity (F3), M3 the gauge-only "left behind", double-counted pace, M6 one risk model for "Safest", M7 the board's pay figure, M9 the in-transit projection;
   - (b) the Dispatcher's gap-histogram coverage;
   - (c) `quote.ts`, swapping callers one at a time;
   - (d) value tariffs and service rules: done, live 21 Dec (second balance, `c98767d`);
   - (e) the window rule: done, live 21 Dec (deadlines posted from the timetable, `WINDOW_Q`);
   - (f) expected pay on the card: not built (no decision needed);
   - (g) nightly calibration: not built (no decision needed).

   Commuter Rail inside the city (07 question 5): simulated 21 Dec, audit 11. A fast lane does not make it the right way (0 of 47 in Boston, 1 of 47 even at subway-level pay), because city jobs are posted only at subway and streetcar stations and the hourly trains are slower than the subway. Not shipped. The lever, if the owner wants it, is posting some city jobs at railroad-only stations (Lansdowne, the Fairmount Line).
3. ✅ Phase 0 leftovers: push suppression while the app is open; the cheap scale fixes (batched saves, idle eviction, `/live` at 15 s with an ETag and alerts split out, pull back-off). Done 21 Dec, see Done.
4. ✅ Phase 3.1: the server fetches the MBTA's predictions (V3 `/predictions`, lighter than `TripUpdates.pb`; item 2b below).
5. ⬜ Phases 2, 4 and 5 as planned.

### Queued (owner-approved, 19 Dec), after the balance step
1. ✅ **Per-city improvements** (`0dcf7fd`, `33aa71a`; engine 14, `engine/levels.ts`, documented in `docs/GAME.md`).
   - Porters, depot, wagons, freight hoist, cold storage and line charters are held per city, and each city's charters unlock that city's levels.
   - The Telegraph office and Insurance stay company-wide.
   - Cash is shared, so the first city's profits pay for the next. A second city's levels cost more: `OFFICE_PRICE` in any city but the home one: 1.5× at first, **2.5× from 21 Dec** (about $167k for a second city's own levels). Sized with the second city's own income counted (owner's point): player simulation run as a second city, company-wide levels held, $25k in hand. Heavy player: shop done day 18 at 1×, day 24 at 2× (the ladder ends about day 24), still $35k short on day 30 at 3×. Casual+: day 36 at 1×, day 59 at 2×.
   - **Branch rent (open, owner 21 Dec: "may be too cheap").** The owner's three branches brought about $840 a day (18–20 Dec: $680 of branch jobs plus about $160 of branch pay) against $48 rent, about 6%. Rent is `branchUpkeep(i) = 12 + 4i` a day, flat however far along the company is. Done 21 Dec (owner chose +$15 a charter): `branchUpkeep(i, charters) = 12 + 4i + 15 × charters held in the branch's city` (`RENT_PER_CHARTER`, `branchRents`/`totalRent` in `engine/pay.ts`). The owner's three: $48 → $273 a day; mid-game four at three charters: $252; late, 14 at eight: $2,212 (about 28% of a $7.8k day).
   - **Words (owner, 21 Dec):** the Charters improvement is shown as **Leased line**, so "charter" on screen means only a ladder rung (the code keeps the key `charters`).
   - **Every track in Boston's map:** `scripts/cities/boston-network.ts` now adds each station's platforms, tracks and bus bays to `childToParent` (361 more, Alewife-02, NEC-2287-03, Forest Hills-01…). These are tracks of stations already on the map, so the map and passport are unchanged. The Dispatcher's `/stops` lookup stays as a fallback.
   - Symmetric: home city versus office city, never Boston versus New York, so a company founded in New York climbs again in Boston.
   - Existing offices keep the levels their charters there allow; the home city keeps all of its own, and a line chartered in an office's city moves to that office.
   - Each city's depot now holds its own work.
2. ✅ **The trip's story** (`b38eeeb`, `fa18c14`, `c31d1b4`, `3547a90`; engine 15, `engine/story.ts`, documented in `docs/GAME.md`). About 2 to 3 KB gzipped on a busy save (~13%).
   - Each shipment records what happened to it on the way, compactly and deterministically, from the engine (phone and server alike), each with its station and time:
     - loaded;
     - boarded (which train, how crowded);
     - changed;
     - left behind or split;
     - held by an alert;
     - rerouted;
     - turned back or put off short;
     - a missed connection;
     - delivered early, on time or late.
   - The route graphic shows these as marks at their stations while the cargo travels.
   - Afterwards, the ledger and log let the player expand a finished shipment and replay its story.
   - Kept for the finished shipments the save already keeps.
2b. ✅ **MBTA arrival predictions on the server** (done 21 Dec: `e30fcdc`…`a8c03d3`, see Done; connections and last trains don't use them yet) (owner, 21 Dec: start once the trip's story is merged; this is phase 3.1). The Dispatcher fetches predictions once a tick for everyone (TripUpdates, or v3 /predictions for the active routes; check what `gtfsrt.ts` already decodes for New York) and serves each train's next few stops compactly. Uses: train positions ("arriving at Back Bay in 20 s", replacing `trainplace.ts`'s estimate), the next real train for waiting cargo, connections and last trains, stops marked SKIPPED (would have caught the Mass Ave bypass before the first train passed), and no more per-phone /predictions calls for the Telegraph. Predictions feed estimates and words only: cargo still moves by where trains are, so the engine stays deterministic.
3. ⬜ **Ready for more metros** (London and beyond):
   - an inventory of city-specific assumptions: done, `audit/08-new-city.md`. The Worker is the only part that breaks: a third city silently falls back to Boston;
   - then `docs/NEW-CITY.md` as the checklist;
   - then refactors, so that a new metro is mostly a city pack, a live-feed adapter and a data build, with currency and time zone per pack.

4. ⬜ **The company's building** (`audit/09-headquarters.md`, draft):
   - a cross-section of a downtown building, drawn in code, at the player's chosen station;
   - floors show existing upgrades;
   - four working floors: cellar warehouse (store and forward), wagon yard (relief wagons), map room (jobs between cities), boardroom (house accounts);
   - roof and items are cosmetic.

   Art comes from public-domain references (HABS drawings, Sanborn maps, Boston Elevated material from before 1931) and the owner's AI-generated style rounds, recorded in `docs/ART-SOURCES.md`. Decided: the building **is** the Company tab, re-homing today's features into rooms; headquarters is a promoted branch; a humble start (a rented room) on day one. **First step: an information-architecture pass and wireframes**, then the drawing prototype, then mechanics.

   Progress (21 Dec): the wireframe is done (rooms are the menu, three stages, one building per city). The art kit is one shared frame with a theme per city (Boston brownstone, New York cast iron). The home screen is a cutaway, and the front is shown only on moving day and at the city switch. The game must work on phone, tablet and desktop: on wide screens the building sits on the left with rooms docked on the right. The art is drawn in code, not by an image model: style round 1 (the Boston cutaway in four styles: A engraved, B clear line, C flat poster, P pixel) is on the canvas, generated by `design/headquarters/style-round-1/`. `audit/10-art-prompts.md` is a fallback. Next: the owner picks a style, then New York in it, then step 1 (restructure with grey boxes) after the speed work.

### Needs the owner
- Confirm the repository variable `SERVER_URL` is set (the production site build relies on it; `.env.production` is only the fallback).
- Open questions in section 3, plus `07`'s:
  - whether to post some city jobs at railroad-only stations (Lansdowne, the Fairmount Line), the one lever audit 11 found for Commuter Rail in town.
  - the player simulation's ladder now ends on day 70 (casual+) and 64 (commuter+), not 51 and 52: branch rent rising with each charter. Intended pace?

### Known limits to remember
- **Train position lag (owner, 19 Dec): measured and eased 21 Dec.** Moving subway trains' MBTA reports are 13-18 s old when fetched; the Dispatcher's 15 s poll, the 5 s edge cache and the app's 10 s refresh make about 30 s on average, up to a minute: an Orange Line hop. The card also said "at" the station a train had left until its (often stale, underground) position was 300 m away. Now `trainplace.ts` places a moving train by when it left its last station and the hop's length ("leaving", "between", "arriving at"), on the shipment card and the train page. Since 21 Dec (2b) the served predictions decide where they exist: within 30 s of the predicted arrival, or past it, a train is arriving.
- Estimate follow-ups:
  - on lines with no timetable, a load needing extra trains is timed differently on the card (`withLoads`: 2× the mode's wait per extra load) and the gauge (`h ?? 10`);
  - a load split at boarding keeps its `readyAt`, so the projection treats the part left behind as overdue (needs a save field);
  - board pay isn't refreshed straight after a new stamp;
  - catch-up still charges a full fresh wait to lots waiting when the player left;
  - the sim's "safest" bot still ranks by `risk`.
- UI leftovers:
  - the Board map still draws trains at their last positions when data is stale;
  - the last-known alerts aren't kept across a reload;
  - chart axis labels overlap at 200% zoom;
  - the Office at 200% zoom isn't checked yet (it needs a company);
  - pinch zoom couldn't be tested with a gesture in headless Chromium, so check it on a phone;
  - `static/welcome/index.html` always reads production `/live`; it's read-only, so harmless.
- Still assume Eastern time (harmless while both cities are Eastern; fix before a city in another zone): the worker's `trips.ts` service day, `src/lib/feed.ts` (`scheduleClock`, `clockWords`), and the Almanac.
- F7: when cargo is put off short, `offShort` replans without avoiding lines under an alert.
- A company with offices in two cities shares one `lastTick`. If one city's feed is stale while the other settles, the stale city's gap isn't replayed.
- The staging Dispatcher shares the production MBTA key (light use: one tick a minute).
- Token budget: use cheaper models for test runs, measurements and mechanical edits. Keep the strongest model for engine logic, design and code review.

## 1. The big picture

The foundations are good. The audits agree on these strengths:
- One pure engine is shared by the phone, the server and the simulator.
- Resent player actions are never applied twice.
- There is an offline outbox.
- One server poll serves every player.
- Saves are tiny: 713 B on average.
- The wording is honest and the visual pieces (the route ladder and the line strips) are strong.
- Raw GPS never leaves the phone.

The problems cluster into five themes, and most cut across several audits.

| # | Theme | What the audits found | Reports |
|---|---|---|---|
| A | **The game sometimes tells a false story** | A train that vanishes from the feed still delivers on time (F1, confirmed at `movement.ts:618`). Catch-up rides cargo through suspended lines on the midday timetable (F2). Rush-hour estimates ignore crowding: a card shows "7 to spare" for a trip with a 97% chance to miss full pay (F3). The "Fastest" tag goes on the wrong option (`routing.ts:865` tags before `planning.ts:59` adds load time). The Board shows "Running normally" when it has no data. | 02, 01 |
| B | **Decisions aren't legible** | No option shows what you'd clear (pay minus tariff). There's no warning before a losing choice. The default sort hides the best-paying job per minute. The Office redoes engine maths itself (`payOf` with a bare `* 1.2`, `chanceOf`), so the screen and the engine drift apart. | 01, 02 |
| C | **Live data moves cargo but doesn't shape choices** | Options are the same whether the next train is 1 or 17 minutes away. MBTA predictions are used only for the shipment card's arrival range, on the phone. The server has no predictions for Boston. The free `TripUpdates.pb` feed (no key, no rate limit) would serve the game, the station pages and trip planning from one fetch. | 02, 03, 05 |
| D | **Service levels and pacing don't create lasting tension** | Priority's surcharge is refunded when it misses, which makes it near-free insurance. With porters maxed, economy fits 91 to 100% of jobs, so the late game becomes "always economy". Over 21 days the fixed strategies score: always priority $39.2k, standard $38.4k, economy $36.6k, and the careful bot $37.1k, so thinking loses. Heavy players reach the top charter on day 15. Money stops mattering by weeks 3 to 6. New York is a re-climb, not a second act. | 04, 02 |
| E | **The transit side doesn't use what the game already has** | The game's planner (all modes, alerts, replacement buses, last trains) isn't offered to riders. Riders get the subway-only Almanac planner, which routed Harvard → Logan through a suspended Blue Line. Station pages miss line-wide delays, and a status replaces the time. There's no Commuter Rail track number. A new visitor's station link opens the city picker. | 05, 01 |

Plus robustness and scale (backend):
- One failing stage stops the whole 15-second tick.
- The `/mbta/*` pass-through shares the live feed's key and has no rate limit.
- Saves are written serially, about 60 times an hour per active company.
- The in-memory player cache is never cleared.
- CI writes to production: about 103 of 106 players are test companies.
- There is no privacy policy or account deletion.

## 1a. What the owner's own ledger shows

| Measure | Value | What it means |
|---|---|---|
| On time | 87 of 94 jobs (93%) | Above GAME.md's 88% target for an upgraded company. Most late jobs were small or automatic (a branch canvass run, a booked load, a two-day-old start-up job). |
| Actual trip minus shown estimate | median −3.7 min (32 quicker, 13 slower) | Estimates are pessimistic in real play, the opposite of the simulator's +3 min. |
| Spare at take → at delivery | 7 min → 10.5 min | Trips finish with more slack than shown. |
| Tariff as a share of pay | 9–10% | Route cost and service level barely matter, so time is the only axis. Economy saves about 4% of pay. |
| Service levels used | 30 standard, 15 economy, 0 priority | Priority adds no time at Porters 4 and costs as much as the whole tariff. |
| Spare dipped below zero mid-trip | 11 of 45 | The drama exists mid-trip but resolves itself. Nothing the player decides affects it. |

Conclusion: the underlying problem sits in how estimates, tariffs and windows are calculated, not only in the service-level rules. A dedicated analysis (`07-estimates-tariffs.md`, in progress) covers every mode and proposes one model.

## 2. Draft plan, in phases

Effort: S = hours, M = a day or two, L = a week or more. The order puts trust and correctness before new features.

### Phase 0: hygiene (all S, low risk)
1. Point the CI audit and local builds at a non-production server. Remove `localhost` from production CORS. Clean out the test companies (this needs your go-ahead, because it deletes data).
2. Isolate each tick stage in its own try/catch, and add timeouts to push and pass-through fetches.
3. Give the pass-through a rate limit and a query-parameter allowlist, and ideally its own MBTA key.
4. Validate and cap the ticket book and stamps the phone uploads, because they're worth +10% pay.
5. Re-enable pinch zoom. Make music opt-in: it is 1.7 MB of a 2.6 MB first visit.
6. Fix the doc drift: 13 places, including the missing MBTA fallback, Priority pricing and the pull interval.

### Phase 1: make the game tell the truth (S to M)
1. **F1:** a vanished train strands the cargo at its last known stop instead of delivering it.
2. **F3:** add the rush-hour crowding time to the planner's minutes, so the card and the miss gauge agree.
3. **F2:** catch-up follows recorded vehicle positions and alerts where the server has them, and marks the rest as estimated.
4. Assign the "Fastest" and "Safest" tags after load time is added, from the measured miss gauge.
5. The Board says "No live data" rather than "Running normally" when the feed is missing or stale.
6. City-scoping bugs: the station milestone counts medals from every city (`progress.ts:201`), and `repTotal` isn't limited to one city (`progress.ts:81`).
7. Station pages: show alerts for the whole line, show the time plus status, fix "Service by hour" (both directions, ferry piers), and make Long Wharf findable by search.

### Phase 2: make decisions legible (M)
1. Add one engine function, `quote()`, that returns expected pay, tariff, clear, miss chance and arrival range for each option. The Office uses only this function, and its duplicated maths is deleted.
2. Each option shows **"clears about $X"** first. Warn before a choice that's expected to lose money.
3. Add one chart of pay against arrival time, with a dot per option, to replace several written explainers.
4. Sort the board by pay per minute, or by clear. Put the first takeable job at the top for a new player.
5. ✅ Move route planning off the main thread: lazily per job, or in a Web Worker. This fixes the 1.8 s job open and the 6.4 s Office load on mid-range phones. (Done 21 Dec by making planning and the gauge fast on the main thread, same answers; see Done. At 4×: Office rows about 1.2 s for a late company, job open 0.2–0.5 s.)
6. ✅ Over time, split the 2,320-line Office into one component per tab. (Done 21 Dec with headquarters step 1: one component per screen and per room.)

### Phase 3: live data drives choices (M to L) — the heart of what you asked for
1. **Server fetches `TripUpdates.pb`** every 30 s, with an ETag, keeping only the tracked routes. This one feed powers:
   - departure lists for every station (for the transit app and the station pages);
   - live ETAs and cancellations for the engine and for the server's "running late" pushes;
   - the gaps between trains for the next item.
2. **Show the live first train on each option**: "Red in 1 min, then a 14-min gap". The same job now plays differently minute to minute.
3. **Reroute on an alert:** when an alert drops mid-ride, offer to pull the cargo off at the next stop and reroute, at a cost.
4. **Rework estimates, tariffs, windows and service levels as one model** (from `07-estimates-tariffs.md`, then checked in the simulator against the owner's real ledger, with a simulation test in CI so pacing can't drift unnoticed). It will cover:
   - one estimate used everywhere (`quote()`): timetable, measured pace, live predictions and crowding;
   - tariffs per mode that are a real share of pay, so cost against time against risk bites;
   - windows set from the realistic spread of arrival times, not the fastest route;
   - Priority as delay cover priced from the live miss chance (as an interim step, half refund);
   - Economy waiting 5 minutes and for less crowded trains;
   - small-load tariff scaling, which fixes the VIP and street-job traps.
5. Later ideas from the engine report's ranked list:
   - splitting a load across two trains as a hedge;
   - connection gambles on Commuter Rail and ferry jobs;
   - a delay replay on delivery ("held 9 min at JFK, for real").

### Phase 4: pacing and retention (M to L)
1. **Gates that take real time without feeling like timers (agreed).**
   - **Upper charters: the Commission's logbook.** Proof of experiences only the real network supplies over time: a weekday morning rush, a weekend, a late evening, on time through a live disruption, each Commuter Rail line on different days.
   - **Counted in distinct good days:** for example "5 on time on each of 6 different days", rather than raw totals.
   - **Probation on each new kind of cargo or service:** it opens at once at limited capacity and becomes a full licence after a few good days.
   - **Minimums:** the balance audit's days-played figures (2 days for Street up to 24 for Rescue) serve as floors.
   - **Avoid:** countdown timers, energy, pay-to-skip and missed-day penalties.
   - **Field and desk, never field only (agreed).** Physical play is a parallel path, never a requirement, so players outside Boston, commuters on a few lines, New York (which almost no one can visit in person), disabled riders and anyone with poor GPS underground can all progress.
     - **Every logbook entry has two ways to meet it.** For example, "Know the Red Line: carry a hand delivery on it yourself, *or* run deliveries on it on 3 different days." The field way is quicker and more vivid; the desk way takes a little longer.
     - **Hand deliveries stay as they are:** the player says where they're going, takes a job offered for that trip, and checks in at the start and end stations. They count towards the field way. Nothing is timed that needs attention while walking or changing trains.
     - **The Passport stays in person only (agreed).** Stamps are collected by checking in at the station and nowhere else. The Passport is a side collectible, not a path through the game, so no charter or logbook entry requires a stamp.
     - **A Field record** (stations visited, lines ridden, crates carried by hand) with its own titles. It brings prestige, not power: keep the in-person money bonus at today's +10% and stack nothing more on it, so remote players stay competitive on leaderboards.
     - **Prerequisite:** validate check-ins and stamps on the server (Phase 0.4), because they'd count towards progress.
2. **Retune upgrade prices (agreed).** Today all 38 levels cost $23k, and a heavy player buys them all in week 1 (`tuning.ts:97`). The target is each level costing about 1–2 days of the income at the stage it unlocks, so the shop runs out around when the charter ladder does (6–8 weeks). Tune it together with the model in Phase 3.4, because maxed Porters is what makes Priority pointless.
3. Scale objective rewards with recent income (about 6% of a day's profit). Add late-tier objectives and one swap a day. Add a weekly "5 of 7 days" breakthrough with no penalty for a missed day.
4. Make client trust a long track that's never lost, with contracts and story jobs for each client. Don't take trust away for disruptions that begin after a job is accepted.
5. Give late-game money purpose: branch specialisations and career ranks beyond Chairman. Fill the seasonal gaps (April to July, July to October). Add a welcome-back moment for returning players.
6. **New York.** Every Phase 0–1 fix applies to New York as well: vanished trains, catch-up, city scoping, the clock's time zone, and classifying MTA alerts properly (today every one is a generic "service change").
   - **Now:** raise the office price from $2,500 to about $50k, to be tuned in the simulator (roughly 2 weeks of a casual player's income), and price branches per city.
   - **Later, the second act:**
   - depot slots per city;
   - jobs between the two cities;
   - at least one mechanic only New York has.
7. Make medals reachable, by extending canvassing or job reach to the outer Commuter Rail stations.

### Phase 5: transit pages (S to M; the game comes first)
The game is the product, and the transit pages sit beside it. Nothing that exists is removed: the Board, Timetable, station, line and train pages, the Almanac and the Passport all stay. Features that reuse data the app already has are kept, in order of cost.
1. Transit pages work without starting a company, and deep links open directly.
2. Station and train pages:
   - Commuter Rail track, train number and minutes late;
   - the stops still to come on a train;
   - bus crowding;
   - the next morning's first trains;
   - honest offline messages ("timetable only", not "no departures").
3. **The Almanac planner uses the game's planner.** It then covers every mode and respects alerts, replacement buses and last trains, which fixes Harvard → Logan routing through a suspended Blue Line. Add **"Will I make it?" odds** on each connection. It's the same number as the shipment estimate.
4. **"My stops"**, seeded from passport stamps, and nearby stations. Both are cheap: the stamps and station locations are already on the phone.
5. **Saved-trip alerts** over the existing push setup, after the server fetches predictions (Phase 3.1).
6. A separate Trip screen only if the Almanac planner proves too buried.
7. Don't build:
   - address-to-address routing (hand off to Google or Apple Maps);
   - fares or ticketing;
   - a home-made predictions engine;
   - the full bus network;
   - native widgets.

### Phase 6: scale (do the cheap parts early)
- **Early, S** (✅ done 21 Dec, see Done; by day the trains, not the alerts, are most of `/live`, so a phone's `/live` use halves rather than falling to a third):
  - batch save writes to about 10 an hour per active company, and stop rewriting `last_seen` on every save;
  - clear idle players from memory;
  - poll `/live` every 15 s instead of 10, with an ETag and the alerts split out;
  - back off the save pull when nothing is moving.

  The audit estimates these cut a phone's data use from about 10 to 15 MB an hour to 2 to 5 MB, and the cost at 10k players from about $100 to $15 to 25 a month.
- **Only when player numbers call for it:** split settlement across several Durable Objects grouped by player, with one small feed object per city.
- **Privacy:** a privacy policy, account deletion, session expiry and revocation, and a decision on keeping passkey companies.

## 3. Decisions

**Standing UI rule (owner, 21 Dec):** no explanatory paragraphs. Screens should explain themselves through layout, clear labels and visuals; drop notes that restate what tags, prices or buttons already show. Every brief for UI work carries this.

**Made (19 Dec):**
- Transit pages open without a company, but the app stays primarily a game. Phase 5 is trimmed.
- On time: real play shows the game errs easy. Not retuning the windows on their own; fixing them as part of the estimates and tariffs model (Phase 3.4).
- Gating: days played is acceptable, done as the logbook, distinct good days and probation (Phase 4.1).
- New York gets every fix now, plus a much higher office price as a stopgap.
- Upgrade prices get retuned, together with the estimates and tariffs model.
- **Tariffs are priced from the job alone**: route, load, service level and time of day. Company bonuses (reputation, trust, stamps) raise pay but never the tariff, so doing well never costs more to ship.
- **Deadlines come from the timetable when the job is posted.** They work like a client's contract term: every company sees the same window on the same day's board. The card shows the live estimate beside it, for example "Live: arrives 3:28–3:36 · Deadline 3:40", so the deadline never looks like a false promise, and live delays bring the tension. One exception: a disruption already announced when a job is accepted widens that job's window by a small allowance, since the client knew about it too.

- **Tariff share: start at 25% of the job's base on-time pay, behind a switch.** A CI balance check requires careful play to beat the best fixed strategy by at least 6% in the mid and late game; if 25% fails it, move to 30%.
- **Gates before balance.** Players are arriving, so the ladder gates (Phase 4.1) are built now, alongside the estimate fixes. Good-day minimums: Street 2, Perishables 4, Mainline 7, Harbor 10, Mail 14, Rules 18, Rescue 24. The logbook's desk ways were made harder than first drafted, so the field way is clearly quicker:
  - morning rush: 3 on-time rush deliveries on each of 3 weekdays;
  - weekend: 3 on-time deliveries on each of 2 weekend days, in 2 different weekends;
  - late shift: deliveries loaded after 9 pm on 4 days;
  - through trouble: 5 on-time deliveries through live alerts, across 3 days;
  - know three lines: each line on 5 different days;
  - railroads: Commuter Rail on 4 lines, on 4 days;
  - through trouble again: 5 days.

  Probation on new cargo is one job at a time until on-time deliveries on 3 days. Current holdings are kept, and good days are filled in from each save's history.
- **Priority and insurance:**
  - Priority buys certainty through how the cargo moves: half the change time, Commuter Rail and ferry connections held 3 minutes, boarding even packed trains, double space. Its price is 1.2× the tariff.
  - The card shows on-time chance by service side by side.
  - The surcharge comes back only if the shipment is late because of a disruption that began after the job was accepted.
  - There is no per-job delay cover (this drops `07`'s priced cover). The Insurance upgrade stays the safety net for every service, repriced in the upgrade retune.
  - The simulator must show always choosing Priority about 5% below careful play.
- **Order of the balance work:** estimate fixes, then gates, then tariffs and service rules behind a switch, then simulator runs, then the upgrade retune. The last two ship together.
- **Timed logbook entries stay** ("The morning rush", "The late shift"), as the owner chose, since each takes only a couple of visits at that hour. In the simulator, casual players and commuters who never play at those hours stall until they do; one look a week at the right hour fixes it. Hand deliveries count as good days and towards ending probation. They're checked by the game, not by the server; accepted for now.
- **Music:** a note button in the top bar. Turned on with a tap, it plays with the iPhone's ringer off; music left on from an earlier visit starts in ambient mode.

**Still open:**
1. ✅ Priority: decided (see above).
2. Scale: how many players do you expect, and what is your MBTA key's rate limit?
3. Privacy and retention: account deletion, and how long to keep passkey companies.
4. ✅ Test companies: left to the daily sweep (companies tried for under a day and idle for two weeks are deleted), as the owner chose.

## 4. Suggested first sprint

Phase 0 plus Phase 1, plus items 1–2 of Phase 2 (`quote()` and "clears about $X"). That is roughly a week of focused work. It fixes every finding that makes the game wrong or confusing. It also builds the single quote function that Phase 3's live-data features and "Will I make it?" both need. Then Phase 3.4 (the estimates and tariffs model, once `07` is reviewed) and Phase 3.1 (server-side TripUpdates), which together give the choices real stakes.
