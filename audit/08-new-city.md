# Audit 08: what a third city needs (London and beyond)

Read-only inventory, 19 Dec 2026. The owner wants new metros to be easy to add. This lists what adding one takes today, every place the code still assumes Boston, New York, Eastern time or dollars, and the refactors that would make a new metro mostly "a pack, an adapter and a data build". Paths are from the repository root. Line numbers are as of commit `0a9cab1`.

## Summary

The engine, the pack format, the city pickers and the data-file layout are close to pluggable already:
- `cities.test.ts` registers a fake third pack and plays it, and `checkPack()` (`src/lib/game/city/pack.ts:109`) validates ladders.
- City pickers iterate `CITIES`.
- Ids are prefixed per city (`nyc:`).
- The clock helpers take `pack.timezone`.
- Data lives in `static/data/cities/<id>/`.

The **Worker** and the **live-feed layer** are not pluggable. Both are hand-wired for exactly two cities, and a third city would fall back to Boston *silently*.

## 1. Checklist: adding a city today

**A. Pack and game design**
1. `src/lib/game/city/<id>.ts` as a `CityPack`: id, name, timezone, center, feeds, oldMap?, allNight?, commuterName?, agency?, pitch?, places, baseModes, baseLines, levelCap, ladder (ids unique), clients, objectives.
2. Register it in `meta.ts:4-5,30`. Nothing auto-discovers packs.
3. Seasonal events in `src/lib/game/seasons.ts`: one global list filtered by `cities?`; places are keyed by city (`:60`).
4. Tests modelled on `nyc.test.ts` and `cities.test.ts`.
5. `scripts/sim/run.ts:41-82` special-cases `SIM === 'nyc'`.

**B. Static data build**
1. `scripts/cities/<id>-network.ts`, modelled on `nyc-network.ts`, which hard-codes the `nyc:` prefix and the LI/MN/NF/SF systems.
2. A `system()` case in `scripts/cities/schedule.ts:168-178`.
3. A hand-written job in `.github/workflows/cities.yml` (one per city, not a matrix).
4. Optional and bespoke:
   - timetables (`timetable.ts`);
   - train numbers (`train-numbers.ts`);
   - areas (`areas.ts`);
   - the old map (`scripts/etl/oldmap.py:98-103` and `oldmap.yml:52-62`; USGS only).

**C. Live feed and Worker**
1. `worker/src/<id>.ts`, a copy of the `NewYork` class in `worker/src/nyc.ts`. A `CityLive` interface exists (`nyc.ts:44-54`) but isn't used polymorphically.
2. A feed decoder shaped like `nycVehicles`, `nycAlerts` and `nycDepartures` (`src/lib/gtfsrt.ts`), producing the engine's MBTA-flavoured vocabulary: `Vehicle`, alert effects, `ends`, lifecycle.
3. Hand edits in `worker/src/dispatcher.ts` (see section 2) and `worker/src/index.ts:84,95,101`.
4. The new API key in `env.ts` and in both `wrangler.jsonc` environments (TfL needs an app key).
5. Service-day and night clocks off New York time (section 2).

**D. UI and assets**
- Station art: optional; it falls back to name rules (`stamps.ts:391`). A third table needs a lazy loader like `loadNycArt` (`stationArt.ts:334`).
- The Almanac branches on `city.id === 'boston'` (`almanac/+page.svelte:7`). `CityAlmanac` is generic but reads MTA-shaped history files built by `scripts/etl/nyc_history.py`.
- Passport area grouping (`passport/+page.svelte:10-13`).
- Hard-coded text:
  - the attribution (`settings/+page.svelte:310`);
  - the manifest description (`static/manifest.webmanifest:4`);
  - the welcome page hero and demo (Boston-only).
- Audit scripts list `['boston','nyc']` (`audit.yml:61`, `scripts/audit/*.mjs`).

**E. Docs and CI**
- No "adding a city" checklist exists. `docs/GAME.md:191` overstates how city-agnostic the code is.
- `scripts/reliability.mjs` has per-city blocks. Without one, a city gets the default 0.88.

## 2. Hard-coded assumptions

Severity: **B** breaks, **W** wrong but not fatal, **C** cosmetic.

**Worker and Durable Object**

| Where | What | Sev |
|---|---|---|
| `worker/src/index.ts:84,95,101` | `city === 'nyc' ? 'nyc' : 'boston'` on `/live`, `/departures` and `/stats`. Any other city silently becomes Boston | B |
| `dispatcher.ts:115,174` | `stats: Record<'boston'\|'nyc', …>` and a `['boston','nyc']` load loop | B |
| `dispatcher.ts:511-512` | `foldDay` treats "not `nyc:`" as Boston, so a third city's trips pollute Boston's stats | B |
| `dispatcher.ts:528` | `statsOf` returns Boston for any non-`nyc` id | B |
| `dispatcher.ts:259-260,359` | `alarm()` stages hard-coded per city | B |
| `dispatcher.ts:280` | `feedFresh` branches on `nyc` | B |
| `dispatcher.ts:543-556` | `live()` and `departures()` branch on `nyc` | B |
| `dispatcher.ts:752-755,784-796` | `stampable`, `ctxFor` and `feedOf` branch on `nyc` or `boston` | B |
| `dispatcher.ts:69,96,114`, settlement | Boston is the unprefixed primary; `settlePlayers` and `eventsLocked` stop on `!this.net`, so a Boston outage stops settlement in every city | W |
| `dispatcher.ts:42-43,226-231` | The night slow-poll window (2:30–4:45) is on New York's clock. For London that is the morning peak; it also slows New York's all-night feed | W (B for London) |
| `worker/src/trips.ts:30,50` | `serviceDay` and `bostonMinutes` are hard-coded to `America/New_York` with a 3 am cut; they drive the sweep and the stats | W |
| `worker/src/network.ts`, `proxy.ts:10` | The `/mbta` pass-through is MBTA-only, which is fine; a new city shouldn't use it | C |

**Time zones and clocks (client and engine)**

| Where | What | Sev |
|---|---|---|
| `src/lib/feed.ts:279-295,425,488` | `scheduleClock`, `serviceDayOf` and `clockWords` are hard-coded to New York | W |
| `src/lib/live.svelte.ts:46-50` | `freshFor` uses Boston's clock and the night window | W |
| `src/lib/schedule.ts:75` | `DEFAULT_ZONE` is New York, the fallback for every unnamed call | W |
| `src/routes/+page.svelte:201-209` | `closesAt` builds `T..:00:00-05:00`: a fixed offset, **wrong in Boston and New York in summer** too | W (B for London) |
| `+page.svelte:213`, `board/+page.svelte:68-71` (ignores `allNight`), `station/[id]/+page.svelte:62-66` | `bostonClock()` with no zone | W |
| `+page.svelte:554,1231,1335`, `settings:228`, `station/[id]:223,308`, `StationStamp.svelte:155`, `BostonAlmanac.svelte:293` | Formatters hard-code `timeZone:'America/New_York'` | W |
| Date formatting throughout | `en-US`, 12-hour am/pm. London expects `en-GB` and 24-hour | C |
| `src/lib/schedule.ts:11-22,87,129` | `BANDS` (rush hours) and `holidays` are global, not per city | W |
| `src/lib/game/engine/clock.ts:13-31` | `NIGHT_START/END`, `LAST_TRAINS` and `endOfServiceMinute` are global | W |
| `clock.ts:107-112`, `schedule.ts:157` | A 4 am service-day cut in the engine, but 3 am in the Worker | W |
| `contracts.ts:78,79,297`, `tuning.ts:107`, `LOGBOOK` hours | Global hour windows: newspapers, programmes, harbor, rush, logbook | W |
| `clock.ts:96` | **Existing bug:** `endOfServiceWords` tests `=== 60` but gets 30 or 90, so it always says "12:30 am" | C |
| `track.ts:189` | A "5:30 am" fallback | C |

**Currency**

| Where | What | Sev |
|---|---|---|
| About 20 engine strings (`reducer.ts`, `progress.ts`, `movement.ts`, `track.ts`, `bookings.ts`, `text.ts`) and 50–100 UI sites (`+page.svelte`, `ShipmentCard.svelte`, `MessengerDesk`, `BostonAlmanac`) | A literal `$` | C |
| `toLocaleString('en-US')`, pack objective text ("Clear $150…") | US formatting | C |
| Design question | Cash is one company-wide pool, so a per-city £ has no model. Choose a display-only symbol per pack, or one abstract currency | W |

**Modes and route ids**

| Where | What | Sev |
|---|---|---|
| `src/lib/netbuild.ts:7,99-101`, `pack.ts:7` | `Mode` is a closed set (subway/light/commuter/ferry/bus), mapped from GTFS types 2/0/4/3 only. London's DLR, Overground, Elizabeth line, trams and cable car must be forced into it | W |
| `netbuild.ts:12` `isCommuterId` and its consumers (`routing.ts:93,257`, `movement.ts:71`, `progress.ts:20,272`, `standing.ts:127`, `contracts.ts:172,176,603,648`, `RailMap.svelte:130`) | Commuter Rail is recognised by an id pattern (`CR-`), not by `Route.mode` | W |
| `routing.ts:252` `isBoatRoute`, `:253` `isBusRoute` (`/^\d+$/`) | Fixed lists or patterns. A prefixed bus id (`ldn:73`) counts as rapid transit | W |
| `routing.ts:224,684,80`, `SNOW_*` | Tariff, wait and snow tables are keyed by mode with no per-city overrides | W |
| `RailMap.svelte:88-97,181-182` | The water layer is loaded only for Boston | W |
| `seasons.ts:43,51,66,74` | Christmas, New Year, **Thanksgiving** and Valentine's run in every city | W |
| `company.ts:18`, `reducer.ts:189` | `officeCost` is flat and global; it needs to depend on the destination pack and the company (per-city improvements decision) | design |
| `city.svelte.ts:23`, `store.svelte.ts:323`, `station/[id]` | `feeds.kind === 'mbta'` gates predictions and "service by hour"; server-fed cities lack them | W (feature gap) |
| `train/[id]/+page.svelte:71` | Hard-coded "The MTA doesn't report…" | C |
| Boston-only content | Foxboro, Mattapan tariffs, `TRUNKS`, `SHORT` names, the Winter Street passage. Harmless | OK |

**Build and CI:** `cities.yml`, `oldmap.yml` and `data.yml` are hand-written per city (W). `scripts/audit/*` lists the cities (C).

## 3. Recommended refactors, in order

1. **The Worker's city registry** (the only part that breaks):
   - `Record<cityId, CityRuntime>` built on the existing `CityLive` interface, with Boston wrapped as an `MbtaCity`.
   - `alarm`, `feedFresh`, `live`, `departures`, `ctxFor`, `feedOf`, `stampable`, `status` and the stats all loop over it.
   - Trips are attributed by `cityOfRoute`.
   - `?city=` is validated against `CITIES` (400 for an unknown city).
   - Stages and storage keys are per city, and one city's outage never stops another's settlement.
2. **Time per pack:**
   - `pack.timezone` everywhere;
   - optional pack fields `serviceDayStart`, `night`, `rushHours` and `lastTrains`, defaulting to today's values;
   - holidays per city;
   - polling back-off per city;
   - remove the `-05:00` literal.
3. **Route classification from `Route.mode`**, not id regexes, with `pack.modeMap` and per-pack overrides for tariff, wait, snow and capacity.
4. **Split `gtfsrt.ts`** into a generic GTFS-realtime core and per-agency adapters, chosen by `pack.feeds.adapter`. The adapter interface must also allow non-GTFS sources (TfL's Unified API returns `fetch → {vehicles, alerts, departures}`).
5. **One parameterised static build**:
   - a per-city manifest, `scripts/cities/<id>.json`, with the prefix, systems, modes and feed URLs;
   - `cities.yml` as a matrix over the manifests;
   - a data-driven `system()`.
6. **Pack display fields:**
   - `currency` and `locale`, through one `money()` helper;
   - `attribution`;
   - `officeCost(pack, company)`;
   - seasons per pack, defaulting to none;
   - `water`, `stationArt` and `almanac` keys by convention.
7. **Cleanups:**
   - capabilities instead of `feeds.kind` gates;
   - `Object.keys(CITIES)` in the audit and sim scripts;
   - `docs/NEW-CITY.md`;
   - a conformance test that loads every pack's network and runs `checkPack`;
   - fix `clock.ts:96` and `closesAt`.
