# Data, fetching and storage

How Stand Clear gets MBTA data to players, and where everything is stored. The goal: one upstream request serves every player, the phone never downloads raw archives, and the free tiers stay comfortable as the player count grows.

## How the app gets its data

The public site carries **no MBTA key**. With `VITE_SERVER_URL` set (the repository variable `SERVER_URL`), every MBTA request goes through the Dispatcher: live trains and alerts from its shared `/live` snapshot, and everything else (the network, predictions, schedules) through its read-only `/mbta/*` pass-through, which adds the server's key and keeps answers for a few seconds (an hour for the network). There is no direct fallback for live trains: if the Dispatcher can't be reached, the app keeps retrying with back-off (10 s up to a minute), says plainly that it has no live data, and shows the timetable it already holds. Only a build without `VITE_SERVER_URL` (local development) talks to the MBTA directly, without a key.

| Data | Source | How often | Where it lives |
| --- | --- | --- | --- |
| Network and timetable: routes, stations, stop patterns, shapes, schedules | Static files built in CI (`cities.yml`: `static/data/cities/<city>/network.json` and `schedule.json`), fingerprinted in `data.json` at deploy | When the fingerprint the Dispatcher names changes (`network.svelte.ts`) | IndexedDB (`bx.network`) |
| Live vehicles and alerts, with each train's next predicted arrivals | Dispatcher `/live` | Every 10 s; paused while the app is hidden | Memory |
| Station departures | `/mbta/predictions?filter[stop]=…` | On the station page, every 30 s while visible | Memory |
| Scheduled service by hour | `/mbta/schedules?filter[stop]=…&filter[date]=…` | Once per station view | Memory |
| Game save | Local engine, and the Dispatcher when syncing | Actions save at once; ticks batch to one write every 20 s and on hide | IndexedDB (`bx.game`), D1 `saves` |
| Ticket book (stamps) | Local, merged across a company's devices | On check-in | localStorage (`bx.passport`), inside the D1 save |

Vehicles that haven't reported for 15 minutes are dropped, so trains that have finished for the night leave the board instead of sitting at their last stop.

## The Dispatcher (Cloudflare Worker + Durable Object + D1)

Code: `worker/`. Deployed by `.github/workflows/worker.yml`. The account is on Workers Paid; the Dispatcher runs on a **Durable Object alarm** (every `TICK_SECONDS`, 15 s by default) rather than a cron trigger, because an alarm can fire more often than once a minute and keeps hot state in the same object. A cron trigger every 5 minutes is only a watchdog that restarts the alarm loop if it ever stops. Between 2:30 and 4:45 am Boston time the alarm slows to every two minutes rather than stopping, so the snapshot never freezes with the night's last trains on it.

```
MBTA V3 API ──(vehicles and predictions every 15 s, alerts every 60 s)──> Dispatcher Durable Object
                                                │  in memory: latest vehicles and alerts, open trips, active players
                                                │  its own SQLite: network, snapshot (every 60 s), open-trip checkpoint (every 5 min)
                                                ├──> D1: finished trips, saves, push devices (cold, queryable)
                                                ├──> shared game engine settle() for every player with cargo moving
                                                ├──> Web Push (VAPID, aes128gcm) when cargo runs late, is held or delivered
                                                └──> GET /live snapshot (5 s cache) ──> every client
```

- **Fan-out**: with `VITE_SERVER_URL` set, clients read `/live` instead of calling the MBTA (`src/lib/live.svelte.ts`, retrying with back-off after a failure; there is no direct fallback). MBTA traffic is about 9 requests a minute whatever the player count. Vehicles and alerts arrive already normalised to the app's `Vehicle`/`Alert` shapes with parent station ids, via the shared `src/lib/feed.ts`.
- **Predictions**: alongside the vehicles, one V3 `/predictions` request for the network's subway, light rail, Commuter Rail and ferry routes (buses are left out), about 80 KB gzipped (1.1 MB of JSON, about 10 ms to parse) at the morning peak. The CDN's `TripUpdates.pb` was measured too: 320 KB gzipped for every route, buses included, and about 40 ms to decode, so V3 is the lighter. Each train carries its next three predicted stations within half an hour (`arrivals`) and the stations its trip skips (`skips`), only for the trip it is running now; cancelled stops are left out. A failed request keeps each train's last ones on the same trip. Platforms the network doesn't map (terminal and railroad tracks such as `Alewife-02` or `NEC-2287-03`) are looked up once with `/stops` and kept (`stopParents:boston`); until then a train whose next stop is one of them gets no arrivals. New York's trains get the same from the trip updates the Dispatcher already reads. In `/live` they add about 1.7 KB gzipped to Boston's snapshot (18 KB, +9%) and 4.8 KB to New York's (21 KB, +23%). The app uses them for where a train is in words, the Telegraph's estimates (`src/lib/game/predicted.ts`) and, through `skips`, holding cargo at a platform trains will run past; it makes no prediction requests of its own.
- **New York's alerts** come from the MTA's GTFS-realtime subway alerts (`nycAlerts` in `src/lib/gtfsrt.ts`) and are put in the MBTA's terms so the game reads them the same way. The MTA's own alert type (its Mercury extension: "Delays", "Planned - Part Suspended", "Planned - Stops Skipped", "Planned - Reroute"...) decides; without one, the GTFS effect, then the header's words. Suspensions are `SUSPENSION` with the stopped stretch and its ends (marked by the MTA with the direction trains still arrive from, or named in the header; a line-only alert's stretch is found on the line's patterns); delays `DELAY` by how bad; stops skipped both ways `STOP_CLOSURE` at the skipped stations only; reroutes, and stops skipped or suspended one way only, `DETOUR`; express running local `DELAY`; notices `SERVICE_CHANGE`. Planned work counts from all its active periods: in force now, or upcoming within six hours.
- **One writer**: every player request goes through the single Durable Object, so saves never race the alarm.
- **Settlement**: the same pure `settle()` from `src/lib/game/engine.ts` runs on each alarm (see docs/GAME.md for the layout and what the server checks) for players with active shipments. A save is written to D1 only when something besides the clock changed (or every 10 minutes).
- **Stop events**: a station is recorded when a train is seen stopped there, or when it is first seen having left it if a poll missed the dwell (`worker/src/trips.ts`, unit-tested). A trip finishes when its vehicle starts a new trip or goes quiet for 10 minutes; then it is written to D1 as **one row**. Once a service day the Dispatcher deletes rows older than 30 days (`TRIPS_KEEP_DAYS`). `foldStats` turns them into each city's measured delays and pace, served by `GET /stats`, which the app's estimates and CI's `scripts/cities/measured-pace.ts` read.

### HTTP API

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `GET /live` | none | The packed live snapshot (format 2: vehicles with their next predicted arrivals and skipped stops, alerts, live job offers, ferries and the data fingerprint), `Cache-Control: max-age=5` |
| `GET /departures` | none | New York departures built from the MTA's trip updates |
| `GET /stats` | none | A city's measured delays and pace, folded from the recorded trips |
| `GET /health` | none | Counters for monitoring |
| `GET /push/key` | none | VAPID public key for `pushManager.subscribe` |
| `POST /players` | none (10 an hour per IP) | Creates `{id, secret}`; only the SHA-256 of the secret is stored |
| `GET /save`, `PUT /save` | `Bearer id.secret` | Whole save; `PUT` takes `{state, stamps, baseRev}` and answers 409 with the server copy if `baseRev` is stale |
| `POST /events` | `Bearer id.secret` | `{events, stamps}`: `accept`, `buy`, `reroute` applied server-side; returns `{rev, state, errors}` |
| `POST /push/subscribe`, `DELETE /push/subscribe` | `Bearer id.secret` | Register or remove this device for notifications |
| `POST /push/test` | `Bearer id.secret` | Send a test notification to this company's devices |
| `GET /mbta/<path>` | none | Read-only MBTA pass-through for an allowlist of paths (vehicles, alerts, predictions, schedules, routes, route_patterns, stops, trips, shapes, lines, facilities); adds the server key, caches 8 s for live feeds, 5 min for schedules, 1 h for the network |
| `GET /account` | `Bearer id.secret` | `{passkeys, devices}` for this company |
| `POST /passkeys/register/options`, `POST /passkeys/register/verify` | `Bearer id.secret` | Save a passkey for this company (WebAuthn; the relying party is the page's own host) |
| `POST /passkeys/login/options`, `POST /passkeys/login/verify` | none | Sign a new device in with a passkey; returns that device's own `{id, secret}` |
| `POST /link`, `POST /link/redeem` | `Bearer id.secret` / none (20 tries an hour per IP) | A one-time, ten-minute code (8 unambiguous characters) that joins another device to the company |

CORS allows `ALLOWED_ORIGINS`: in production only the site itself (standclear.org and its workers.dev address). Local builds and the CI browser audit use the **staging Dispatcher** (`boston-express-staging`, `env.staging` in `worker/wrangler.jsonc`, deployed from every branch but main by `worker-staging.yml`), with its own Durable Object and D1 database, so test companies never reach production.

### D1 schema

Applied from `worker/schema.sql` (database `boston-express`). Compared with the plan below, `saves` also has an `active` flag with a partial index, so the alarm loads only players with cargo moving, and the blob stores `{state, stamps}` so the server applies the same passport bonus as the device.

```sql
-- One row per player. No email or name required; a device-held secret proves ownership.
CREATE TABLE players (
  id          TEXT PRIMARY KEY,          -- random 128-bit id
  secret_hash TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL
);

-- The whole game state as one compressed blob, with a revision for optimistic concurrency.
CREATE TABLE saves (
  player_id  TEXT PRIMARY KEY REFERENCES players(id),
  rev        INTEGER NOT NULL,           -- client sends the rev it read; mismatch = conflict
  engine     INTEGER NOT NULL,           -- ENGINE_VERSION, for migrations
  state      BLOB NOT NULL,              -- gzip(JSON); measured December 2026: about 0.7 KB on average, 19 KB for the oldest company
  updated_at INTEGER NOT NULL
);

-- Push subscriptions; a player may have several devices.
CREATE TABLE devices (
  id          TEXT PRIMARY KEY,
  player_id   TEXT NOT NULL REFERENCES players(id),
  endpoint    TEXT NOT NULL,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX devices_player ON devices(player_id);

-- Finished trips, one row each, kept for a rolling 30 service days: the Dispatcher clears older ones once a day (history beyond that comes from LAMP).
CREATE TABLE trips (
  service_day TEXT NOT NULL,             -- 'YYYY-MM-DD', Boston service day
  trip_id     TEXT NOT NULL,
  route_id    TEXT NOT NULL,
  direction   INTEGER NOT NULL,
  vehicle     TEXT,                      -- car or train number
  stops       TEXT NOT NULL,             -- JSON [[stationId, arriveEpochS], ...]
  PRIMARY KEY (service_day, trip_id)
) WITHOUT ROWID;
CREATE INDEX trips_route_day ON trips(route_id, service_day);

-- Leaderboard hook: one comparable result per player per seeded daily board. Not written yet: the table is reserved for leaderboards.
CREATE TABLE day_results (
  service_day TEXT NOT NULL,
  player_id   TEXT NOT NULL REFERENCES players(id),
  engine      INTEGER NOT NULL,
  profit      INTEGER NOT NULL,
  delivered   INTEGER NOT NULL,
  on_time     INTEGER NOT NULL,
  detail      TEXT NOT NULL,             -- JSON from game.daySummary()
  PRIMARY KEY (service_day, player_id)
) WITHOUT ROWID;
CREATE INDEX day_results_rank ON day_results(service_day, profit DESC);
```

Design choices:

- **Saves are one blob, not normalized tables.** The client reads and writes the whole state; nothing queries inside it. One row write per save, no joins. In-flight shipments that the Dispatcher must settle live in the Durable Object, not D1.
- **Every query hits a primary key or an index.** D1 counts every row a query scans; no full-table scans anywhere.
- **Few indexes.** Each index adds a row write per insert, so only the three above exist.
- **WITHOUT ROWID** on composite-key tables keeps them compact.

### Daily budget at 500 active players

Workers Paid includes 50 million row writes and 25 billion row reads a month. The design is kept lean anyway, so cost stays near zero and the same code would still fit the free tier.

| Writer | Rows written a day |
| --- | --- |
| Finished trips (measured about 18,500 a day across Boston and New York, December 2026) plus their index | ~37,000 |
| Saves (~20 actions a player, batched) | ~10,000 |
| Day results (reserved; not written yet) | 0 |
| Alarm (`setAlarm` every 15 s) and Durable Object checkpoints | ~7,500 |
| **Total** | **~54,500** |

At this size that is roughly 1.6 million writes a month, about 3% of the included 50 million. See `audit/03-backend.md` section 6 for costs at larger scales; saves written while cargo moves dominate beyond a few thousand players.

### Accounts across devices

A company is still created anonymously on its first device. Passkeys and link codes only let more devices join it (`worker/src/accounts.ts`, tested against a software authenticator). Each joined device gets its own secret in the `sessions` table, so signing in elsewhere never logs another device out. Passkeys live in the `passkeys` table (credential id, COSE public key, counter, whether the passkey is synced by a password manager). Challenges and link codes are kept for minutes in the Durable Object's own storage and can be used once. The relying party is the page's host, so passkeys are tied to `standclear.org`; moving to another domain would need everyone to add a passkey again.

### Sync protocol

Sync is on by default wherever a Dispatcher is set; a player can turn it off for a device in Settings ("Keep my company running while the app is closed"), which also governs notifications. Code: `src/lib/sync.svelte.ts`.

1. First time: the device creates a player and uploads its company (`PUT /save` with `baseRev: null`). If the server already has one (another device), the device adopts the server copy.
2. The server copy is authoritative. Player actions (taking a job, buying, rerouting, chartering, rules, mail routes, branch offices) still apply instantly on the device and are also sent as `POST /events`; the device adopts the state the server returns.
3. On open, on returning to the app, and every 15 seconds while it is open, the device pulls `GET /save` and adopts it if the revision changed, which brings in everything the Dispatcher settled while the phone was locked.
4. The device keeps ticking locally for a responsive screen; the next pull replaces that with the server's result.
5. The ticket book travels with the company: every save and event carries the device's stamps, the server keeps the union, and devices merge what comes back, so a stamp collected on one phone appears on the others.

## Almanac data

The Almanac's history is rebuilt nightly by `.github/workflows/data.yml` (09:17 UTC, or on demand from the Actions tab). It runs `scripts/etl/build_history.py`, commits the results under `static/data/`, then starts the Pages deploy with `gh workflow run deploy.yml` (a push made with the workflow's own token does not trigger other workflows, but a dispatch does).

Sources, from [performancedata.mbta.com](https://performancedata.mbta.com), with columns confirmed against [mbta/lamp](https://github.com/mbta/lamp) (`Data_Dictionary.md` and the code that writes the files):

| Source | Columns used |
| --- | --- |
| `lamp/subway-on-time-performance-v1/index.csv` | `service_date`, `file_url` |
| `lamp/subway-on-time-performance-v1/YYYY-MM-DD-subway-on-time-performance-v1.parquet` (one row per trip and stop, subway and Mattapan) | `service_date`, `trunk_route_id`, `direction_id`, `trip_id`, `stop_sequence`, `parent_station`, `move_timestamp`, `stop_timestamp`, `headway_trunk_seconds`, `scheduled_headway_trunk` |
| `lamp/tableau/alerts/LAMP_RT_ALERTS.parquet` (alerts archive, one row per informed entity and active period) | `id`, `effect`, `last_modified_timestamp`, `closed_timestamp`, `active_period.start_timestamp`, `active_period.end_timestamp`, `informed_entity.stop_id`, `informed_entity.facility_id` |
| `lamp/tableau/rail/LAMP_static_stops.parquet` | `stop_id`, `parent_station`, `static_version_key` |
| OpenStreetMap via the Overpass API | water, bay and riverbank areas, and the coastline (sea is the side to the right of the coastline) |

When the daily files carry `vehicle_label` (lead car, as `1517` or `3824-3717`) and `vehicle_consist` (cars joined by `|`), the network summary counts trains and cars; without them those figures are left empty. The script logs the daily file's columns on the first day it reads, and tolerates columns that appear on some days and not others.

`parent_station` holds the parent stop id (`place-…`), matching the app's station ids. The data dictionary calls it a stop name, but LAMP's code fills it from `stops.parent_station`.

Outputs, all small JSON (sizes are kept under about 200 KB each):

| File | Contents |
| --- | --- |
| `history/manifest.json` | Dates covered, generation time, file sizes, any part that failed |
| `history/lines.json` | Per line and direction: the usual terminal pair and, per day, the median and 90th percentile end-to-end trip (departure toward the second stop to arrival at the last). Per line and day: share of departures within 1.5 times the scheduled gap |
| `history/segments/<line>.json` | Per direction and pair of consecutive stations: arrival-to-arrival seconds by hour, 10th, 50th and 90th percentiles |
| `history/waits/<line>.json` | Per station and direction, weekdays and weekends: median and 90th percentile gap between departures, by hour |
| `history/elevators.json` | Stations ranked by hours with at least one elevator out, last 90 days |
| `history/network.json` | The whole network in one file (about 10 KB): totals (trips, stops, stations, trains by lead car, cars), trips and on-schedule share per day, average stops per clock hour, a 7 × 24 on-schedule grid by weekday and hour, the 15 busiest stations, the 10 most and least dependable stations, the 10 longest typical rush-hour gaps, the 10 slowest stretches of track (hours lost against a good run), and per-line trips and fleet |
| `history/months.json` | The permanent month-by-month record (see below): one row per calendar month, never dropped |
| `water.json` | Water polygons for the map; islands are cut out with zero-width bridges so each polygon is one path |

The app sums segment medians for any two stations on a line; the range combines segment spreads as independent (square root of the sum of squares), which is an approximation. The workflow caches downloaded days between runs, so a nightly run fetches only the newest day. History files are committed to `main` each night, which grows the repository by a few hundred kilobytes a day; moving them to a separate data branch is an easy later change if that matters.

### Month by month

The 90-day files are rebuilt from scratch every night. `history/months.json` is different: it only grows, so the Almanac can compare a month with the same month a year earlier.

**Running totals.** Each service day is boiled down once, in `history.day_aggregates`, to numbers that add up across days: trips, stops made, departures measured and on schedule (overall and per line), each line's median end-to-end trip, departures per station, time lost per stretch of track against that day's good run (leaving a terminal is left out, since it includes the layover), and the cars seen per line. `history.month_add` folds a day into its month's state, skipping any day already counted, so a re-run never double counts. The states live in `data/almanac-state/YYYY-MM.json`, outside `static/`, because the page never loads them; each keeps its top 80 stretches of track. A state written by an older `STATE_VERSION` is discarded and rebuilt. The nightly workflow commits them alongside `static/data`.

**Each night.** The days in the 90-day window that aren't on record yet are folded in (normally just yesterday). Then the job walks back through the archive from the earliest day on record, `--backfill` service days per run (20 by default), using the archive's `index.csv` to know which days exist. Backfill downloads go to a scratch folder and are deleted as soon as they're folded in, so they never enter the Actions cache. When the index has no older days, `data/almanac-state/meta.json` records `archive_start` and the backfill stops; without the index, seven missing days in a row count as the start. Each backfill day is one LAMP file (a few to a few tens of MB), so 20 days add a few minutes; the workflow's timeout is 90 minutes. Elevator hours per month come from the same alerts archive as `elevators.json`; months before the archive's first alert get no elevator figure rather than zero.

**All at once.** `.github/workflows/backfill.yml` walks the record back to the start of the archive in one sitting: chunks of 120 days (`build_history.py --backfill-only`), committing after each chunk so a long run never loses its work, then a Pages deploy. It runs when that file changes, or from the Actions tab. Downloads run six at a time. Days in older files with no station or line are left out rather than filed under nothing.

**Elevator hours.** An elevator alert with no end date counts until it was closed; if it was taken down without being closed, it ends when it was last seen in the archive. Only alerts still present at the newest part of the archive run to today.

**`months.json`** (about 1.3 KB a month, so about 50 KB for three years):

```
{ version: 1, archive_start: "YYYY-MM-DD" | null,
  months: [{ month: "YYYY-MM", days, partial,            // days recorded; partial when fewer than the calendar month
             trips, stops, share,                          // share of departures on schedule, or null
             cars,                                         // distinct cars seen, all lines, or null
             lines: { <trunk>: { trips, share, e2e, cars } },  // e2e: median of the daily median end-to-end seconds
             busiest: [[station, departures a day] x5],
             slow: [[trunk, from, to, hours lost] x5],
             elevator_hours, elevator_top: [station, hours] | null }] }
```

## Historical base map

The map can lie over nine U.S. Geological Survey topographic sheets from the 1890s and 1900s. They are built once by `.github/workflows/oldmap.yml`, which runs `scripts/etl/oldmap.py` whenever that script changes, or on demand from the Actions tab. The workflow commits `static/data/oldmap/` and starts the Pages deploy. It is not nightly, because the sheets never change.

**Source and licence.** The sheets come from the [USGS Historical Topographic Map Collection](https://www.usgs.gov/programs/national-geospatial-program/historical-topographic-maps-preserving-past). They are listed by [The National Map products API](https://tnmaccess.nationalmap.gov/api/v1/products) and served as georeferenced GeoTIFFs from `prd-tnm.s3.amazonaws.com`. [USGS states](https://www.usgs.gov/faqs/are-us-topo-maps-copyrighted) that every topographic map it has produced is in the public domain, and it asks to be credited as the source. The app should show "Base map: U.S. Geological Survey, 1893-1903" wherever the layer appears; `index.json` carries that attribution.

| Quadrangle (15', 1:62,500) | Edition | Covers | GeoTIFF |
| --- | --- | --- | --- |
| Boston | 1903 | 71°15'-71°00' W, 42°15'-42°30' N | `MA_Boston_352497_1903_62500_geo.tif` |
| Boston Bay | 1903 | 71°00'-70°45' W, 42°15'-42°30' N | `MA_Boston Bay_352517_1903_62500_geo.tif` |
| Dedham | 1894 | 71°15'-71°00' W, 42°00'-42°15' N | `MA_Dedham_352573_1894_62500_geo.tif` |
| Abington | 1893 | 71°00'-70°45' W, 42°00'-42°15' N | `MA_Abington_352424_1893_62500_geo.tif` |

Those four are pinned. Around them the build asks the TNM API for the edition nearest 1903 of every other 15-minute quadrangle in the wider extent (Lowell 1893, Lawrence 1893, Salem 1893, Framingham 1894 and Franklin 1893 on the last run); a sheet that fails to download is left as plain paper rather than failing the build.

The 1903 Boston sheets show the Tremont Street subway (1897) and the Main Line Elevated (1901). The southern pair were not resurveyed until 1919-20, so their 1893-94 editions are the nearest. The collection holds several scans of most editions; the script pins the lowest scan id, so builds are repeatable. `python scripts/etl/oldmap.py --discover` lists the current candidates from the API.

**Processing.**

1. Warp each sheet to longitude and latitude (EPSG:4326) with GDAL, through rasterio.
2. Keep only the pixels inside the sheet's neatline. The neatline is the quadrangle's corners in the sheet's own datum, moved to WGS 84, so the white collar, title and legend never reach the mosaic.
3. Join the sheets on one grid over the extent 71.50°-70.75° W, 42.00°-42.75° N, which covers the subway and the inner Commuter Rail. Rows are stretched by 1/cos(42.36°), so pixels are square in the app's equirectangular projection. Anything outside the sheets is filled with a paper colour.
4. Cut a JPEG pyramid at quality 70, in 1024-pixel tiles.

**Output** (`static/data/oldmap/`, 35.7 MB on the last run):

| Level | Size (px) | Files | Size |
| --- | --- | --- | --- |
| 0 | 2048 x 2772 | `z0.jpg` | 1.6 MB |
| 1 | 4096 x 5543 | `z1/<row>-<col>.jpg`, 24 tiles | 6.1 MB |
| 2 | 10240 x 13858 | `z2/<row>-<col>.jpg`, 140 tiles | 28 MB |

`index.json`:

```json
{
  "attribution": "U.S. Geological Survey",
  "source": "USGS Historical Topographic Map Collection, 15-minute (1:62,500) quadrangles",
  "license": "Public domain (USGS)",
  "year": "1893-1903",
  "sheets": [{ "name": "Boston", "year": 1903, "url": "https://prd-tnm…", "west": -71.25, "south": 42.25, "east": -71.0, "north": 42.5 }],
  "extent": { "west": -71.25, "south": 42.15, "east": -70.9, "north": 42.5 },
  "levels": [{ "level": 0, "width": 1536, "height": 2079, "pxPerDeg": 4388.6 }],
  "images": [{ "href": "z0.jpg", "level": 0, "west": -71.25, "south": 42.15, "east": -70.9, "north": 42.5 }]
}
```

Every `images[].href` is relative to `data/oldmap/`. Each image's bounds are plain longitude and latitude, so a client places it with the same projection it uses for stations: an SVG `<image>` from (west, north) to (east, south) with `preserveAspectRatio="none"`. Tiles of one level share edges exactly.

The client should always draw level 0. On top of it, it should draw the lowest level whose `pxPerDeg` is at least the screen's pixels per degree of longitude times `devicePixelRatio`, and fetch only the tiles that overlap the view.

The service worker precaches `index.json` but none of the images; they are cached as they are viewed. The map fades the survey's edges into the paper, and its credit takes the years from `index.json`.
