# Audit 03: Backend, data sources and phone to server interaction

Scope: the Dispatcher Worker and Durable Object (`worker/`), D1, the client data layer (`src/lib/*`), the service worker, the ETL and city builders (`scripts/etl`, `scripts/cities`), the static data, and the GitHub workflows. This was a read-only audit on 2026-12-19, around 06:30 UTC (1:30 am in Boston, so the live numbers are night-time numbers). I sent a handful of requests to live endpoints and ran only SELECT and EXPLAIN queries on D1. The report contains no personal data.

---

## 1. Executive summary

The design is sound and unusually careful for a hobby project. One upstream poller serves every player. The shared engine (`settle()`) runs on the server, with numbered, idempotent player events and server-side checks. A data fingerprint (`data.json`) keeps the app and the server on the same network and timetable files. Polling stops while the app is hidden, and nothing pushes unless something happened. The deployed Worker is byte-identical to the repo, and the D1 schema matches `worker/schema.sql`. The weak points are coupling, write amplification, and per-phone polling volume. They are small now (about 3 real players plus about 100 CI-created companies) but they set the ceiling.

**Top issues by risk**

| # | Severity | Issue | Why it matters |
|---|---|---|---|
| 1 | **High** | The public `/mbta/*` pass-through is an open proxy using the **same MBTA key** as the Dispatcher's own vehicle feed. It has no rate limit, and its cache can be bypassed with arbitrary query params. Its Cache API layer does nothing on `workers.dev`. | Anyone, or ordinary growth in station-page traffic, can use up the key's quota (default 1,000 requests a minute). The Dispatcher's `/vehicles` call then gets 429s, which aborts the whole tick (issue 2). Live trains, settlement, NYC and pushes all stop. |
| 2 | **High** | The tick is all-or-nothing. `alarm()` runs Boston refresh, then NYC, then settlement, then sweeps, then stats, in one `try`. If the Boston fetch throws, everything after it is skipped (`dispatcher.ts:241-254`). Push sends and proxy fetches have **no timeout** (`push.ts:110`, `index.ts:73`). | One slow or failed dependency freezes every subsystem. A hung push endpoint stalls the tick indefinitely. |
| 3 | **High (at scale)** | Write amplification. A save is rewritten whenever *anything* but `lastTick` changes, which is nearly every tick while cargo moves (`dispatcher.ts:940`). Each write is two D1 rows (save plus `players.last_seen`) and bumps `rev`. Writes are awaited **serially per player** inside the tick. | Measured: the one long-running company is at rev 2,731 after 48 h. At roughly 1,000 concurrently active players, serial D1 latency alone exceeds the 15 s tick. At 10k DAU it costs about $60 a month in D1 writes, and every `rev` bump makes every open device download the whole save. |
| 4 | **High (at scale)** | Unbounded in-memory player cache. Every player who calls `GET /save` stays in `this.players` until the Durable Object restarts (`dispatcher.ts:137, 683, 700`). There is no eviction. | DO memory is 128 MB. A few thousand distinct players between deploys is enough to crash or reset the object. |
| 5 | **Medium** | Phone data use and battery. `/live` is polled every **10 s**, but the server only refreshes every **15 s**. There is no ETag or 304, so every poll is a full download. Alerts are about 70% of the payload and change about once a minute. The `/save` pull runs on a separate 15 s timer. | Measured at night: 9.9 KB brotli per `/live`, which is **3.6 MB/h**. Estimated daytime: **10 to 15 MB/h** with the app open. Two unaligned timers keep the cellular radio permanently awake. |
| 6 | **Medium** | No server-side use of predictions. The game and station pages rely on vehicle positions plus static timetables. ETAs come from per-phone `/mbta/predictions` calls (one per riding lot every 30 s for Telegraph players, plus station pages every 30 s). | This misses the single most useful live signal for "real choices" and for a trip-planning app, and it multiplies upstream calls per phone. The MBTA's free CDN `TripUpdates.pb` (no key, no rate limit, ETag) would serve everyone from one fetch. |
| 7 | **Medium** | Stamp and book payloads are merged without validation or size caps (`dispatcher.ts:717-721`, `book.ts:11`). | A client can grow its save, and the DO's memory, without limit using fake station ids. Stamps also add a 10% pay bonus. |
| 8 | **Medium** | CI writes to production. `.env.production` points every build at the live Dispatcher, and production CORS allows `localhost:4173`. The Playwright audit (`audit.yml`) therefore creates real companies: **103 of 106 players** were created in bursts within the last ~10 h. | This pollutes D1 and the stats, and uses up the global signup brake (300 an hour), which is shared with real users. |
| 9 | **Medium** | Privacy. There is no privacy policy and no way to delete a server account. Sessions never expire and cannot be revoked. Companies with a passkey are kept forever. The ticket book uploads station plus timestamp plus train for up to 20 visits per station, which is a coarse location history. | Expected hygiene for an installable app that stores identifiers and location-derived data. |
| 10 | **Low/Med** | Docs have drifted from the code in a dozen places (section 9). There are only 16 worker tests, and none cover the Durable Object, routing, sync conflicts or the proxy. | Future changes are made against wrong assumptions. |

**What to do first** (all S effort): put a timeout and an isolated try/catch around each tick stage and each push. Give the proxy its own key or a rate limit and a query-param allowlist. Batch the tick's D1 writes and stop rewriting `last_seen`. Evict idle players from memory. Align `/live` polling to the 15 s tick, add an ETag, and split out alerts. Point the CI audit at a non-production server.

---

## 2. Architecture as built

```mermaid
flowchart LR
  subgraph Sources
    V3[MBTA V3 API<br/>vehicles, alerts, schedules,<br/>routes/lines (server key)]
    GTFS[cdn.mbta.com/MBTA_GTFS.zip]
    LAMP[performancedata.mbta.com LAMP<br/>subway OTP parquet, alerts]
    HUB[MBTA open data hub (ArcGIS)<br/>bus, CR, ferry reliability]
    MTA[MTA GTFS / GTFS-RT feeds<br/>NYC, keyless]
    OSM[Overpass / OSM water]
  end
  subgraph CI[GitHub Actions]
    CITIES[cities.yml daily 07:43Z<br/>network.json + schedule.json]
    DATA[data.yml daily 09:17Z<br/>history/*.json, reliability.gen.ts]
    DEPLOY[deploy.yml<br/>data.json fingerprints]
  end
  subgraph CF[Cloudflare]
    SITE[stand-clear Worker<br/>static assets, standclear.org]
    W[boston-express Worker<br/>workers.dev: CORS, /live cache 5s/isolate,<br/>/mbta proxy]
    DO[(Dispatcher DO, single instance 'main'<br/>alarm every 15s: vehicles, alerts/60s,<br/>NYC feeds/30s, settle(), push<br/>SQLite: kv snapshot/60s, trips ckpt/5min, pending)]
    D1[(D1: players, saves blob,<br/>devices, sessions, passkeys,<br/>trips 30d, day_results unused)]
    PUSH[Web Push services]
  end
  subgraph Phone[Phone PWA]
    SW[service worker<br/>precache ~6.4 MB raw]
    APP[app: /live every 10s, /save pull 15s,<br/>station preds+sched 30s,<br/>Telegraph preds per lot 30s]
    IDB[(IndexedDB: network, save, outbox)]
  end
  V3 --> DO
  MTA --> DO
  GTFS --> CITIES
  V3 --> CITIES
  LAMP --> DATA
  HUB --> DATA
  OSM --> DATA
  CITIES --> DEPLOY --> SITE
  DATA --> DEPLOY
  SITE -- data.json / network / schedule every 5 min --> DO
  DO <--> D1
  DO --> PUSH --> SW
  W <--> DO
  W -- /mbta/* passthrough, same key --> V3
  APP <--> W
  APP <-- static, ETag --> SITE
  APP <--> IDB
```

Measured upstream cadence: Boston `/vehicles` every 15 s (every 120 s from 2:30 to 4:45 am), `/alerts` every 55 to 60 s, ferry `/schedules` once per service day, shuttle `/routes`, `/lines` and `/schedules` every 15 min per suspended route (at most 8). NYC: 8 subway feeds, 2 railroad feeds and alerts every 30 to 60 s. Site `data.json` every 5 min. That is roughly **5 to 6 MBTA requests a minute**, flat, as `docs/DATA.md` intends. The proxy traffic is on top of this and grows with users.

---

## 3. Measured numbers

### Live endpoints (night, 83 Boston vehicles, 72 alerts)

| Request | Raw | Transfer | Headers / notes |
|---|---|---|---|
| `GET /live?v=2` | 50,229 B | **9,850 B br** (9,921 B with gzip offered) | `cache-control: public, max-age=5`, **no ETag or Last-Modified**, `vary: origin` |
| of which `vs` (vehicles) | 14.0 KB | about 3.5 KB gz | about 169 B per vehicle packed |
| of which `alerts` | **34.8 KB** | about 5.7 KB gz | 45 of 72 are facility alerts (escalators, elevators, parking) |
| `offers`, `ferries`, `data` | 1.3 KB | <0.6 KB | |
| `GET /stats` | 38.3 KB | 6.4 KB br | max-age 3600; the client refetches every 6 h |
| `GET /health` | 1.7 KB | | public; exposes push counters, internal samples and the build |
| `GET /push/key` | | 93 B | |
| Site `network.json` (Boston) | 493 KB | 99 KB br | ETag, `max-age=0, must-revalidate`; requested as `?v=<hash>` |
| Site `schedule.json` (Boston) | 404 KB | 80 KB br | same |
| Site `/` shell | | 2.5 KB | |
| MBTA `/vehicles` (app's filter, 54 routes) | 83 KB | 6.9 KB zstd | Supports **If-Modified-Since giving 304** (verified) |
| MBTA `/alerts` (app's params) | 316 KB | 21 KB zstd | 94 alerts, all modes; parsed every minute |
| CDN `VehiclePositions.pb` | | 6.8 KB gz | ETag and Last-Modified, no key and no rate limit |
| CDN `Alerts.pb` | 221 KB | 71 KB gz | ETag |
| CDN `TripUpdates.pb`, `*_enhanced.json` | | (HEAD shows chunked) | ETag present |

`/health` at audit time: `lastError: ""`, alarm exactly 15 s after `lastRun`, 102 open trips, 2 active players, push 4 sent and 0 failed, `swept: null` and `network: 0` (both reset by the frequent redeploys; see F-12).

### D1 (aggregates only)

| Table | Rows | Notes |
|---|---|---|
| players | 106 (111 by the end of the audit) | 103 created ~3 to 10 h ago in bursts of 10 to 20 within a few minutes, matching CI audit runs (F-9). 105 "tried under a day". |
| saves | 106 | gzip blob: **avg 713 B, max 19,384 B**, total 75 KB. Max `rev` 2,731 (the one long-running company, 48 h old, so about 57 writes an hour on average). Engine versions 3 to 10 present. |
| saves active=1 | 1 | |
| devices (push) | 3 | 2 players |
| sessions / passkeys | 3 / 2 | both passkeys synced |
| trips | 34,187 | 12-17: 15,707; 12-18: **18,478/day** (NYC 9,758, bus 5,114, subway 2,787, CR 554, ferry 268). Avg `stops` JSON 371 B. `docs/DATA.md` assumes about 4,000/day. |
| day_results | 0 | **Never written by any code**: dead table and index. |
| DB file size | 22.8 MB | 2 days of trips. At 30-day retention expect about 200 MB (fine against 10 GB). |

Query cost check: `SELECT DISTINCT service_day FROM trips WHERE service_day < ?` (run every 10 min by `foldStats`, `dispatcher.ts:464`) read **34,227 rows** and took 26 ms with 2 days stored. At 30 days that is about 555k rows per call, about 80M rows a day and **about 2.4B rows a month**. That is inside the 25B included, but it is a full key scan to find three dates. `trips_route_day` is used by **no query** (every query filters on `service_day` first, which is the primary key), so it costs an extra row write per trip (about 18.5k a day) for nothing.

### Deployed versus repo

- The `boston-express` bundle's source map was compared file by file with `worker/` and `src/lib/*`: **42 of 42 first-party sources are identical**. No drift. `/health` build is `43a470a`; HEAD `1e880bd` is UI-only.
- The live D1 `sqlite_master` matches `worker/schema.sql` exactly. Only the schema comment "rolling 60 days" disagrees with the code (`TRIPS_KEEP_DAYS = 30`).
- About 19 Dispatcher deploys on 2026-12-18 alone (git log on worker-affecting paths). Each deploy restarts the DO.
- No KV namespaces. R2 is not enabled on the account.

---

## 4. Findings

### 4.1 MBTA data usage

**F-1 (High): the proxy shares the Dispatcher's key and is unbounded.** `index.ts:52-81`
- Paths are allowlisted, but **query params are not**. `page[limit]`, `include` and arbitrary junk params all reach the MBTA, and every distinct string misses the cache.
- The cache layers are a per-isolate `Map` (max 300 entries) plus `caches.default`. Cloudflare's docs confirm that **Cache API operations have no effect on `*.workers.dev`**, so the `cache.match`/`cache.put` code is dead in production and hit rates depend on the isolate.
- Upstream fetch at `index.ts:73` has no timeout.
- The station page's schedule key contains `filter[min_time]=serviceClock(now-60s)` (`station/[id]/+page.svelte:105`), so the key **changes every minute** and the 300 s schedule TTL never helps. Schedules are refetched with predictions every 30 s (`:188`), although they do not change in 30 s.
- Telegraph players send one `/predictions?filter[trip]&filter[stop]` per riding lot every 30 s (`store.svelte.ts:317`).
- Because `mbtaGet('/vehicles')` uses the same key (`dispatcher.ts:288`), proxy exhaustion takes down the live feed. A keyed V3 account defaults to about 1,000 requests a minute. By rough estimate, about 1,000 users on station pages at the same time reach that limit.

**F-2 (Medium): no predictions or TripUpdates on the server.** Settlement and offers use vehicle positions plus the static `schedule.json` (21-day GTFS window) and measured pace from `/stats`. That is clever, but the MBTA's own per-trip ETAs (V3 `/predictions` or GTFS-RT TripUpdates) are the best live estimate. They are what "estimates reflect the up-to-date data from the train authority" means, and they are the backbone of an MBTA Go-style trip tool (next trains at every stop, "will I make my connection", cancelled or skipped trips through `schedule_relationship`). NYC already does this server-side: `nyc.departures` from trip updates, served by `/departures`. Boston could reuse the same path and code (`gtfsrt.ts` already decodes TripUpdates). Recommended source: `https://cdn.mbta.com/realtime/TripUpdates.pb`, which needs no key, has no rate limit, and supports conditional GET through ETag. Fetch every 30 s in the DO. Keep only tracked routes. Derive (a) per-station departure lists, (b) per-trip arrival ETAs for the game, and (c) cancellations.

**F-3 (Low): no conditional requests upstream.** The MBTA supports `If-Modified-Since` and returns 304 (verified), and the CDN feeds have ETags. Alerts (316 KB raw, about 1/min) and the ferry and shuttle schedules are re-parsed even when unchanged. `mbtaGet` (`network.ts:23-30`) could keep `Last-Modified` per URL and skip parsing on 304.

**F-4 (Info): SSE versus polling.** V3 supports `text/event-stream` for vehicles and predictions, which would give 1 to 3 s freshness with incremental updates. In a DO this means a long-lived fetch that must be re-established on every deploy (about 19 a day) and alongside the alarm loop. Given 15 s polling and vehicles that report roughly every 5 to 30 s, **polling is the right simplicity trade-off**. Prefer moving to the CDN GTFS-RT files with ETag before considering SSE.

**F-5 (Info, positive): vehicle query is lean.** One call names all 54 tracked routes (11 rail and light rail, 13 CR, 8 ferry, 25 frequent and SL bus routes), with sparse `fields[...]` and `include=trip` for headsigns only. The alerts call uses sparse fields. Vehicles silent for more than 15 min are dropped.

**F-6 (Low): attribution and licence.** The Settings page and the welcome page carry an "unofficial, not endorsed" notice and credit the MassDOT Developers License Agreement (`settings/+page.svelte:312`). Open question: running a public, unauthenticated proxy that spends the developer key on behalf of anyone may conflict with the API key terms (keys are per developer and not to be shared). Fixing F-1 resolves this either way.

**F-7 (Info): static GTFS pipeline is good.** `cities.yml` (daily 07:43 UTC) builds `schedule.json` from `MBTA_GTFS.zip` over a 21-day window, with holidays voted from `calendar_dates`, and builds `network.json` from V3. Output is deterministic (fixed `now: 0`) and fingerprinted into `data.json` at deploy. The DO checks `data.json` every 5 min (`citydata.ts`), and the app follows the DO's print from `/live` (`network.svelte.ts:109`). Gaps: mid-week GTFS releases are picked up the next morning only (acceptable). Building the network fails open: the last network stays if the MBTA is unreachable.

**F-8 (Low): ETL notes.** `water.json` is rebuilt from Overpass every night although coastlines do not change; it could run only when `water.py` changes. Bus history comes from a 90 MB ArcGIS file nightly. LAMP also publishes daily bus vehicle events, which would give per-day, per-route history for the 25 key buses at subway granularity. Commuter Rail and ferry history come from ArcGIS reliability tables. History JSON is committed to `main` nightly, which grows the repo (already 70 MB packed with a shallow clone).

### 4.2 Server architecture

**F-2a (High): failure coupling in the tick.** `alarm()` (`dispatcher.ts:238-255`): `refresh` throws on any Boston vehicles error or on `!this.net`. NYC refresh, NYC trip recording, settlement, sweep and `foldStats` then do not run. The rescheduling in `finally` is correct, so the loop survives, and the watchdog cron (5 min) plus `ensureAlarm` on every `/live` keep it alive. But each stage needs its own try/catch. Missing timeouts:
- `sendPush` fetch (`push.ts:110`), called serially per device per player inside the tick (`dispatcher.ts:857`, `:913`).
- the proxy upstream (`index.ts:73`).

If a tick runs past 15 s, the next alarm (computed from the tick's start) fires immediately, so overload turns into a busy loop rather than a slower cadence.

**F-3a (High at scale): serial D1 writes and write amplification.**
- `settlePlayers` awaits `withPlayer` → `settleOne` → `storePlayer` (a D1 batch of 2 statements) **one player at a time** (`dispatcher.ts:910-914`). With D1 round trips of about 5 to 20 ms, about 750 to 1,500 player writes fill a 15 s tick.
- The save is rewritten when `stableKey(after) !== doc.key` (`:940`), that is, any change besides `lastTick`. That includes per-tick shipment progress, hence about 57 writes an hour for the active company.
- `UPDATE players SET last_seen` runs on every save (`:696`), doubling the rows.
- `POST /events` always bumps `rev` and writes, even when every event was a duplicate or refused (`:814`).

**F-4a (High at scale): memory.**
- `this.players` keeps every loaded `PlayerDoc` (state, book, `JSON.stringify` key string) until the object restarts. The key string alone duplicates the whole state.
- The tick iterates over all loaded players (cheaply skipping those without cargo), but nothing evicts them.
- `foldStats` loads a full service day into memory: up to 40 × 2,500 rows, about 18.5k rows (about 7 MB of JSON) today, more as cities and routes are added. This all happens in the same 128 MB object that holds two parsed networks (Boston about 0.5 MB, NYC about 2.3 MB of JSON) and their graphs.

**F-5a (Medium): single DO for everything.** Boston feed, NYC feed (8 to 10 protobuf feeds every 30 s), settlement, all `/save` and `/events` traffic, passkey ceremonies and push all share one single-threaded object. Concrete walls:
- CPU per tick (settle plus stringify plus gzip per active player).
- Request rate: every open device's 15 s `/save` pull is a DO request. 10k open devices is about 670 requests a second.
- Memory (F-4a).

Sharding plan, only when needed: a *feed DO* per city that owns the snapshot, plus *player DOs* (per player, or a hash shard) that pull the snapshot by RPC each tick. Each player DO keeps its save in its own SQLite, which also removes the whole-blob D1 write. D1 becomes accounts plus trips only.

**F-6a (Medium): frequent redeploys reset in-memory state.**
- Open trips are checkpointed every 5 min (`:326-329`), so each deploy loses up to 5 min of stop events across about 100 open trips.
- The signup brake, push counters, `swept`, `secrets` cache and `players` cache are all reset.
- `/health` `network: 0` because `fetchedAt` is not stored in the lean network text.

A 60 s trip checkpoint (one row write) halves the cost of this.

**F-7a (Medium): migration strategy.**
- D1: `CREATE ... IF NOT EXISTS` applied on every worker deploy. That cannot alter columns, so the next schema change needs real migrations (`wrangler d1 migrations`).
- Saves: an `engine` column plus `migrate()` in the engine (versions 3 to 10 coexist and are upgraded on load). This is good.
- DO SQLite: ad-hoc `kv` keys with `STATS_VERSION` and `NETWORK_VERSION` guards. This is good.

**F-8a (Low): observability.** `observability.enabled` is on, but logs are unstructured `console.warn/error`. The "logs" workflow is a manual hack with a hard-coded time window. There are no metrics for tick duration, D1 latency, MBTA status or settled players. `/health` is public and includes internal samples (trip ids, vehicle labels for NYC railroads). Suggested: Workers Analytics Engine data points per tick, plus an external uptime check alerting when `now - at > 120 s` in daytime.

**F-9a (Low): tests.** 16 worker tests: accounts 7, push 2 (RFC vectors), trips 7. There is no Durable Object test: no `@cloudflare/vitest-pool-workers`, and nothing covers event idempotency and seq handling, the 409 conflict, auth caching, the sweep SQL, the proxy allowlist, CORS, or tick failure isolation. `fake-mbta.mjs` exists but no test uses it.

**F-10a (Info): cost model in docs is stale.** `docs/DATA.md` budgets about 26.5k rows a day at 500 players. Measured trips alone are 18.5k rows a day (about 37k row writes with the unused index), before any saves. See section 6 for revised numbers.

### 4.3 Client and server protocol

**F-11 (Medium): `/live` polling.** `live.svelte.ts:82` polls every 10 s. The server refreshes every 15 s (`TICK_SECONDS`), so about one poll in three returns an identical snapshot. That is detected only after the full download (`if (snap.at <= this.updatedAt) return`, `:135`). `fetchLive` uses `cache: 'no-cache'` (`dispatcher.svelte.ts:52`), but there is no validator, so the browser can never get a 304. Alerts (70% of the bytes) are resent every time. Cost per isolate miss: the Worker does `JSON.parse(DO string) → packLive → JSON.stringify` (`index.ts:127`). The DO could produce the packed string once per tick instead.

**F-12 (Medium): `/save` pull.**
- `PULL_EVERY = 15 s` (`sync.svelte.ts:20`; the docs say 1 min). Each pull is one Worker request and one DO RPC.
- The unchanged path is cheap (`{rev, unchanged, rules}`, about 60 B). But while cargo moves, `rev` changes about every minute or more often, so pulls return the **whole save**: about 19 KB gz for the oldest company, likely about 150 KB raw, brotli on the wire. A heavy player's 60-day ledger can reach several hundred KB raw.
- `POST /events` responses also return the full state.
- Opportunities: return only what changed since `since` (shipments, cash, log head and a few counters), or have the device rely on its own local tick and pull fully only when the server's `logHead` or cash differs. Run the pull on the same timer as `/live`, and back off to 60 s when no cargo is moving and nothing is pending.

**F-13 (Info, positive): idempotency, offline and conflicts.** Actions are applied optimistically and put in an IndexedDB outbox with a per-device `seq`. The server skips any `seq <= seqs[device]` and reports `applied`. The client drops what was applied and lays still-pending actions over the server copy (`sync.svelte.ts:325-334`). Retries back off exponentially up to 60 s, with flushes on `online` and `visibilitychange`. A first upload goes through `checkUpload` validation; later uploads get 409 plus the server copy. A forgotten company re-uploads itself. This is a good design. Small gaps:
- `putSave` handles a 409 by setting `server.rev` but not adopting `r.state` (`dispatcher.svelte.ts:127-135`, `sync.svelte.ts:456`).
- `seqs` per device id grows forever, with one entry per reinstall. It is tiny, but it could be capped.

**F-14 (Info, positive): visibility handling.** `/live` stops on `document.hidden` (`live.svelte.ts:onVisibility`). The pull no-ops when hidden. The station page interval checks `document.hidden`. In the background, only Web Push runs. This is the right model, especially since iOS suspends PWAs anyway.

**F-15 (Medium): service worker.**
- Precache is **every file in `static/` except survey tiles and music**: 46 files, **6.37 MB raw**, including NYC `network.json` (2.27 MB) and `schedule.json` (0.72 MB) for Boston-only players, three welcome-page JPEGs (1.2 MB), and both cities' histories.
- `version` is the git SHA (`vite.config.ts:21`), and there are many deploys a day, including the nightly data and NYC network commits. So the SW reinstalls often. Unchanged files revalidate as 304s, but every changed data file and all new JS chunks download again.
- Update flow: `skipWaiting` plus `clients.claim`, delete old caches on activate, and `beforeNavigate` forces a full reload when `updated.current` is set. This is reasonable. Deleting the old shell cache immediately can still break a long-open old page's lazy chunk import, but the reload-on-navigate covers most of it.
- Navigation is network-first with a 2 s race, then the shell. Data files are network-first. This is good for offline use.

**F-16 (Low): push.**
- Notifies on delivered, late, held, last-call, promoted and similar codes. Up to 3 per tick per player. `topic` is the shipment id, so the push service collapses repeats. Urgency is high for bad news. TTL is 1 h.
- Issues: (a) pushes are sent even when the player is looking at the app (the server can't tell), which duplicates the on-screen log. Suppress when that player's device pulled within the last ~30 s. (b) A new VAPID JWT (import plus ECDSA sign) is generated per message per device; cache it per audience for up to 12 h. (c) No timeout (F-2a). (d) Gone subscriptions (404/410) are pruned. Good.

### 4.4 Security and privacy

- **Auth:** 128-bit id plus 192-bit secret in `localStorage`. SHA-256 is stored, which is fine for high-entropy secrets. Valid hashes are cached in DO memory. Each extra device gets its own session secret. **Sessions never expire and cannot be listed or revoked.** A lost phone keeps access forever. `GET /account` only shows counts. (Medium)
- **Passkeys:** `@simplewebauthn/server`, RP id is the origin's host, discoverable credentials, challenges are single-use with a 5 min TTL in DO SQLite, the counter is updated, `userVerification: preferred`. This is fine. `POST /passkeys/login/options` is unauthenticated and writes a DO SQLite row per call (rows expire after 5 min), so it is a minor storage and write abuse vector with no rate limit. (Low)
- **Rate limiting:** signups are counted in the DO by a hash of the IP (10 per place per hour, 300 per hour globally). The global cap lets a 30-IP actor, **or the CI audit**, block onboarding for everyone. The link-redeem brake is per isolate, so it is ineffective, but 8-character codes (about 40 bits) over a 10-minute life make brute force infeasible anyway. **`/events`, `/save`, `/mbta/*` and `/live` have no rate limits.** Cloudflare's Workers Rate Limiting binding is the simple fix. (Medium)
- **Input validation:** game events go through `settle()` with a server "authority" (offers checked). This is good. The first upload accepts cash up to 1e9, but leaderboards count only after `checkedSince`. Thoughtful. `book` and `stamps` are merged unvalidated (F-7 in the summary): filter to known station ids, cap trains (already 20) and cap entries. `MAX_BODY` relies on `content-length` and falls back to reading the whole body first. (Medium)
- **CORS:** echoes allowed origins, otherwise returns the first. Auth is a bearer header, not cookies, so CORS is not a security boundary here. Production also allows `http://localhost:5173/4173`, which is what lets CI and local builds write to production. Move dev origins to a dev Worker.
- **Secrets:** written to a temp secrets file in CI and removed in `always()`. The public site carries no key. The VAPID private key and MBTA key are Worker secrets. Good.
- **Data stored:** player id, secret hashes, created and last-seen times, the save (game state plus ticket book: station ids, first-visit time, visit counts, and up to 20 `{train label, route, timestamp}` per station, which together form a location and time history), push endpoints and keys, passkey public keys and transports. The signup IP hash is kept only in memory. Raw GPS never leaves the device, which is nicely done (`passport.svelte.ts:fix`).
- **Retention:** companies tried for under a day are cleared after 14 days idle. Those without a passkey are cleared after 180 days idle. **Companies with a passkey are kept forever.** Trips are kept 30 days. There is **no privacy policy** and **no "delete my data on the server" action**. The Settings reset only resets the game. (Medium)

### 4.5 Other robustness notes

- Boston and NYC share one failure domain and one CPU budget (`nyc.refresh` inside the Boston tick). A separate DO per city, or at minimum an isolated try/catch, keeps "each city's failures its own", as the `nyc.ts` header intends.
- `/health` NYC sample: Metro-North had 50 of 62 vehicles skipped for "stop" and LIRR had 12 stale. That is a NYC data-quality issue worth a look by the train-data audit.
- `ensureData` fetches `standclear.org` data files from the DO, so the Dispatcher depends on the site Worker being up. It keeps the stored copy on failure, which is fine.

---

## 5. Phone data and battery estimate

| While the app is open (foreground) | Today | After R6 and R7 |
|---|---|---|
| `/live` requests per hour | 360 (every 10 s) | 240 (aligned to 15 s), with many 304s |
| `/live` bytes per hour, night (measured 9.9 KB) | **3.6 MB** | about 1.5 MB (alerts split out, vehicles only) |
| `/live` bytes per hour, day (est. 400 to 450 vehicles: about 19 KB vehicles plus 6 to 8 KB alerts br) | **9 to 11 MB** | 3 to 4 MB (vehicles only), about 1 to 2 MB with deltas |
| `/save` pull per hour | 240 requests. About 15 KB unchanged; **0.5 to 2 MB** when cargo is moving (full save on each `rev` change) | same timer as `/live`, slim delta: <0.2 MB |
| Station page (predictions plus 3 h schedules every 30 s) | 2 to 6 MB/h while on that page | predictions only, schedule once: <1 MB/h |
| **Typical total** | **about 10 to 15 MB/h daytime** | **about 2 to 5 MB/h** |

These daytime figures are estimates: vehicle count times measured bytes per vehicle times the measured compression ratio. The night figures are measured.

**Battery:** today the radio sees a request about every 5 s on average (a 10 s and a 15 s timer, unaligned). That is shorter than the LTE/5G idle tail (about 5 to 10 s), so **the modem never leaves its high-power state while the app is open**. One combined 15 to 20 s cycle, timed to just after the server's `at + 15 s`, lets the radio drop between bursts and roughly halves wakeups. Parsing 50 to 250 KB of JSON every 10 s and re-rendering about 400 map markers is a modest CPU cost; the UI audit should check the render cost. Background use is near zero: no polling, push only.

---

## 6. Cost and scale (Workers Paid, current Cloudflare list prices)

Pricing as of the audit date: Workers requests 10M a month included then $0.30/M; CPU 30M ms included then $0.02/M ms; DO requests 1M included then $0.15/M (alarms count); DO duration 400k GB-s included; D1 and DO SQLite rows read 25B included then $0.001/M, rows written 50M included then $1/M; storage 5 GB included. Each `setAlarm` counts as one row write.

Assumptions per daily active player (DAU): 30 min with the app in the foreground, 3 h a day with cargo moving on the server, about 60 save writes an hour while cargo moves × 2 rows, and 20 actions a day. Fixed load: alarms 173k a month, trips about 1.1M row writes a month, `foldStats` scans about 2.4B rows read a month at 30-day retention.

| | 100 DAU | 10k DAU | 100k DAU |
|---|---|---|---|
| Worker requests a month | about 1M (included) | about 97M → **$26** | about 970M → **$290** |
| DO requests a month | about 0.8M (included) | about 45M → **$7** | about 450M → **$67** |
| D1 row writes a month | about 2.5M (included) | about 110M → **$60** | about 1.1B → **$1,050** |
| D1 rows read | about 2.5B (included) | about 3B (included) | about 5B (included) |
| CPU | included | about $3 to 5 | about $40+ |
| DO duration | flat, about 0.13 GB × 2.6M s ≈ 330k GB-s (included) | same | same (single object) |
| **Monthly** | **$5 (base)** | **about $100** | **about $1,450** |
| **Feasible on today's design?** | Yes | **No**: about 1,000 to 3,000 concurrent active players overrun the 15 s tick (serial D1 writes, F-3a), memory fills (F-4a), and proxy traffic approaches the MBTA key limit (F-1) | **No**: needs sharding (F-5a) |

With R3 to R7 (batch writes, about 10 writes an hour per active player, `/live` from cache with a 15 s cycle and ETag, pull backoff), rough figures are 10k DAU about $15 to 25 a month and 100k DAU about $150 to 300 a month plus sharding work.

---

## 7. Recommendations

Effort: S = hours, M = days, L = a week or more. Impact: H/M/L.

| # | Recommendation | Effort | Impact |
|---|---|---|---|
| R1 | **Contain the proxy.** Use a separate MBTA key for `/mbta/*`, or move the Dispatcher's live feed to the keyless CDN GTFS-RT so it cannot be starved. Allowlist and normalize query params per path. Add a Workers Rate Limiting binding (per IP) and a 10 s upstream timeout. Delete the dead `caches.default` code, or make it work (R6). | S | H |
| R2 | **Isolate tick stages.** Use one try/catch per stage (Boston, NYC, trips, settle, push, sweep, stats). Set `AbortSignal.timeout` on push (5 s) and proxy fetches. Run NYC in its own DO, or at least its own catch. | S | H |
| R3 | **Batch and trim D1 writes.** Collect all changed saves in a tick and write them in a single `DB.batch`. Update `players.last_seen` at most hourly. Skip the write and `rev` bump on `/events` when nothing applied. Send pushes with `Promise.allSettled` after the batch. | S | H |
| R4 | **Save on meaningful change.** Compute the dirty key from game-relevant fields only (cash, statuses and legs, log head, upgrades), not per-tick progress. Keep the volatile progress in memory and checkpoint every 5 to 10 min. This cuts writes and client full-save downloads by about 10x. | M | H |
| R5 | **Evict idle players** from `this.players` (no cargo and untouched for more than 10 min; LRU cap). Store the stable-key hash rather than a full JSON string. | S | H |
| R6 | **Make `/live` cheap.** (a) Client polls on a 15 s cycle timed off `at`. (b) ETag = `at`, and return 304 on `If-None-Match`. (c) Serve alerts as a separate `/alerts` resource, or include them only when `alertsAt` changes. Drop facility alerts from the main feed (station pages can fetch them). (d) Enable Workers Caching (`"cache": {"enabled": true}` honors `Cache-Control` with request collapsing) or move to a custom domain like `api.standclear.org`, so `/live` is served from cache without invoking the Worker. (e) Pack once in the DO. | S to M | H |
| R7 | **Slim the save sync.** One timer for live and save. Pull backs off to 60 s when no cargo is moving and nothing is pending. `GET /save?since=` returns a delta or slim view. Return a slim state from `/events`. | M | M |
| R8 | **Server-side predictions for Boston.** Fetch `TripUpdates.pb` (ETag, 30 s) in the DO. Build per-station departures (reuse the NYC `departures` path and `gtfsrt.ts`) and per-trip ETAs for settlement, offers and Telegraph. Serve `/departures` for Boston. The phones stop calling `/mbta/predictions` per lot. This is the foundation for MBTA Go-style trip tracking. | M | H |
| R9 | **Fix the stats scan and dead schema.** Find unfolded days by probing `SELECT 1 FROM trips WHERE service_day=? LIMIT 1` for the few candidate dates. Drop `trips_route_day`. Drop or implement `day_results`. Fold stats in pages without holding the whole day. | S | M |
| R10 | **Validate the ticket book.** Accept only known station ids, cap entries per company and cap the body. Derive `stamps` from the book's keys instead of keeping a second union. | S | M |
| R11 | **Keep CI off production.** Build `audit.yml` with `VITE_SERVER_URL=` (empty) or a staging Worker. Remove localhost from production `ALLOWED_ORIGINS`. Clear the CI-made companies (the sweep will do it in 14 days). | S | M |
| R12 | **Privacy basics.** Add a privacy page (what is stored, why, how long). Add "Delete my company from the server" (deletes saves, devices, sessions, passkeys and the player). Add a session list and revoke. Add an idle expiry for passkey companies (for example 2 years). Coarsen book train timestamps (or keep them device-only). | S to M | M |
| R13 | **Push hygiene.** Suppress pushes for players with a device active in the last 30 s. Cache the VAPID JWT per audience. Use a shorter TTL for time-critical kinds (`last-call`: 10 min). | S | L |
| R14 | **Trim the SW precache.** Exclude other cities' data, welcome images and histories (cache them on first use instead). Consider versioning the SW by the app build hash rather than the commit SHA, so data-only commits don't reinstall it. | S | M |
| R15 | **Worker tests** with `@cloudflare/vitest-pool-workers`: events and seqs, 409, auth, sweep SQL, proxy allowlist, tick isolation using `fake-mbta.mjs`. | M | M |
| R16 | **Observability.** Analytics Engine points per tick (duration, D1 ms, MBTA status, players settled, pushes). An external stale-feed alert. Trim `/health` or gate the debug parts. | S | M |
| R17 | **Checkpoint open trips every 60 s**, and persist `fetchedAt` and `swept`, so redeploys cost less. | S | L |
| R18 | **Sharding plan** (feed DO per city plus player DOs with their own SQLite saves). Only when concurrent active players approach about 500 to 1,000. | L | H (at scale) |
| R19 | **Run `water.py` only when it changes.** Consider LAMP bus events for daily key-bus history. Move nightly data commits to a data branch or R2 to stop repo growth. | S to M | L |
| R20 | **Fix the docs drift** (section 9). | S | L |

### Simplification opportunities (no loss of capability)
- Delete the Cache API branch in `mbtaProxy` (dead on `workers.dev`), or replace both cache layers with Workers Caching.
- Pack `/live` once in the DO, instead of parse plus pack plus stringify in each isolate.
- Drop `day_results` and `trips_route_day`. Drop the `stamps` array in favor of `Object.keys(book)`.
- Remove old-protocol branches once all clients send `seqs` and `applied` ("an old server reports none", events without seqs).
- One client timer for live and save instead of two.
- Split Boston and NYC into separate DOs. That is simpler failure reasoning, not more code.
- If R8 lands, the station page and Telegraph predictions go through one server-built departures structure instead of three client query shapes.

---

## 8. Open questions

1. How many real players are expected in the next 6 months? That decides whether R18 is needed or R3 to R7 are enough.
2. Is the MBTA key on the default limit (1,000 a minute) or raised? Is a second key acceptable to the MBTA terms for the proxy?
3. Is server-side TripUpdates (R8) wanted for the game's estimates, or is measured pace from recorded trips the intended source of "real" timing?
4. Should a company with a passkey ever expire? What retention would the owner commit to in a privacy policy?
5. Is NYC meant to share the Boston Dispatcher long-term, or should each city run independently?
6. Should the Dispatcher move to a custom domain (`api.standclear.org`)? It enables Cache API, cleaner CORS, and keeps passkey RP ids unaffected. The app's RP id is already `standclear.org`.
7. Were the bursts of about 100 new companies indeed the CI audit? Timing and burst shape strongly suggest it.

---

## 9. Docs drift (README.md, docs/DATA.md, schema comments)

1. DATA.md and README say the app falls back to the MBTA directly (keyless) when the Dispatcher fails or isn't set. The code has no fallback for live trains (`live.svelte.ts:132` throws).
2. DATA.md says the network comes from `/mbta/routes` plus `route_patterns` once a day per device. It now comes from CI-built static files (`cities.yml`, `network.svelte.ts`).
3. DATA.md says sync is opt-in from Settings. It is now on by default wherever a server is set (`sync.svelte.ts:32`).
4. DATA.md says the pull runs every minute. It runs every 15 s.
5. Night slowdown: DATA.md says 1:30 to 4:45. The code says 2:30 to 4:45.
6. Trip retention: schema comment says 60 days; code and docs say 30.
7. DATA.md estimates trips at about 4,000 a day. Measured: 18.5k a day, including NYC.
8. DATA.md says saves are typically 2 to 10 KB. Measured: avg 0.7 KB gzip, max 19 KB. The `MAX_BODY` comment says "about 150 KB".
9. README says hosting is GitHub Pages. It is the `stand-clear` Worker; Pages only serves the retirement redirect.
10. DATA.md says `/live` returns `{at, alertsAt, vehicles, alerts}`. It is now packed v2 with `offers`, `ferries` and `data`.
11. Undocumented endpoints: `/departures`, `/stats`, `/push/test`.
12. DATA.md says "nothing in the app reads [trips] yet". `foldStats` builds `/stats` from them, and `measured-pace.ts` uses `/stats` in CI.
13. `day_results` is documented as a leaderboard hook but is never written.
