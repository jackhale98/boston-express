# Stand Clear

A slow freight game played on the real trains of Boston and New York, with a live board, a station ticket book and an almanac of the MBTA. An installable web app served by Cloudflare, with a Cloudflare server that keeps your company running while the app is closed. Unofficial and not affiliated with the MBTA.

**Play:** https://standclear.org/ (first-time visitors see the front page at `/welcome/`). The first address, jackhale98.github.io/boston-express, ended when the repository was renamed from `boston-express` to `standclear` (28 Dec). The Dispatcher and its databases on Cloudflare keep the name `boston-express`: a new name would make a new, empty server.

## What's in it

- **Office** (the home screen): your company's building, drawn room by room, from a rented room over a shop to headquarters downtown, in Boston and New York. Take jobs from a daily board that's the same for every player, pick a route and a service level, and follow your crates on the real trains. Upgrades, nine tiers (ferries and the Silver Line and frequent buses among them), branch offices at real stations, line medals, a company history, and urgent jobs posted by real trouble on the network. See [docs/GAME.md](docs/GAME.md).
- **Board:** every subway, Commuter Rail train, ferry and key bus on a map drawn over the USGS survey of 1893–1903, line health, each line as a timetable strip, and service alerts.
- **Passport:** check in at a station to collect its stamp. All 274 stations have their own stamp, hidden until collected; turn one over for when the station opened and what's nearby. Stamped stations pay 10% more in the game.
- **Almanac:** the MBTA's own train records as charts, in four parts: the network (month by month back through the archive, when trains keep time, week by week), stations, lines, and a trip planner between any two subway stations.
- **Timetable:** departures, accessibility and how often each line runs, each way and hour by hour, for every station, with a line filter.

## Develop

```sh
npm install
npm run dev
npm test        # game engine and app tests
npm run check   # types
```

Without `VITE_SERVER_URL` the app talks to the MBTA directly without a key (20 requests a minute, plenty for one person). With it, everything goes through the Dispatcher. Production builds point at the live Dispatcher, which only accepts the site itself; to run a production build locally against a server, set `VITE_SERVER_URL=https://boston-express-staging.fonur.workers.dev` (the staging Dispatcher).

- `worker/`: `npm test`, `npx tsc --noEmit`.
- `scripts/etl/`: `python -m pytest scripts/etl/tests`.

## Deploy

| Workflow | When | What |
| --- | --- | --- |
| `deploy.yml` | Push to `main` | Builds and publishes the site to the `stand-clear` Worker at standclear.org (GitHub Pages serves only a page that sends visitors there) |
| `worker.yml` | Changes under `worker/` on `main` | Applies the D1 schema and deploys the Dispatcher |
| `worker-staging.yml` | The same changes on any other branch | Deploys the staging Dispatcher (`boston-express-staging`, its own Durable Object and D1), which local builds and the CI audit use |
| `data.yml` | Nightly at 09:17 UTC, and when the ETL changes | Rebuilds the Almanac (last 90 days plus the monthly record) and redeploys |
| `backfill.yml` | When the file changes, or by hand | Walks the monthly record back to the start of the MBTA's archive in one run |
| `oldmap.yml` | When `scripts/etl/oldmap.py` changes, or by hand | Builds the 1893–1903 survey map tiles |

**Repository secrets:**
- `MBTA_API_KEY`, used by the server only. The public site carries no key.
- `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- `MTA_BUS_KEY` (optional): a free MTA Bus Time key for New York's buses, used by the server only.
- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.

**Repository variable:** `SERVER_URL` (the Worker's address).

## Layout

- `src/lib/game/`: the pure game engine (`settle()`), route planning and prices, contracts, the late game (`company.ts`) and its UI, with tests.
- `src/lib/network.svelte.ts`, `live.svelte.ts`, `api.svelte.ts`, `feed.ts`: MBTA data, shared with the server.
- `src/lib/components/`: the map (`RailMap`), line strips, stamps, charts.
- `worker/`: the Dispatcher. A Durable Object watches the trains and settles every company, with D1 storage, Web Push, passkey accounts and the MBTA pass-through.
- `scripts/etl/`: Almanac and survey-map builders. `scripts/sim/`: the balance simulator.
- `static/welcome/`: the front page. Its hero map is drawn by `scripts/welcome/hero.py` from the 1903 survey sheets and `scripts/welcome/lines.json`, which `.github/workflows/welcome-map.yml` fetches from the MBTA when `scripts/welcome/fetch-lines.mjs` changes.

**Docs:**
- [docs/GAME.md](docs/GAME.md): game design and numbers.
- [docs/DATA.md](docs/DATA.md): data, the server and storage.
- [docs/DESIGN.md](docs/DESIGN.md): visual rules.

**Credits:**
- Train data from the MBTA V3 API under the MassDOT Developers License Agreement.
- Base map from the U.S. Geological Survey, 1893–1903 (public domain).
- Water and shoreline © OpenStreetMap contributors (Boston); U.S. Census Bureau, TIGER/Line (New York).
