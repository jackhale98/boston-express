# Data, fetching and storage

How Boston Express Co. gets MBTA data to players, and where everything is stored. The goal: one upstream request serves every player, the phone never downloads raw archives, and the free tiers stay comfortable as the player count grows.

## Today: static demo (GitHub Pages only)

| Data | Source | How often | Where it lives |
| --- | --- | --- | --- |
| Network: routes, stations, canonical stop patterns, shapes | V3 API `/routes` + one `/route_patterns` call with stops and shapes included | Once a day per device | IndexedDB (`bx.network`), shapes thinned ~5x |
| Live vehicles (with trip headsign) | `/vehicles?filter[route_type]=0,1,2&include=trip` with sparse fields | Every 10 s with a key, 15 s without; paused while the app is hidden | Memory |
| Alerts, including elevator closures | `/alerts?filter[activity]=ALL&filter[datetime]=NOW` | Every 60 s, paused while hidden | Memory |
| Station departures | `/predictions?filter[stop]=…` | On the station page, every 30 s while visible | Memory |
| Scheduled service by hour | `/schedules?filter[stop]=…&filter[date]=…` | Once per station view | Memory |
| Game save | Local engine | Actions save at once; ticks batch to one write every 20 s and on hide | IndexedDB (`bx.game`) |
| Passport stamps | Local | On check-in | localStorage (`bx.passport`) |

Request budget per open app: about 5 to 7 requests a minute, under the MBTA's 20/min keyless limit. Identical in-flight requests are shared, the key goes in the query string to avoid CORS preflights, and `cache: 'no-cache'` lets the browser revalidate with `If-Modified-Since` (304s don't count against the limit).

Limit: with a shared key, every player's browser still calls the MBTA. At ~7 requests a minute each, the 1,000/min key limit is reached around 140 simultaneous players. That is fine for a demo and is the reason the server below exists.

## The Dispatcher (Cloudflare Worker + Durable Object + D1)

Code: `worker/`. Deployed by `.github/workflows/worker.yml`. The account is on Workers Paid; the Dispatcher runs on a **Durable Object alarm** (every `TICK_SECONDS`, 15 s by default) rather than a cron trigger, because an alarm can fire more often than once a minute and keeps hot state in the same object. A cron trigger every 5 minutes is only a watchdog that restarts the alarm loop if it ever stops. Between 1:30 and 4:45 am Boston time, when no trains run, the alarm sleeps.

```
MBTA V3 API ──(vehicles every 15 s, alerts every 60 s, network daily)──> Dispatcher Durable Object
                                                │  in memory: latest vehicles and alerts, open trips, active players
                                                │  its own SQLite: network, snapshot (every 60 s), open-trip checkpoint (every 5 min)
                                                ├──> D1: finished trips, saves, push devices (cold, queryable)
                                                ├──> shared game engine settle() for every player with cargo moving
                                                ├──> Web Push (VAPID, aes128gcm) when cargo is held or delivered
                                                └──> GET /live snapshot (5 s cache) ──> every client
```

- **Fan-out**: with `VITE_SERVER_URL` set, clients read `/live` instead of calling the MBTA (`src/lib/live.svelte.ts`, falling back to direct MBTA polling for 5 minutes after a failure). MBTA traffic is about 5 requests a minute whatever the player count. Vehicles and alerts arrive already normalised to the app's `Vehicle`/`Alert` shapes with parent station ids, via the shared `src/lib/feed.ts`.
- **One writer**: every player request goes through the single Durable Object, so saves never race the alarm.
- **Settlement**: the same pure `settle()` from `src/lib/game/engine.ts` runs on each alarm for players with active shipments. A save is written to D1 only when something besides the clock changed (or every 10 minutes).
- **Stop events**: a station is recorded when a train is seen stopped there, or when it is first seen having left it if a poll missed the dwell (`worker/src/trips.ts`, unit-tested). A trip finishes when its vehicle starts a new trip or goes quiet for 10 minutes; then it is written to D1 as **one row**.

### HTTP API

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `GET /live` | none | `{at, alertsAt, vehicles, alerts}`, `Cache-Control: max-age=5` |
| `GET /health` | none | Counters for monitoring |
| `GET /push/key` | none | VAPID public key for `pushManager.subscribe` |
| `POST /players` | none (10 an hour per IP) | Creates `{id, secret}`; only the SHA-256 of the secret is stored |
| `GET /save`, `PUT /save` | `Bearer id.secret` | Whole save; `PUT` takes `{state, stamps, baseRev}` and answers 409 with the server copy if `baseRev` is stale |
| `POST /events` | `Bearer id.secret` | `{events, stamps}`: `accept`, `buy`, `reroute` applied server-side; returns `{rev, state, errors}` |
| `POST /push/subscribe`, `DELETE /push/subscribe` | `Bearer id.secret` | Register or remove this device for notifications |

CORS allows `ALLOWED_ORIGINS` (the Pages site and local dev).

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
  state      BLOB NOT NULL,              -- gzip(JSON), typically 2 to 10 KB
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

-- Finished trips, one row each, kept for a rolling 60 days (history beyond that comes from LAMP).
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

-- Leaderboard hook: one comparable result per player per seeded daily board.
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
| Finished trips (~4,000) plus their index | ~8,000 |
| Saves (~20 actions a player, batched) | ~10,000 |
| Day results (one a player) plus index | ~1,000 |
| Alarm (`setAlarm` every 15 s) and Durable Object checkpoints | ~7,500 |
| **Total** | **~26,500** |

At this size that is roughly 800,000 writes a month, under 2% of the included 50 million.

### Sync protocol

Sync is opt-in from Settings ("Keep my company running while the app is closed"), which also turns on notifications. Code: `src/lib/sync.svelte.ts`.

1. First time: the device creates a player and uploads its company (`PUT /save` with `baseRev: null`). If the server already has one (another device), the device adopts the server copy.
2. The server copy is authoritative. Player actions (`accept`, `buy`, `reroute`) still apply instantly on the device and are also sent as `POST /events`; the device adopts the state the server returns.
3. On open, on returning to the app, and every minute, the device pulls `GET /save` and adopts it if the revision changed, which brings in everything the Dispatcher settled while the phone was locked.
4. The device keeps ticking locally for a responsive screen; the next pull replaces that with the server's result.
