# Audit 05: Stand Clear as a transit app

Scope: whether a Boston rider can use Stand Clear on its own to track and plan trips on the subway, Commuter Rail, ferries and the key buses. I read the code at `1e880bd` and used the live site (https://standclear.org) in Playwright as an iPhone 13. I also made a handful of MBTA V3 API calls and compared Stand Clear with the main transit apps.

**When I tested.** Saturday 19 December 2026, about 1:30 to 1:50 am Boston time. The subway's last trains, some buses and the Silver Line were still running. The Commuter Rail and the ferries had stopped for the night. So the Commuter Rail and ferry checks below come from the code and the API, not from live departures. Screenshots are in `/tmp/claude-0/s/616277899820/scratchpad/transit/`, and the file names are given as (shot: `11-parkst.png`).

---

## 1. Executive summary

Stand Clear already has most of what a good transit app is built from, often in better shape than its competitors:
- one shared live snapshot, refreshed every 10 seconds;
- live positions for every mode, with ferries placed from the timetable when they don't report;
- crowding for each subway car;
- a compact timetable kept on the phone (`schedule.json`);
- a planner that handles every mode and knows about alerts, replacement buses and last trains (`src/lib/game/routing.ts`);
- **its own record of how trains, buses and boats really ran, on every mode** (the Dispatcher's `trips` table and the `/stats` run-time and gap histograms in `src/lib/game/delays.ts`), on top of the LAMP subway archive;
- a push pipeline (VAPID).

The problem is that the rider-facing screens use only a little of this:

1. **The planner riders can see is the weakest one.** The Almanac's "Plan a trip" covers the subway only, uses history only, and ignores alerts. Asked for Harvard to Airport on a night when the Blue Line was suspended between Bowdoin and Orient Heights, it sent me through Government Center onto the Blue Line, and said nothing about the replacement bus or the SL1 (shot: `22-plan-harvard-airport.png`). The game's planner, which does know about the suspension, is only reachable inside the Office, as a hidden messenger job.
2. **The station page doesn't answer "is it delayed?".** It shows only alerts that name the station itself (`src/routes/station/[id]/+page.svelte:218`). Neither Park Street nor Harvard showed the line-wide alert "Red Line: Delays of about 30 minutes due to a medical emergency at Harvard", even though the Board and the Red Line page did. Departures also have no "late by N min" and no Commuter Rail track. When the MBTA sends a status, it replaces the time: a raw string such as "Stopped 6 stops away" appears in place of a time (`:228`), and a Commuter Rail departure would read "On time" with no time at all.
3. **The game gate blocks transit use.** A new visitor who opens a station link gets "Where does your company start?". After choosing Boston they land in the Office, not on the station they asked for.
4. **The buses are thin.** There are 24 routes, but each has only its timepoints. Route 1 has 6 "stations", and its Harvard end is "Massachusetts Ave opp Holyoke St", so the 1 doesn't appear on the Harvard station page at all. "Bunched" means "within a station of the one ahead", which on a bus line means a gap of a mile or more. Buses report how full they are (`occupancy_status`, confirmed in the API), but the vehicle page shows crowding only when there are per-car figures.
5. **Ferries are hard to find.** Long Wharf is folded into "Aquarium", and searching "Long Wharf" finds nothing. "Service by hour" is empty at Hingham and at Aquarium because of two bugs, described in §5.

**Recommendation.** Don't try to be Google or Transit. Use the game's engine and history to give riders what nobody else has: *"how likely is this connection, at this hour, to work?"* That is the same number the game uses for "chance of missing full pay". Build the following rider screens, and make each one also a game screen:
- a **Trip** screen, the game's planner and route ladder shown without cargo;
- a **Follow this train** page;
- **My stops** (favourites, seeded from passport stamps);
- **saved-trip alerts** over the existing push.

Addresses, walking directions, fares and the wider multimodal problem should go to Google Maps or Apple Maps through a deep link.

---

## 2. Rider-task scorecard

Taps are counted from the Office home screen, for a returning player who has already founded a company. Typing a search counts as no tap. For a first-time visitor add 2 or 3 taps (the welcome page, then the city gate), and the station they asked for is lost.

| # | Task | Mode | Result | Taps | Notes |
|---|---|---|---|---|---|
| 1 | Next Red Line at Park Street; is it delayed? | Subway | **Partial** | 2 for the times (Timetable, then Park Street), +1 for the line filter. "Delayed?" needs Board, then Red Line: 2 more taps on another page | Times work and mix live and timetabled times (shot: `11-parkst.png`). The 30-minute Red Line delay was missing from the Park Street and Harvard pages. Raw "Stopped 6 stops away" wraps into the time column. No minutes late compared with the timetable. Departures are grouped by headsign, not by platform. |
| 2 | Plan Harvard → Logan Airport | Subway + SL1/Blue | **Wrong / missing** | 6 (Almanac, Plan, From, pick, To, pick) | Subway only, from history. It routes Red → Green → Blue at Government Center through a suspended stretch. No SL1 from South Station (the usual free airport link). No replacement-bus leg. No terminals. "Around 1 am, a typical trip takes 30 min" after the last trains have gone. It doesn't count the first wait, and it uses the phone's own weekday (`BostonAlmanac.svelte:352`). The game's messenger planner knows about the suspension but only says "Nothing to carry on that trip today" (shot: `23-messenger.png`). |
| 3 | Next ferry Long Wharf → Hingham | Ferry | **Partial** | 2 (Timetable, then Aquarium), once you know Long Wharf is "Aquarium" | Searching "Long Wharf" returns nothing. Departures list every boat route with no destination filter. F1 goes from Rowes Wharf, which is a separate page. "Service by hour" says "No scheduled departures found for today" at both Aquarium and Hingham, even on a sailing day (bug, §5). The Board does show "First boat / Last boat / Done for the day", which is good. |
| 4 | Is the 1 bus bunched right now? | Bus | **Partial** | 3 (Board, Boats and buses, Route 1), then scroll | The strip shows 3 buses against 6 timepoints. "Bunched" is measured in timepoints, so it is very coarse. There is no gap in minutes, and nothing compares the gap with the usual one. The page says "3 trains reporting" and has a "Trains" heading for buses (`line/[id]/+page.svelte:28,37`). |
| 5 | My Commuter Rail train South Station → Worcester: which track, is it late? | Commuter Rail | **Missing (track) / partial (late)** | 2 (Timetable, then South Station), +1 for the line filter | No track: the API has track platforms (`NEC-2287-01` to `-13`, with `platform_code`), but predictions are asked for without the stop. No train number (trip `name`). No minutes late: when a status is present it replaces the time, so "On time" or "Delayed" would show with no clock time (`station/[id]/+page.svelte:228`). The line page lists trains by vehicle label only. |
| 6 | Is the elevator at X working? | All | **Works (basic)** | 2 (Timetable, then the station), or 2 (Board, then Alerts) | Outage text is shown per station and network-wide. There is no list of the station's elevators (the `/facilities` path is allowlisted in `worker/src/index.ts:52`, but the app never calls it), no accessible alternative, and no time back in service. Offline the page still says "No elevator outages reported here" (shot: `30-offline-station.png`), which is misleading. |
| 7 | Back Bay → an address (not a station) | All | **Missing** | – | There is no address or place search, no walking legs, and no map hand-off. |
| 8 | (extra) When's the next 1 bus at Harvard? | Bus | **Missing** | – | The 1 isn't one of Harvard's routes (its end is "Massachusetts Ave opp Holyoke St"), so the Harvard page doesn't list it. |
| 9 | (extra) Shared link to a station, first visit | All | **Broken flow** | 3+ | Welcome page, then the city gate, then the Office. The station the link pointed to is lost. |
| 10 | (extra) Station departures with no signal | All | **Missing** | – | "Departures are unavailable right now (Failed to fetch)", even though the whole timetable is in IndexedDB. |

---

## 3. Coverage matrix: data and features by mode

Key: ✅ done well, 🟡 partial, ❌ missing.

| Capability | Subway / light rail | Commuter Rail | Ferry | Bus (SL + 18 key routes) |
|---|---|---|---|---|
| **Live positions** | ✅ map and strip | ✅ | ✅ live, or 🟡 placed from the timetable when not reporting (`feed.ts` `timetableVehicles`) | 🟡 positions ✅, but snapped to a few timepoints for the strip |
| **Predictions at a station** | 🟡 live + timetable, but no delay figure; raw status strings | 🟡 shows status in place of the time; no train number | 🟡 only if a prediction exists, otherwise timetable; Long Wharf is hidden under Aquarium | 🟡 only at the 17 bus-only "stations" plus kerb stops folded into rail stations |
| **Prediction for one vehicle's trip (stop by stop)** | ❌ the vehicle page shows its current stop only | ❌ | ❌ | ❌ |
| **Alerts** | 🟡 line level on the Board and line page; the station page shows only alerts naming that station; no active period or description; planned work hidden (`UPCOMING` filtered in `live.svelte.ts:31`) | 🟡 the same | 🟡 the same; the Board's first/last boat is ✅ | 🟡 the same; detours show as text only |
| **Track numbers** | n/a | ❌ (the API has `platform_code` on `NEC-2287-NN`, `BNT-0000-NN`) | n/a | n/a |
| **Accessibility** | 🟡 elevator outages from alerts only; escalators listed as station "Alerts" | 🟡 | 🟡 | ❌ (no stop-level accessibility) |
| **Crowding** | ✅ per car where reported (Red, Orange); "about N%" | ❌ (not in the feed) | ❌ | ❌ the feed has `occupancy_status` (all 12 buses I checked said `MANY_SEATS_AVAILABLE`), but `train/[id]/+page.svelte:64-92` shows only per-car data |
| **Schedules** | 🟡 a 3-hour window; the hour chart counts direction 0 only | 🟡 the same; at night the window doesn't reach the first morning trains (wrong service day) | 🟡 the hour chart is empty at terminals and Long Wharf | 🟡 the hour chart counts routes Stand Clear doesn't follow (e.g. 226, 230 at Braintree) |
| **Offline timetable** | 🟡 on the device (`schedule.json`, about 400 KB) but not used by the station page | 🟡 | 🟡 | 🟡 |
| **Planning** | 🟡 Almanac: history only, alerts ignored; game: full | ❌ for riders (✅ in the game) | ❌ for riders (✅ in the game) | ❌ for riders (✅ in the game) |
| **Reliability from history** | ✅ Almanac (LAMP): segments, waits, on-schedule share, live spacing | 🟡 Dispatcher `/stats` only, not shown to riders | 🟡 the same | 🟡 the same; the Almanac "Buses" tab has counts |
| **Notifications** | ❌ for riders (push exists for cargo) | ❌ | ❌ | ❌ |
| **Favourites / nearby** | ❌ (geolocation is used only for passport check-in) | ❌ | ❌ | ❌ |

---

## 4. Competitor feature comparison

Sources: MBTA Go's App Store listing and its "What's New" history to December 2026; Transit's App Store listing and help pages; my own knowledge of Citymapper, Google Maps, Moovit and ProximiT. ✅ yes, 🟡 partial, ❌ no.

| Feature | MBTA Go (official) | Transit | Citymapper | Google Maps | Moovit | ProximiT (Boston) | **Stand Clear today** |
|---|---|---|---|---|---|---|---|
| Live map of vehicles | ✅ all modes | ✅ | 🟡 | 🟡 | 🟡 | ✅ | ✅ distinctive survey map, all modes |
| Nearby departures on open | ✅ | ✅ (its core) | ✅ | ✅ | ✅ | ✅ | ❌ |
| Favourite stops / routes | ✅ (2.0, grouped in 2.1.3) | ✅ | ✅ | 🟡 | ✅ | ✅ | ❌ |
| Personalised disruption push | ✅ (2.2, late 2025 to 2026) | ✅ | 🟡 | 🟡 | ✅ | 🟡 | ❌ (push exists for the game only) |
| Follow my trip after boarding | ✅ (2.0.3) | ✅ GO | ✅ | ✅ | ✅ | 🟡 | 🟡 for cargo only ("Follow your crates") |
| Trip planner, door to door | ❌ per listing and reviews (mbta.com has one, built on OTP) | ✅ | ✅ | ✅ | ✅ | ❌ | 🟡 subway only, from history |
| Commuter Rail track | 🟡 (shown in the MBTA's own feeds) | ✅ | 🟡 | ❌ | 🟡 | ✅ | ❌ |
| Crowding | ❌ not on the listing | ✅ agency data + Rate-My-Ride | 🟡 | ✅ predicted | ✅ | 🟡 | 🟡 subway cars only |
| Accessibility (elevators, step-free routes) | ✅ VoiceOver etc.; closure maps | 🟡 | 🟡 step-free | 🟡 wheelchair routes | 🟡 | 🟡 | 🟡 outages only; **zoom disabled** (`src/app.html:5`) |
| Offline timetable | 🟡 | 🟡 | 🟡 | ❌ | ✅ | 🟡 | 🟡 cached but unused |
| Home-screen widget / Live Activity | 🟡 | ✅ | ✅ | ✅ | ✅ | 🟡 | ❌ (a PWA can't on iOS; manifest shortcuts are possible) |
| Historical reliability ("how often is this late") | ❌ | 🟡 its own prediction engine | ❌ | ❌ | ❌ | ❌ | ✅ **unique**: LAMP plus its own all-mode records |
| Bunching / headway quality now | ❌ | 🟡 | ❌ | ❌ | ❌ | 🟡 | 🟡 strip and "spacing right now" (subway) |
| Gamification | ❌ | 🟡 GO leaderboards for crowdsourcing (Royale avatars) | ❌ | 🟡 Local Guides | 🟡 | ❌ | ✅ deep (freight, passport, medals) |
| Planned-work calendar | ✅ closure maps | 🟡 | 🟡 | 🟡 | 🟡 | ❌ | ❌ (upcoming alerts filtered out for riders) |

Context: the MBTA is ending service-alert posts on X from 1 January 2027 and is pointing riders to MBTA Go. That raises the bar on alerts, and it also makes alerts that work on every platform (the web) useful to riders who won't install an app.

---

## 5. Findings with evidence

### A. Correctness bugs a rider would hit

1. **Route-wide alerts never reach the station page.** `station/[id]/+page.svelte:218` filters `a.stops.includes(id)`. The Red Line 30-minute delay alert was missing from both the Park Street and Harvard pages (shot: `11-parkst-full.png`, `12-place-harsq.png`). It was on the Board and the line page (shot: `14-line-Red.png`). **Fix:** also show `serviceAlerts(live.alerts, r)` for each route at the station, with stop-specific alerts first. Size S.
2. **A status replaces the predicted time.** `:228` `when = d.status ? d.status : …`. This produces "3 min, Stopped 6 stops away" wrapping across lines on Park Street (shot: `11-parkst.png`). A Commuter Rail departure with status "On time" or "Delayed" would show no time. **Fix:** always show the time, and put the status underneath as a short tag. Size S.
3. **"Service by hour" counts direction 0 only and only the parent stop.** `:162-167` asks for `filter[stop]: stop, filter[direction_id]: 0` with no route filter. Checked against the API for the 18 December service day:
   - Hingham: 32 scheduled calls, 0 with a departure time (direction 0 ends there), so the page said "No scheduled departures".
   - Aquarium: 0 rows, because the boats call at `Boat-Long*` child stops, which this query leaves out.
   - Braintree: the 90 departures counted were mostly buses Stand Clear doesn't follow (226, 230, 236); Red Line departures at its own terminus are 0.
   **Fix:** reuse the same stop list and route filter as `loadDeps` (`:85-90`), count both directions or the busier one, or build the chart from `schedule.json` with no network request. Size S.
4. **The departures window misses the first trains of the morning at night.** At 1:32 am the schedule query was `filter[date]=2026-12-18&max_time=04:33`, so Saturday's first Commuter Rail and ferry departures belong to the next service day and never show. The Ashmont page showed only buses. **Fix:** when the window passes about 3 am, also query the next service day, or fall back to `schedule.json` for "first train at 5:16 am". Size S.
5. **Wrong-mode wording.** The bus and ferry line pages say "3 trains reporting" and use a "Trains" heading (`line/[id]/+page.svelte:28,37,39`). Size S.
6. **"Bunched" means within a station, whatever the mode.** `Strip.svelte:70`. On Route 1 a "station" is a timepoint a mile or more away. At terminals, trains laying over are counted as bunched: Red Line, 1964 at Ashmont with 1856 at Fields Corner (shot: `14-line-Red.png`). **Fix:** use the time gap between vehicles (positions plus `runMinutes`) against the timetable's headway (`headway()` in `schedule.ts`), the same comparison the Dispatcher's `GAP_EDGES` histograms use. Size M.
7. **The Almanac planner ignores alerts, buses and the time of day.** `BostonAlmanac.svelte:297-334` builds a subway-only graph and calls `plan()` with no `avoidStops`, no `at` and no shuttles. `:352` uses the phone's local `getDay()`. The trip excludes the first wait (`:374`, `:888`). After the last train it still quotes "a typical trip takes 30 min". Size M. Better still, retire it in favour of a Trip screen built on the game's planner (roadmap #1).
8. **Offline pages pretend.** With no network the station page says "No elevator outages reported here" and "No scheduled departures found for today" (shot: `30-offline-station.png`), and the departures error shows a raw `Failed to fetch`. **Fix:** say "Can't check right now, last checked hh:mm", and show the timetable from `schedule.json`. Size S/M.
9. **The docs and the code disagree on the fallback.** `docs/DATA.md` says the app reads the MBTA directly for 5 minutes if the Dispatcher fails. `live.svelte.ts:132` throws instead ("Live trains come through the Dispatcher"), and `api.svelte.ts:39` goes direct only when no server is set up. If the Worker is down, the live board stops completely. This is left to the backend audit; I note it here because it is a robustness question for riders.

### B. Gaps in what riders get

10. **No Commuter Rail track or train number.** The predictions request asks only for `departure_time,direction_id,status` and `trip.headsign` (`:93-100`). Adding `include=stop,trip`, `fields[stop]=platform_code` and `fields[trip]=headsign,name` gives "Train 509, Track 7". The API exposes 13 South Station tracks (`NEC-2287-01`…`-13`). Note that `childToParent` must map the track stops: only `NEC-2287` is mapped today. Size S.
11. **No minutes late.** The schedule is already fetched alongside the predictions. Pairing each prediction with its trip's scheduled time (both keyed by trip in `show()`, `:124-156`) gives "+6 min" at no extra request. Size S.
12. **No stop-by-stop view for a vehicle.** `train/[id]` shows "To Ashmont, stopped at Ashmont" and its cars (shot: `15-train.png`). Riders, and the cargo view, need the remaining stops with predicted times: `predictions?filter[trip]=…`. Size M. Shared with the game.
13. **Bus crowding is dropped.** `normalizeVehicles` keeps `occupancy` (`feed.ts:191`), but the page shows only `carriages`. Size S.
14. **Buses have timepoints, not stops.** Bus-only stations number 17, there are 960 `passThrough` stops, and the strips run from 2 to 6 stops. Route 1 isn't listed at Harvard. A rider cannot pick their own bus stop. Size M/L; see roadmap #9.
15. **Ferry naming.** Long Wharf (`Boat-Long`, `Boat-Long-North-5B/5C`, `Boat-Long-South`) is folded into `place-aqucl`, and the name "Long Wharf" is lost in search (the Timetable filters by `s.name`, `timetable/+page.svelte:235`). **Fix:** keep the child names as search aliases. The line page for a boat with nothing sailing shows an empty strip and "No trains reporting" (shot: `14-line-Boat-F1.png`) rather than today's sailings, which `live.ferries` and `schedule.json` already have. Size S.
16. **Elevators only from alerts.** There is no inventory, no alternative route and no repair estimate. `/facilities` returned 6 elevators at Park Street. Size M.
17. **Alerts lose their timing.** `normalizeAlerts` drops `description`, `url` and the active period from the client shape, and keeps `lifecycle` only. Riders can't see "this weekend" or "until 8 pm", and the Board hides `UPCOMING` alerts (`live.svelte.ts:31`). The game's Telegraph level uses upcoming closures, so this data already crosses the wire. The Board's alert rows also truncate the route chips at 3 (`board/+page.svelte:167`). Size S.
18. **The game gate and lost deep links.** Any route opened by a first-time visitor shows the company picker; after picking a city the app goes to `#/` (tested with a fresh `#/station/place-pktrm`). **Fix:** let the transit pages render with a default city and no company, or at least return the visitor to the page they asked for after the picker. Size S. High impact for sharing and SEO.
19. **Zoom is disabled.** `maximum-scale=1, user-scalable=no` in `src/app.html:5` fails WCAG 1.4.4 for riders with low vision. Size S.
20. **No favourites or nearby.** Riders return to the same 2 or 3 stations. Geolocation is already requested for passport check-in (`passport.svelte.ts:73`). Size S/M.
21. **First load is heavy for a rider who wants one departure.** About 2.1 MB by summed `content-length` on the first visit: `network.json` 493 KB and `schedule.json` 404 KB before any departures appear. After that the IndexedDB cache makes it fast. A Board-only first screen could wait for the network before fetching the schedule. This is left to the UI and backend audits.

### C. Strengths to keep and build on

- One snapshot shared by everyone, with alerts already normalised to parent stations, and the ends of a suspended stretch worked out (`feed.ts:216-223`). This is a better alerts model than most apps have.
- Replacement-bus runs built from the MBTA's shuttle timetable (`normalizeShuttles`) and planned around in the game.
- Ferries placed from the timetable when they don't report, and the first/last boat summary on the Board.
- Last-train awareness (`lastTrains()` in `routing.ts:171`). Riders want this: "the last Red Line connection to the Mattapan line leaves in 6 min".
- Measured run-time and gap histograms for every mode (`delays.ts`). The Almanac's "Spacing between trains, right now" (shot: `21-plan-default.png`) is a good start on showing service quality.

---

## 6. Ranked feature roadmap

Ordered by impact over effort, with priority given to features that share data and screens with the game. Effort: S under 1 day, M a few days, L a week or more. Impact: H, M, L.

| # | Feature | Effort | Impact | Shared with the game | Notes |
|---|---|---|---|---|---|
| 1 | **Station page truth pass**: line alerts (A1), time plus status tag (A2), "+N min late" (B11), Commuter Rail track and train number (B10), bus crowding (B13), fixed "Service by hour" (A3), next-day first trains (A4) | S (each) | **H** | Same page as the game's branch offices; better data for "urgent jobs" | Do these first: all small, and they fix what riders see every day. |
| 2 | **Trip screen built on the game's planner**: any two stations on any mode, alert- and shuttle-aware, timed by the timetable (`options()`/`plan()` with `at`, `avoidStops`, shuttles), drawn with `RouteLadder`. Show 2 or 3 options with trade-offs ("fewer changes", "faster", "more reliable"). One tap: "Carry something on this trip" (messenger job). | M | **H** | The same ladder, options and words as choosing a cargo route; feeds the messenger desk | Replaces the Almanac planner (A7). The Almanac keeps "how long at each hour" as a tab of this screen. |
| 3 | **Connection reliability ("Will I make it?")**: for each change and each leg, the chance of making the connection at this hour, from `/stats` gap and run-time histograms for every mode, and from LAMP for the subway. "Back Bay → Worcester 5:40: 9 in 10 make the 5:52 bus at Framingham." | M | **H**, distinctive | It is the game's chance of missing full pay, shown to riders | No competitor has this. It also teaches players why economy service is risky. |
| 4 | **My stops**: favourites pinned at the top of the Board, plus "nearby" from one location fix. Suggest stamped passport stations and branch-office stations. | S/M | **H** | Passport stamps and branch offices become the favourites | Keep it to one list. No widgets. |
| 5 | **Follow this train**: the vehicle page with remaining stops and predicted times, minutes late, track, crowding, and "set an arrival alert". | M | H | The same page as "follow your crates"; cargo badges already there | `predictions?filter[trip]`. Only while the page is in view, so no extra battery drain. |
| 6 | **Saved trips with push**: "Weekdays 7:40, Back Bay → Worcester". Push for delays over N min, a track assignment, a suspension on the route, or a missed last connection. Planned work the night before. | M | H | Existing VAPID, `devices` table and alarm loop; the same triggers that post urgent jobs | Work out each trip's matches in the Dispatcher alarm against the snapshot it already holds. No new polling. |
| 7 | **Alerts with timing**: keep the active period and description; "Now / Later today / This weekend" groups; on strips and the map, mark affected stretches (already shown as "closed"). | S | M/H | The same alerts drive the game's Telegraph | Riders lose the X channel in January. |
| 8 | **Headway-based bunching and service quality**: per route, "buses 2 min apart, then a 24 min gap" against the timetable's headway; a "service now vs usual" bar on the Board rows. | M | M | The game's bus risk; urgent "bunching" jobs | Fixes A6. Covers the 1 and 28 buses, the Silver Line and the Green Line. |
| 9 | **Real bus stops for the key buses**: keep the timepoint "stations" for the game, but let the station picker search every stop of the 24 followed routes (from `passThrough` and the GTFS), for departures only. | M/L | M | A passport bonus for bus stops could come later | Without this, "next 1 at Harvard" stays broken. Keep it to the routes already followed. |
| 10 | **Accessibility layer**: the station's elevator inventory (`/facilities`, cached for an hour), outages with an expected return, an accessible-route option in the Trip screen (avoid stations with an elevator out, the same mechanism as `noHandling`), zoom turned back on. | M | M/H | The game's line about broken elevators can use the same facility data: fragile goods need a working lift | Small cost, real public value. |
| 11 | **Offline departures from `schedule.json`** when the network fails, with honest "last checked" text. | S/M | M | Same timetable | Fixes A8 at no cost in requests. |
| 12 | **Ferry polish**: Long Wharf and other child-stop names as search aliases; today's sailings on the boat line page; a destination filter on the departures. | S | M | Ferry jobs | |
| 13 | **Transit pages without the gate and with working deep links** (A18); `manifest.webmanifest` shortcuts ("Board", "My stops"). | S | M/H | Brings in players through shared links | |
| 14 | **"From an address" hand-off**: on the Trip screen, "Starting somewhere else? Open in Maps" deep link (`https://www.google.com/maps/dir/?api=1&travelmode=transit…` or Apple Maps). Optionally snap a typed place to the nearest station. | S | M | – | Instead of a geocoder plus OTP. |
| 15 | **Generalise the transit pages to New York**: one departures code path (Dispatcher `/departures` for every city), and "Service by hour" from `schedule.json` instead of MBTA `/schedules`. | M | M (for NYC) | Shared | See §8. |

### Don't build

- **Door-to-door routing with walking, address geocoding or bike share.** This needs an OpenTripPlanner (or similar) server with OSM street data. The MBTA doesn't offer a public trip-planning API (a 2022 MassDOT developers reply; mbta.com's planner is internal). Google, Transit and Citymapper are better at it, for free. Hand off with deep links (#14).
- **Fares, mTicket, CharlieCard balances or payment.** This is regulated, done by others, and outside what the game is about.
- **Crowdsourced positions or crowding (Transit GO style).** It needs a large user base. Use the MBTA's car and bus occupancy instead.
- **A predictions engine to replace the MBTA's.** Use history to give *ranges and odds* around the MBTA's predictions, not new point estimates.
- **The whole bus network.** About 150 routes would multiply vehicle data, map clutter and game balance work. Keep to the key buses, with real stops (#9).
- **Native widgets or Live Activities.** They can't be built as a PWA on iOS. Push plus "My stops" covers most of the need.

---

## 7. Where transit and game meet (design notes)

- **One Trip screen, two uses.** "Plan it" is a rider trip. "Ship it" adds cargo and a service level. The service choices (economy, standard, priority) read naturally on top of the reliability odds from roadmap #3, so the game decision and the rider's decision use the same numbers.
- **Real delays as content.** Saved-trip push (#6) and urgent jobs come from the same alarm. A rider who gets "Worcester line +15 min" can turn it into a rescue job in one tap.
- **Passport as favourites.** Stamps already tell the app where the rider goes. Using them to seed "My stops" turns a collection into something useful, and gives a reason to check in.
- **Line quality as a stat.** Bunching and headway quality (#8) shown on Board rows doubles as a live "risk" for each line in the game.

---

## 8. What blocks generalising to New York

- The station page has two code paths. Boston asks the MBTA V3 API (`/predictions`, `/schedules`); other cities use the Dispatcher's `/departures`, with no status, no timetable fill and no hour chart (`station/[id]/+page.svelte:65-81,160,296`). Moving Boston onto the `/departures` path (built from the trip updates the Dispatcher already reads) would make every city the same and cut requests to the MBTA.
- `isBusRoute = /^\d+$/` and `isBoatRoute` in `routing.ts:242-243` match ids by pattern, partly per city. The network's `mode` should be the only source.
- The Almanac planner and trip-time explorer exist only in `BostonAlmanac.svelte`, with LAMP-only history. The Dispatcher's `/stats` works for every city, so the reliability features (#3, #8) should be built on `/stats` first and use LAMP where available.
- `America/New_York` and the 3 am to 4 am service-day boundaries are hard-coded in many places (`feed.ts`, `schedule.ts`, the station page). This is fine for New York but blocks any city in another time zone.
- Track numbers differ by railroad: the MTA's GTFS-realtime extensions for LIRR and Metro-North carry tracks, and the subway has none. Keep "track" as an optional field on the departure.

---

## 9. Open questions

1. Should the transit pages (Board, Timetable, station, line, train, Trip) work for visitors who never found a company? I recommend yes: it is the best way to bring in new players.
2. Is a Trip screen inside a game app acceptable to the owner, or should the rider side stay "unofficial board and almanac" and leave planning to others?
3. Should saved-trip notifications need sync to be turned on (today push is tied to the company account in `sync.svelte.ts`), or should there be push without a company?
4. Push budget: how many rider pushes a day per device are acceptable, and should they be quiet by default with an opt-in for each trip?
5. Would the owner accept bus stops (not only timepoints) for departures on the 24 followed routes, at the cost of a larger network file? Or should they be fetched on demand from `/stops?filter[route]=…`?
6. How long should the Dispatcher's `trips` table be kept for rider reliability figures? Today it keeps 30 days, while the histograms decay over about 90. Hour-by-weekday odds for a single connection need more samples than the game uses.
7. Accessibility: should an "accessible route" be a Trip screen setting stored on the device, and should the game honour it too (for example, refusing to send fragile goods through a station with its lift out)?

---

### Sources (research)

- [MBTA Go on the App Store](https://apps.apple.com/app/id6472726821): favourites (2.0), follow trip (2.0.3), personalised disruption notifications (2.2.x), no trip planner listed
- [Boston.com, 12 Dec 2026: MBTA to stop posting service alerts on X](https://www.boston.com/news/local-news/2026/12/12/mbta-to-stop-posting-service-alerts-on-x-in-january/)
- [WGBH: the T releases the MBTA Go app](https://www.wgbh.org/news/local/2024-11-21/t-releases-new-mbta-go-app-to-track-and-plan-rides)
- [Transit app on the App Store](https://apps.apple.com/us/app/transit-app/id498151501) and [Transit help: tracking departures](https://help.transitapp.com/article/445-how-to-track-departures-on-your-transit-line)
- [TransLink: Transit Royale](https://www.translink.ca/transitapp)
- [MassDOT developers group: no MBTA trip-planning API](https://groups.google.com/g/massdotdevelopers/c/wxtYiyzBCWY); [Transitland routing API (OTP-compatible)](https://www.transit.land/documentation/routing-api/)
- MBTA V3 API checks made for this audit: `/stops?filter[id]=place-sstat&include=child_stops` (13 track platforms with `platform_code`); `/vehicles?filter[route]=1,22,28,741` (`occupancy_status` on every bus); `/facilities?filter[stop]=place-pktrm&filter[type]=ELEVATOR` (6 elevators); `/schedules` for Boat-Hingham, place-brntn and place-aqucl through the Dispatcher pass-through (finding A3).
