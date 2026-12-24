-- Boston Express Co. Dispatcher: D1 schema (cold, queryable data).
-- Hot state (latest snapshot, open trips) lives in the Dispatcher Durable Object's own SQLite.

CREATE TABLE IF NOT EXISTS players (
  id          TEXT PRIMARY KEY,            -- random 128-bit id, hex
  secret_hash TEXT NOT NULL,               -- SHA-256 of the device-held secret, hex
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL           -- a device's last request, written at most every 15 minutes
);

-- The whole game state as one gzip(JSON) blob with a revision for optimistic concurrency.
CREATE TABLE IF NOT EXISTS saves (
  player_id  TEXT PRIMARY KEY REFERENCES players(id),
  rev        INTEGER NOT NULL,           -- counts up, never below the clock in seconds; only a newer or equal one replaces it
  engine     INTEGER NOT NULL,
  state      BLOB NOT NULL,
  active     INTEGER NOT NULL DEFAULT 0,   -- 1 while the player has shipments in flight, 2 with none but mail routes to run, else 0
  updated_at INTEGER NOT NULL
);
-- The alarm only ever loads players with cargo moving.
CREATE INDEX IF NOT EXISTS saves_active ON saves(active) WHERE active = 1;

CREATE TABLE IF NOT EXISTS devices (
  id          TEXT PRIMARY KEY,            -- SHA-256 of the push endpoint, hex
  player_id   TEXT NOT NULL REFERENCES players(id),
  endpoint    TEXT NOT NULL,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS devices_player ON devices(player_id);

-- One row per finished trip, rolling 30 days (TRIPS_KEEP_DAYS).
CREATE TABLE IF NOT EXISTS trips (
  service_day TEXT NOT NULL,
  trip_id     TEXT NOT NULL,
  route_id    TEXT NOT NULL,
  direction   INTEGER NOT NULL,
  vehicle     TEXT,
  stops       TEXT NOT NULL,               -- JSON [[stationId, arriveEpochS], ...]
  PRIMARY KEY (service_day, trip_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS trips_route_day ON trips(route_id, service_day);

-- Leaderboard hook: one comparable result per player per seeded daily board. Reserved: not written yet.
CREATE TABLE IF NOT EXISTS day_results (
  service_day TEXT NOT NULL,
  player_id   TEXT NOT NULL REFERENCES players(id),
  engine      INTEGER NOT NULL,
  profit      INTEGER NOT NULL,
  delivered   INTEGER NOT NULL,
  on_time     INTEGER NOT NULL,
  detail      TEXT NOT NULL,
  PRIMARY KEY (service_day, player_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS day_results_rank ON day_results(service_day, profit DESC);

-- More than one device per company: each signed-in device holds its own secret.
CREATE TABLE IF NOT EXISTS sessions (
  hash       TEXT PRIMARY KEY,               -- SHA-256 of the device-held secret, hex
  player_id  TEXT NOT NULL REFERENCES players(id),
  how        TEXT NOT NULL,                  -- 'passkey' or 'code'
  created_at INTEGER NOT NULL,
  last_used  INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS sessions_player ON sessions(player_id);

-- Passkeys (WebAuthn credentials) that sign in to a company.
CREATE TABLE IF NOT EXISTS passkeys (
  id          TEXT PRIMARY KEY,              -- credential id, base64url
  player_id   TEXT NOT NULL REFERENCES players(id),
  public_key  BLOB NOT NULL,                 -- COSE public key
  counter     INTEGER NOT NULL,
  transports  TEXT,                          -- JSON array
  synced      INTEGER NOT NULL DEFAULT 0,    -- 1 if the passkey is backed up / multi-device
  created_at  INTEGER NOT NULL,
  last_used   INTEGER
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS passkeys_player ON passkeys(player_id);

-- A copy of each company's save a day it changed, so one company can be put back without rolling back everyone
-- (src/keep.ts): a week's worth, and always the latest.
CREATE TABLE IF NOT EXISTS save_backups (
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
CREATE TABLE IF NOT EXISTS deleted (
  hash TEXT PRIMARY KEY,                   -- SHA-256 of the player id, hex
  at   INTEGER NOT NULL
) WITHOUT ROWID;
