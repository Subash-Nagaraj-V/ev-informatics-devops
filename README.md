# EV Charging Informatics Platform

A charging station map, live status simulator, wait-time predictor, and
range-aware trip planner covering real charging stations across India.
Runs locally on SQLite — the only external dependency is a free Open Charge
Map API key (no card, no cost) used to pull in real station data.

- `/server` — Node.js + Express API, backed by a single local SQLite file
  (`server/data.db`, created automatically).
- `/` (repo root) — the React + Vite + TanStack Start frontend.

## Running it

**One-time setup:** get a free API key at
https://openchargemap.org/site/loginprovider, then put it in `server/.env`:

```
OCM_API_KEY=your_key_here
PORT=5000
```

(`server/.env.example` shows the format.)

Then, two terminals, two commands:

```bash
cd server
npm install
npm run dev
```

```bash
npm install
npm run dev
```

The backend listens on **http://localhost:5000** and seeds itself on first
run — it fetches every real public charging station Open Charge Map has for
India (currently ~1,900; real names, operators, connectors, addresses) plus
4 weeks of synthetic status history per station — no separate seed step
required. The frontend dev server prints its own URL (typically
**http://localhost:8080**).

That's it — open the frontend URL, the live map, trip planner, status
reporting, and wait-time predictions all work out of the box.

### Running it with Docker instead

`docker compose up --build` runs both services in containers — see
[DOCKER.md](DOCKER.md) for details (persistence, deploying off localhost,
running each image individually).

## What's real vs. simulated

- **Real:** station names, operators, connector types, power ratings,
  addresses, and coordinates — sourced from Open Charge Map's crowd-sourced
  registry of actual Indian charging stations.
- **Simulated:** live occupancy status. No free public API exposes real-time
  per-plug availability for Indian charging networks, so a cron job ticks
  every 45 seconds and nudges ~20% of stations toward a new status, weighted
  by time-of-day (this is also disclosed in the Live Map UI). The 4 weeks of
  historical status events used for wait-time predictions are synthetic for
  the same reason.
- **Real:** Trip Planner routing uses the free public OSRM demo server
  (`router.project-osrm.org`) for real driving directions — no key needed.
  If it's unreachable, the planner falls back to a straight-line distance
  estimate so it still works offline.

## Data sources and attribution

- Station data: Data from [Open Charge Map](https://openchargemap.org). Contributor data is licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This project merges near-duplicate records and drops invalid coordinates.
- The committed `server/src/db/ocm-raw-cache.json` is a snapshot taken in December 2026, so a fresh clone can run `npm run seed` without an API key. With `OCM_API_KEY` set, the seed fetches fresh data and refreshes the cache.
- The Open Charge Map query returns at most 2,000 records, so this is a subset of India's stations (about 1,900 after merging near-duplicates).
- Some records come from third-party data providers whose licence may differ from CC BY 4.0; check the provider of a record before any commercial reuse.
- Amenity tags come from OpenStreetMap data via the Overpass API (cached in `server/src/db/overpass-cache.json`), © OpenStreetMap contributors, ODbL.
- Live status and status history are simulated, not real-time data.

## Notes

- `server/data.db` is gitignored — delete it (and `server/src/db/ocm-cache.json`
  if you want a fully fresh pull) and restart the server to reseed.
- If Open Charge Map is unreachable during a reseed, the server falls back to
  the cached data from the last successful fetch (`server/src/db/ocm-cache.json`).
- Override the backend URL the frontend talks to with a `VITE_API_BASE` env
  var (defaults to `http://localhost:5000`).
