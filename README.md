# Boston Express Co.

A live MBTA rail board, station statistics, a station passport, and a slow-burn freight game played on the real trains. Installable PWA, hosted on GitHub Pages. Unofficial and not affiliated with the MBTA.

**Live:** https://jackhale98.github.io/boston-express/

## What's in it

- **Board**: survey-style map of every subway, light rail and Commuter Rail train; line health; a timetable-strip view of each line with bunching; service alerts and elevator outages.
- **Timetable**: every station with departures, accessibility, and scheduled service by hour; line and train pages with car numbers and crowding.
- **Almanac**: spacing between trains right now. Historical analysis from MBTA LAMP data is next.
- **Passport**: check in at stations you visit (location read once, never stored); collections per line.
- **Express**: take contracts from a daily board (the same for every player), choose a route, and your cargo rides real trains by vehicle ID. Suspensions strand it, broken elevators block heavy freight, crowded trains carry less.

## Develop

```sh
npm install
npm run dev
npm test        # game engine tests
npm run check   # types
```

Optional: put `VITE_MBTA_API_KEY=…` in `.env`. In production the workflow reads the `MBTA_API_KEY` repository secret. Without a key the app polls within the MBTA's keyless limit.

## Layout

- `src/lib/game/` — the pure game engine (`settle()`), routing and the seeded contract board, with tests.
- `src/lib/network.svelte.ts`, `live.svelte.ts`, `api.svelte.ts` — MBTA data.
- `docs/DATA.md` — fetching, storage and the planned Cloudflare Dispatcher.
- `docs/DESIGN.md` — visual rules.

Data: MBTA V3 API under the MassDOT Developers License Agreement. Map © OpenStreetMap contributors, tiles by OpenFreeMap.
