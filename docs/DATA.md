# Data, fetching and storage

How Stand Clear gets MBTA data to players, and where everything is stored. The goal: one upstream request serves every player, the phone never downloads raw archives, and the free tiers stay comfortable as the player count grows.

## How the app gets its data

The public site carries **no MBTA key**. With `VITE_SERVER_URL` set (the repository variable `SERVER_URL`), every MBTA request goes through the Dispatcher: live trains and alerts from its shared `/live` snapshot, and everything else (the network, predictions, schedules) through its read-only `/mbta/*` pass-through, which adds the server's key and keeps answers for a few seconds (an hour for the network). There is no direct fallback for live trains: if the Dispatcher can't be reached, the app keeps retrying with back-off (10 s up to a minute), says plainly that it has no live data, and shows the timetable it already holds. Only a build without `VITE_SERVER_URL` (local development) talks to the MBTA directly, without a key.

| Data | Source | How often | Where it lives |
| --- | --- | --- | --- |
| Network and timetable: routes, stations, stop patterns, shapes, schedules | Static files built in CI (`cities.yml`: `static/data/cities/<city>/network.json` and `schedule.json`), fingerprinted in `data.json` at deploy | When the fingerprint the Dispatcher names changes (`network.svelte.ts`) | IndexedDB (`bx.network`) |
| Live vehicles, with each train's next predicted arrivals | Dispatcher `/live?v=3` | Just after each of the Dispatcher's looks (every 15 s by day, 2 min overnight), with `If-None-Match`; paused while the app is hidden | Memory |
| Alerts | Dispatcher `/alerts` | Only when the tag `/live` names changes (a few times an hour) | Memory |
| Station departures | `/mbta/predictions?filter[stop]=…` | On the station page, every 30 s while visible | Memory |
| How often each line runs, by hour (other cities, and Boston offline: counted from the timetable on the phone) | `/mbta/schedules?filter[stop]=…&filter[date]=…` | Once per station view | Memory |
| Game save | Local engine, and the Dispatcher when syncing | On the device: actions save at once; ticks batch to one write every 20 s and on hide. Pulled from the Dispatcher on the `/live` cycle, less often while nothing happens (see Sync protocol) | IndexedDB (`bx.game`; actions waiting in `bx.outbox`), D1 `saves` |
| Ticket book (stamps) | Local, merged across a company's devices | On check-in | localStorage (`bx.passport`), inside the D1 save |

Vehicles that haven't reported for 15 minutes are dropped, so trains that have finished for the night leave the board instead of sitting at their last stop.

## The Dispatcher (Cloudflare Worker + Durable Object + D1)

Code: `worker/`. Deployed by `.github/workflows/worker.yml`. The account is on Workers Paid; the Dispatcher runs on a **Durable Object alarm** (every `TICK_SECONDS`, 15 s by default) rather than a cron trigger, because an alarm can fire more often than once a minute and keeps hot state in the same object. A cron trigger every 5 minutes is only a watchdog that restarts the alarm loop if it ever stops. Between 2:30 and 4:45 am Boston time the alarm slows to every two minutes rather than stopping, so the snapshot never freezes with the night's last trains on it. Between ticks the alarm also comes every 7.5 s and does nothing (`AWAKE_MS`): Cloudflare drops an idle object from memory after 10 s, and a timer left waiting would hold it but is billed for every second. `/health`'s `since` says when the object was last loaded.

```
MBTA V3 API ──(vehicles and predictions every 15 s, alerts every 60 s)──> Dispatcher Durable Object
                                                │  in memory: latest vehicles and alerts, open trips, active players
                                                │  its own SQLite: network, snapshot (every 60 s), open-trip checkpoint (every 5 min)
                                                ├──> D1, one batch a tick: finished trips, saves that are due, last_seen
                                                ├──> shared game engine settle() for every player with cargo moving
                                                ├──> Web Push (VAPID, aes128gcm) when cargo runs late, is held or delivered, unless the app is open
                                                └──> GET /live and /alerts, packed once a snapshot, ETag and 304 ──> every client
```

- **Fan-out**: with `VITE_SERVER_URL` set, clients read `/live` instead of calling the MBTA (`src/lib/live.svelte.ts`, retrying with back-off after a failure; there is no direct fallback). MBTA traffic is about 9 requests a minute whatever the player count. Vehicles and alerts arrive already normalised to the app's `Vehicle`/`Alert` shapes with parent station ids, via the shared `src/lib/feed.ts`.
- **`/live` is cheap to serve and to fetch** (`worker/src/livebody.ts`, `src/lib/livewire.ts`, `src/lib/livepoll.ts`, `src/lib/cadence.ts`). The Dispatcher packs each city's answers once per snapshot, not per request, each with a strong ETag (a hash of its bytes); an `If-None-Match` naming it gets a 304. Each Worker isolate keeps a copy for up to 5 s but never past the Dispatcher's next look, and asks for the body only when its ETag is out of date. `/live?v=3` is the trains, the jobs on offer, ferries and the data fingerprint without the alerts; it names the alerts' tag (`alertsTag`) and when the Dispatcher looks next (`next`). The app asks just after `next` (3 s after, so the snapshot is ready; a few seconds more if it isn't yet), sending the ETag it holds, and fetches `GET /alerts` only when `alertsTag` differs from the tag it holds; if that fails it keeps the alerts it has and says how old they are. `/live?v=2` (and `/live` with no version) still answers the old shape with the alerts inside, for apps that haven't reloaded since; it carries an ETag too, so their browsers revalidate. Measured on 13 of staging's daytime snapshots a minute apart (21 Dec, about 300 vehicles and 75 alerts, brotli as Cloudflare sends it): the old shape was 19.5 KB a poll, 7.0 MB an hour at one poll every 10 s; now the trains are 13.4 KB a cycle (240 an hour) and the alerts 6.1 KB each time they change (4 times in the 12 minutes), 3.3 MB an hour, and 3.6 MB if the alerts changed every minute. By day most of the bytes are trains; at night (the audit's 9.9 KB snapshot, 70% of it alerts, and the server looking every two minutes) it falls from 3.6 MB to about 0.15 MB an hour (estimated).
- **Predictions**: alongside the vehicles, one V3 `/predictions` request for the network's subway, light rail, Commuter Rail and ferry routes (buses are left out), about 80 KB gzipped (1.1 MB of JSON, about 10 ms to parse) at the morning peak. The CDN's `TripUpdates.pb` was measured too: 320 KB gzipped for every route, buses included, and about 40 ms to decode, so V3 is the lighter. Each train carries its next three predicted stations within half an hour (`arrivals`) and the stations its trip skips (`skips`), only for the trip it is running now; cancelled stops are left out. A failed request keeps each train's last ones on the same trip. Platforms the network doesn't map (terminal and railroad tracks such as `Alewife-02` or `NEC-2287-03`) are looked up once with `/stops` and kept (`stopParents:boston`); until then a train whose next stop is one of them gets no arrivals. New York's trains get the same from the trip updates the Dispatcher already reads. In `/live` they add about 1.7 KB gzipped to Boston's snapshot (18 KB, +9%) and 4.8 KB to New York's (21 KB, +23%). The app uses them for where a train is in words, the Telegraph's estimates (`src/lib/game/predicted.ts`) and, through `skips`, holding cargo at a platform trains will run past; it makes no prediction requests of its own.
- **Which trains call where** (`misses`, `missesOf` in `src/lib/feed.ts`): the stations ahead on a train's line that its own list of stops leaves out, for New York's subway and railroads (their trip updates list every stop to the end of the trip) and the Commuter Rail (its predictions, as far as they go). Lines whose expresses and locals share a name and a destination can't be told apart otherwise. The engine loads no cargo on a train that misses either end of its leg (`carries` in `src/lib/game/engine/movement.ts`), and holds a lot once four in a row do with none that calls on its way (`MISSED_TO_HOLD`). An empty list means it calls everywhere; no list, that its stops aren't known, and it is trusted as before. Stops the network doesn't know leave the stretch around them unsaid, except the subway's four timing points, which aren't stations. Measured on two evening snapshots (24 Dec): rides accepted on subway trains that never call at the far end fell from 858 of 6,660 to none and on the railroads from 109 of 763 to none, with no ride lost on a train that does; 1.3 KB more gzipped in New York's `/live`.
- **New York's alerts** come from the MTA's GTFS-realtime subway alerts (`nycAlerts` in `src/lib/gtfsrt.ts`) and are put in the MBTA's terms so the game reads them the same way. The MTA's own alert type (its Mercury extension: "Delays", "Planned - Part Suspended", "Planned - Stops Skipped", "Planned - Reroute"...) decides; without one, the GTFS effect, then the header's words. Suspensions are `SUSPENSION` with the stopped stretch and its ends (marked by the MTA with the direction trains still arrive from, or named in the header; a line-only alert's stretch is found on the line's patterns); delays `DELAY` by how bad; stops skipped both ways `STOP_CLOSURE` at the skipped stations only; reroutes, and stops skipped or suspended one way only, `DETOUR`; express running local `DELAY`; notices `SERVICE_CHANGE`. Planned work counts from all its active periods: in force now, or upcoming within six hours. The buses' feed (`nycBusAlerts`) and the railroads' two (`camsys/lirr-alerts` and `camsys/mnr-alerts`, `nycRailAlerts`) are read with it, each keeping its last answer for half an hour if it fails (`alertFeeds` in `/health`). The railroads' headers are trusted over their types, which a storm leaves behind ("delayed between" under "Part Suspended"); substitute buses are `SHUTTLE`.
- **Alerts about particular trains** (`trains` on an alert: "the 10:49am train from Oyster Bay is operating 10-15 minutes late"): shown, but no trouble for their line: they close and block nothing, slow no estimate, colour no line and make no live job. The MBTA's are those naming at most three trips and nothing wider (a day of sailings called off names every trip as a suspension, which is the line's); the MTA's are told by their wording. Cargo aboard a named train, or waiting where it is the next to come, still counts as caught in trouble. Metro-North numbers trips in its alerts differently from its trains, so its aren't matched to cargo.
- **New York's buses** (`nycBuses` in `src/lib/gtfsrt.ts`): one read of the MTA's positions feed for every bus in the city (517 KB at the morning peak, 7 to 13 ms), beside the trains. Only the 24 routes on the network are kept. The feed names a bus's next stop and never says it has stopped, so a bus within 45 m of the kerb counts as stopped there, and one silent for 5 minutes is dropped. The feed also names a bus's next trip early: until that trip begins (its start is in the trip's number) the bus is shown bound for the start of its route. `data/cities/nyc/bus-stops.json` says which station each kerb stop is and which station comes next from the stops between. If the feed fails, the last buses stay for two minutes (Frozen feeds, below). Arrival predictions aren't read (about 4 MB at the peak). Bus alerts (`nycBusAlerts`) keep detours, delays and suspensions, not moved kerb stops. The MTA asks for a free Bus Time key, sent when the `MTA_BUS_KEY` secret is set; `GET /health` shows `nyc.buses`.
- **Frozen feeds** (`silent` in `/live` and `/health`): a feed can go on answering with old news, so an answer isn't taken as proof. New York's feeds say when they were made: one older than 90 seconds (`stillMoving` in `src/lib/gtfsrt.ts`) counts as failed, like one that didn't answer. (Alerts' feeds aren't judged: they change only when an alert does.) A failed feed's own trains stay for two minutes (`SILENT_MS`); after that they and their departures go, and its lines (`feedOfLine`) are listed as silent until it is back, a restart included. The MBTA's answer has no such time, so Boston is judged kind by kind (`silentLines` in `src/lib/feed.ts`): subway, light rail, Commuter Rail or buses with five or more out and no report from any of them in three minutes; not between 1 and 5 am. Boats go by their timetable instead. The Board, the line's page and the cards of cargo waiting for it say "No live data" for silent lines alone, a New York station lists the timetable for them, and the engine leaves their cargo as it was (docs/GAME.md). When every feed of a city stops, the city's snapshot ages as a whole, as before. Measured by day (24 Dec): New York's trains' feeds were 1 to 13 s old, the buses' 11 to 36 s, the boats' 1 to 5 s; Boston's newest report by kind was 2 to 17 s old.
- **One writer**: every player request goes through the single Durable Object, so saves never race the alarm.
- **Settlement**: the same pure `settle()` from `src/lib/game/engine.ts` runs on each alarm (see docs/GAME.md for the layout and what the server checks) for players with active shipments, in the Durable Object's memory. A company with cargo in both cities is settled on each city's own trains, and a city whose trains can't be read sits it out: its own clock (`GameState.ticks`) stays where it was, so its cargo is caught up from there. Anything besides the clock moves the company's revision, so open devices see it at their next pull.
- **Writes** (`worker/src/saving.ts`): the tick's D1 writes go in **one batch** (a few only past 100 statements): the saves that are due, `last_seen` where it is a quarter hour behind, and the trips recorded since the last batch. A save is due at once when something weighty changed: cash, a shipment taken or finished, a log entry worth a notification, and every move of a lot (boarding a train, leaving one, changing, being left behind) with its story beat, so a restart (a deploy) never turns a real trip into the dispatcher's estimate. Other progress (the margin, which train is in sight) waits for an 8-minute checkpoint, and a moved clock alone for 10 minutes; the engine's catch-up settles that again after a restart. Revisions never stand below the clock in seconds, so after a restart the next change still reads as newer than any revision a device was given. A save replaces only an older or equal revision in D1, so a tick's copy never undoes an action written meanwhile. Player actions are written at once, on their own; actions that change nothing (all repeats or refused) write nothing. `players.last_seen` follows device requests, at most every 15 minutes. Measured over a simulated day of three companies (`worker/test/measure.test.ts`, `MEASURE=1`): 206 rows written per hour of cargo moving before, about 18.5 now. A failed batch leaves the saves due and keeps the trips for the next tick.
- **Memory**: a company with no cargo moving and no device by for 10 minutes leaves the Durable Object's memory at the end of a tick (anything only memory had goes in that tick's batch first); past 1,000 companies, the least recently seen without cargo leave first. Cargo on its way never leaves. The next request reads the company back from D1 with nothing lost. The change key is a 53-bit hash, not a copy of the save as text.
- **Daily jobs** (`daily` in `worker/src/dispatcher.ts`): clearing old trips, clearing abandoned companies and copying the saves are each done once a service day and each keep their own record (`upkeep` in storage and `/health`). One that fails is tried again after 10 minutes, then 20, doubling up to 6 hours, until it is done; a second go at the copies carries on from what is already copied. The watch reports copies that have failed three times.
- **Stop events**: a station is recorded when a train is seen stopped there, or when it is first seen having left it if a poll missed the dwell (`worker/src/trips.ts`, unit-tested). A trip finishes when its vehicle starts a new trip or goes quiet for 10 minutes; then it is written to D1 as **one row**. Once a service day (Daily jobs, below) the Dispatcher deletes rows older than 30 days (`TRIPS_KEEP_DAYS`). `foldStats` turns them into each city's measured delays and pace, served by `GET /stats`, which the app's estimates and CI's `scripts/cities/measured-pace.ts` read.

### HTTP API

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `GET /live?v=3` | none | The packed live snapshot without the alerts (vehicles with their next predicted arrivals and skipped stops, live job offers, ferries, the data fingerprint, `alertsTag` and `next`). Strong `ETag`; `If-None-Match` gets a 304. `Cache-Control: max-age=5` |
| `GET /alerts` | none | The city's alerts, `{alerts}`, under the ETag `/live?v=3` names as `alertsTag`; 304 on `If-None-Match` |
| `GET /live?v=2`, `GET /live` | none | The old shape (format 2), alerts inside, for apps that haven't reloaded; ETag and 304 as above |
| `GET /departures` | none | New York departures built from the MTA's trip updates |
| `GET /stats` | none | A city's measured delays and pace, folded from the recorded trips |
| `GET /health` | none | Counters for monitoring |
| `GET /push/key` | none | VAPID public key for `pushManager.subscribe` |
| `POST /players` | none (10 an hour per IP) | Creates `{id, secret}`; only the SHA-256 of the secret is stored |
| `GET /save`, `PUT /save` | `Bearer id.secret` | Whole save; `PUT` takes `{state, stamps, baseRev}` and answers 409 with the server copy if `baseRev` is stale |
| `POST /events` | `Bearer id.secret` | `{events, stamps}`: `accept`, `buy`, `reroute` applied server-side; returns `{rev, state, errors}` |
| `POST /push/subscribe`, `DELETE /push/subscribe` | `Bearer id.secret` | Register or remove this device for notifications |
| `POST /push/test` | `Bearer id.secret` | Send a test notification to this company's devices (one every 10 s) |
| `GET /mbta/<path>` | none | Read-only MBTA pass-through for an allowlist of paths (vehicles, alerts, predictions, schedules, routes, route_patterns, stops, trips, shapes, lines, facilities); adds the server key, caches 8 s for live feeds, 5 min for schedules, 1 h for the network |
| `GET /account` | `Bearer id.secret` | `{passkeys, devices}` for this company |
| `DELETE /account` | `Bearer id.secret` | Deletes the company and everything kept for it (see Deleting and signing out) |
| `POST /devices/sign-out` | `Bearer id.secret` | `{endpoint, passkeys}`: signs every other device out; `endpoint` is this device's push address, kept; `passkeys: true` removes the saved passkeys too |
| `POST /passkeys/register/options`, `POST /passkeys/register/verify` | `Bearer id.secret` | Save a passkey for this company (WebAuthn; the relying party is the page's own host) |
| `POST /passkeys/login/options`, `POST /passkeys/login/verify` | none | Sign a new device in with a passkey; returns that device's own `{id, secret}` |
| `POST /link`, `POST /link/redeem` | `Bearer id.secret` / none (20 tries an hour per IP) | A one-time, ten-minute code (8 unambiguous characters) that joins another device to the company |

Two per-address limits apply besides the pass-through's (`worker/src/limits.ts`, `ratelimits` in `worker/wrangler.jsonc`): 600 requests a minute for a company's ordinary requests, and 30 a minute for signing up, in and out, codes, test notifications and deleting. `/live`, `/alerts` and `/push/key` count against neither. Past a limit the answer is 429.

A key that no longer works for good gets a `code` with its error: 410 `deleted` or 401 `signed-out`. The device then clears its own copy (`leaveCompany` in `src/lib/sync.svelte.ts`). A 401 `Unknown player` (a company cleared after long disuse) is different: the device puts its copy up again as a new company.

CORS allows `ALLOWED_ORIGINS`: in production only the site itself (standclear.org and its workers.dev address). Local builds and the CI browser audit use the **staging Dispatcher** (`boston-express-staging`, `env.staging` in `worker/wrangler.jsonc`, deployed from every branch but main by `worker-staging.yml`), with its own Durable Object and D1 database, so test companies never reach production.

### D1 schema

Applied from `worker/schema.sql` (database `boston-express`). Compared with the plan below, `saves` also has an `active` flag with a partial index, so the alarm loads only players with cargo moving, and the blob stores `{state, stamps}` so the server applies the same passport bonus as the device.

```sql
-- One row per player. No email or name required; a device-held secret proves ownership.
CREATE TABLE players (
  id          TEXT PRIMARY KEY,          -- random 128-bit id
  secret_hash TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL           -- a device's last request, written at most every 15 minutes
);

-- The whole game state as one compressed blob, with a revision for optimistic concurrency.
CREATE TABLE saves (
  player_id  TEXT PRIMARY KEY REFERENCES players(id),
  rev        INTEGER NOT NULL,           -- counts up, never below the clock in seconds; only a newer or equal one replaces it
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

-- A copy of each company's save a day it changed, so one company can be put back without rolling back everyone
-- (src/keep.ts): a week's worth, and always the latest.
CREATE TABLE save_backups (
  player_id  TEXT NOT NULL REFERENCES players(id),
  day        TEXT NOT NULL,                -- the service day the copy was made
  rev        INTEGER NOT NULL,
  engine     INTEGER NOT NULL,
  state      BLOB NOT NULL,
  saved_at   INTEGER NOT NULL,             -- the save's updated_at
  PRIMARY KEY (player_id, day)
);

-- Companies their players deleted: only a hash of the random id, so the company's other devices are told it is
-- gone instead of putting their own copy up again. Cleared after DELETED_KEEP_MS (src/keep.ts).
CREATE TABLE deleted (
  hash TEXT PRIMARY KEY,                   -- SHA-256 of the player id, hex
  at   INTEGER NOT NULL
) WITHOUT ROWID;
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
| Saves: ~20 actions a player, plus about 18.5 rows an hour while its cargo moves (3 hours a day assumed) | ~38,000 |
| Day results (reserved; not written yet) | 0 |
| Alarm (`setAlarm` every 15 s) and Durable Object checkpoints | ~7,500 |
| **Total** | **~82,500** |

At this size that is roughly 2.5 million writes a month, about 5% of the included 50 million. (Before the writes were batched and checkpointed, saves were about 200 rows an hour while cargo moved, some 300,000 a day at this size.) See `audit/03-backend.md` section 6 for costs at larger scales; saves written while cargo moves dominate beyond a few thousand players.

### Accounts across devices

A company is still created anonymously on its first device. Passkeys and link codes only let more devices join it (`worker/src/accounts.ts`, tested against a software authenticator). Each joined device gets its own secret in the `sessions` table, so signing in elsewhere never logs another device out. Passkeys live in the `passkeys` table (credential id, COSE public key, counter, whether the passkey is synced by a password manager). Challenges and link codes are kept for minutes in the Durable Object's own storage and can be used once. The relying party is the page's host, so passkeys are tied to `standclear.org`; moving to another domain would need everyone to add a passkey again.

### Deleting and signing out

Both are in Settings; the server's side is `worker/src/keep.ts`.

- **Delete everything** removes the company's rows from every table that has them (`companyRows`; a test checks the list against `schema.sql`), its codes and what is in memory, then clears the device. A row in `deleted` keeps the SHA-256 of the random id for 400 days, so the company's other devices are told and clear themselves instead of uploading it again. A save already on its way to D1 writes nothing once the player's row is gone.
- **Sign out the other devices** makes the asking device's key the company's only one, and removes the others' push addresses and any unused codes. Passkeys go only if ticked.
- D1's own history (Time Travel) still holds deleted rows for 30 days, and request logs last up to 7. The app's privacy page (`src/routes/privacy`) says so: keep it true when any of this changes.

### Daily copies

Once a service day the Dispatcher copies each save that changed since its last copy into `save_backups` (`backUpSaves`), keeping a week and always a company's latest. When a save can't be read, the newest copy that can takes its place as a newer revision, and `/health` counts it (`players.restored`). To put one company back by hand, with the Dispatcher's copy of it out of memory (no device by for 10 minutes):

```sql
SELECT day, rev, saved_at FROM save_backups WHERE player_id = '<id>' ORDER BY day DESC;
UPDATE saves SET state = (SELECT state FROM save_backups WHERE player_id = '<id>' AND day = '<day>'),
  rev = rev + 1, updated_at = unixepoch() * 1000 WHERE player_id = '<id>';
```

D1 Time Travel puts the whole database back to a minute in the last 30 days: for everyone at once, so only for a disaster.

### Ticket book dates

A stamp keeps the day, never the time (`dayOnly` in `src/lib/book.ts`): dates are cut on the device, again on the server, and when an old save or book is read. The first daily sweep after this shipped also cut them in saves nobody had opened (`dateSaves`).

### Security headers

`scripts/headers.mjs` writes `build/_headers` after each build; Cloudflare sends them with the site. The content policy allows only the app's own scripts (inline ones by hash), Cloudflare's visitor counter (Web Analytics, which Cloudflare adds to each page as it serves it) and the hosts it lists, so **a new outside host, or an inline `on…=` handler, needs a change there**. `vite preview` ignores the file: to try a build with its headers, run `npx wrangler dev --port 5173` at the top of the repo.

Push addresses must belong to a real push service (`pushEndpointOk` in `worker/src/push.ts`), at most ten a company.

### Sync protocol

Sync is on by default wherever a Dispatcher is set; a player can turn it off for a device in Settings ("Runs while the app is closed"), which turns its notifications off too; turned on again, the server's copy replaces whatever was played meanwhile. Code: `src/lib/sync.svelte.ts`.

1. First time: the device creates a player and uploads its company (`PUT /save` with `baseRev: null`). If the server already has one (another device), the device adopts the server copy.
2. The server copy is authoritative. Player actions (taking a job, buying, rerouting, chartering, rules, mail routes, branch offices) still apply instantly on the device and are also sent as `POST /events`; the device adopts the state the server returns.
3. On open, on returning to the app, and then on the `/live` cycle while it is open, the device pulls `GET /save?since=` and adopts it if the revision changed, which brings in everything the Dispatcher settled while the phone was locked. The pull rides on each look at `/live`, so the radio wakes once for both (`src/lib/cadence.ts`). While cargo moves and the app is in view, it pulls every cycle however long the player only watches, so no delivery is shown late; otherwise it backs off while nothing happens (every cycle for two minutes, then every minute, then every two) and comes straight back on an action, a touch, a change from the server or the app coming into view. Hidden, it doesn't pull.
4. The device doesn't tick a server-run company itself: it shows the server's copy, with its own waiting actions laid on top.
   Several tabs or windows on one device share one queue of waiting actions (`src/lib/outbox.ts`, IndexedDB `bx.outbox`): an action gets its number in the same transaction that queues it, any open tab sends what is waiting, and the server skips a number it has seen. Signing up and the first upload take a lock (`src/lib/alone.ts`), so two tabs found one company. A tab whose company another tab has left or swapped sends nothing more and opens afresh. Played on the device alone, each tab takes the copy another saved (`bx.saved` says which write that was).
5. The ticket book travels with the company: every save and event carries the device's stamps, the server keeps the union, and devices merge what comes back, so a stamp collected on one phone appears on the others.
6. **Notifications**: the Dispatcher sends a Web Push for news worth one (`NOTIFY_CODES`) only when none of the company's devices has pulled or sent an action in the last 30 s; when one has, the app is open and its log shows the news already. Settings' test notification is always sent. One VAPID token is kept per push service and reused until an hour before its 12-hour expiry.

## Checks and releases

| When | Workflow | What it does |
|---|---|---|
| Any push | `tests.yml` | Types, the app's tests, the server's tests, and every line's map in both cities |
| Push to main, or new nightly data | `deploy.yml`, `worker.yml` | Run `tests.yml` first; nothing is deployed unless it passes |
| After a deploy | `live.yml` | Opens the live site in a browser: Board, alerts, Almanac, Office, a change of city |
| Nightly | `cities.yml`, `data.yml` | Rebuild the networks, timetables and Almanac. Before committing: `scripts/audit/data.ts` compares each city with the night before, then the maps check and every test run on the new files |
| Every little while, and after each of the above | `watch.yml` | `scripts/audit/watch.ts`: is the site up, the server moving, both cities' trains arriving, companies being saved, the timetables in date, the last runs passing? |

**When a night's build is refused** (an operator gone, a quarter of its lines, a third of a large system's trips, more than 3% of the stations, no real trains for today), last night's files stay up and the run fails. If the change is real, run `cities.yml` by hand with *accept* ticked.

**When something is wrong with the live game**, the watch opens one issue labelled `live-watch`, comments when what is wrong changes, and closes it when all is well. A problem must show twice, a minute apart. GitHub starts scheduled runs late, sometimes by hours, so the watch also follows every deploy and nightly job.

**A feed that ends** before the agency's next one is out goes on as in its last weeks: each day after its end is read from the latest same day of the week that wasn't a holiday (`standIn` in `scripts/cities/schedule.ts`). New York's six bus feeds list one season at a time, and the autumn's ended on 2 January with nothing after it. The check before publishing lets that go on for two weeks, then refuses ("its timetable has run out").

**Holidays** are kept city by city, under the name of the city's time zone (`schedule.ts`): New York runs a Saturday timetable on Martin Luther King Day when Boston's subway doesn't.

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
| US Census TIGER/Line county water areas (`scripts/etl/nyc_water.py`, run by hand) | New York's harbor, rivers, Sound and ocean: `data/cities/nyc/water.json` |
| MTA bus GTFS, six files (the five boroughs' and MTA Bus Company's) | New York's bus routes, their terminals, `bus-stops.json` and their timetable, built daily by `scripts/cities/nyc-buses.ts`. A stop belongs to a station within 180 m (300 m at a route's end); the 27 ends no train reaches are a fixed list in the script, so their ids never change |
| MTA elevator and escalator lists (`nyct_ene.json`, `nyct_ene_equipments.json`, no key) | New York's elevators out, read by the Dispatcher every 5 minutes; one with another beside it stops nothing |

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

### New York's almanac

`scripts/etl/nyc_history.py` runs in the same nightly job, from the MTA's datasets on [data.ny.gov](https://data.ny.gov) (listed at the top of the script). Each part is fetched on its own: one that can't be had leaves last night's file in place. Two of them rank what riders put up with:

| Source | Used for |
| --- | --- |
| `r7qk-6tcy` Customer Journey-Focused Metrics (line, month) | `waits.json`: minutes on the platform beyond the timetable ("additional platform time"), peak and off-peak together by riders |
| `s666-h6b7` Wait Assessment (line, month, kind of day) | `waits.json`: share of gaps between trains no more than a quarter longer than the timetable's |
| `rc78-7x78` Elevator and Escalator Availability (machine, month) | `elevators.json`: hours out of service and outages. The MTA leaves time shut for rebuilding out of its availability, so it is kept apart in `works`. Elevators run by others (numbers ending in X) report no outages even when shut |
| `nyct_ene_equipments.json` (no key) | `elevators.json`: the station each elevator serves and what it joins |

| File, under `data/cities/nyc/history/` | Contents |
| --- | --- |
| `waits.json` | Per line, the last 13 months: `[month, extra minutes, share of gaps close to plan]` (about 8 KB) |
| `elevators.json` | The 25 elevators out longest over 12 months and the 25 out longest in the latest month: hours out, hours being rebuilt and outages, month by month (about 8 KB) |

The elevator records are for the subway; the railroads publish theirs only by branch, so they aren't ranked.

The Plan part needs no file of its own. Trips are worked out on the phone (`src/lib/almanac/trip.ts`) from the city's timetable with the game's route search, for each hour of a service day: the typical trip, one with every change lucky and one with every change just missed. The spacing between trains comes from the Dispatcher's `GET /departures`, or the timetable when that can't be reached.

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

Every `images[].href` is relative to `data/oldmap/`. Each image's bounds are plain longitude and latitude, so a client places it with the same projection it uses for stations: from (west, north) to (east, south), whatever its proportions. Tiles of one level share edges exactly. The app tones each sheet to the paper once (`src/lib/oldmap.ts`) and copies it to two canvases under the lines: the whole survey, small, and the part in view, sharp. While the map moves, both are only shifted and stretched, and the lines are drawn anew over them, so they keep their width (`look()` in `RailMap.svelte`).

The client should always draw level 0. On top of it, it should draw the lowest level whose `pxPerDeg` is at least the screen's pixels per degree of longitude times `devicePixelRatio`, and fetch only the tiles that overlap the view.

The service worker precaches `index.json` but none of the images; they are cached as they are viewed. The map fades the survey's edges into the paper, and its credit takes the years from `index.json`.
