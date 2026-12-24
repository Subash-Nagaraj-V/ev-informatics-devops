# EV Charging Informatics Platform

A charging station map, live status simulator, wait-time predictor, and
range-aware trip planner covering real charging stations across India.
Runs locally on SQLite and can seed from the committed Open Charge Map cache
without an API key. An optional free API key (no card, no cost) refreshes
station data.

- `/server` — Node.js + Express API, backed by a single local SQLite file
  (`server/data.db`, created automatically).
- `/` (repo root) — the React + Vite + TanStack Start frontend.

## Running it

**First-time server setup:** seed from the committed cache (no API key needed):

```bash
cd server && npm install && npm run seed
```

Then start the server:

```bash
npm start
```

The backend listens on **http://localhost:5000**. The seed includes 1,889
real public charging stations from Open Charge Map (real names, operators,
connectors, addresses) plus 4 weeks of synthetic status history per station.
To refresh station data, optionally set `OCM_API_KEY` in `server/.env`; get a
free key at https://openchargemap.org/site/loginprovider. The frontend dev
server prints its own URL (typically **http://localhost:8080**).

In a second terminal, start the frontend:

```bash
npm install
npm run dev
```

That's it — open the frontend URL, the live map, trip planner, status
reporting, and wait-time predictions all work out of the box.

### Running it with Docker instead

`docker compose up --build` runs both services in containers — see
[DOCKER.md](DOCKER.md) for details (persistence, deploying off localhost,
running each image individually).

## Production notes

The public OpenStreetMap tile and Nominatim services have usage limits. Before
serving real traffic, configure a hosted provider with an API key for
autocomplete search and heavy routing rather than relying on public
OpenStreetMap or OSRM demo endpoints.

## End-to-end tests

Run `npm run e2e:install` once to install Chromium, then `npm run e2e` to run the end-to-end suite. Use `npx playwright show-report` to view the report.

## Planner URL parameters

Planner share URLs use `start` and `dest` labels, `startLat`, `startLng`, `destLat`, and `destLng` coordinates, `range` in km, and `corridor` in km (7, 15, or 25). Complete links restore and run the plan directly.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Design system](docs/DESIGN.md)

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
- The Open Charge Map query returns at most 2,000 records, so this is a subset of India's stations (1,889 after merging near-duplicates).
- Some records come from third-party data providers whose licence may differ from CC BY 4.0; check the provider of a record before any commercial reuse.
- Amenity tags come from OpenStreetMap data via the Overpass API (cached in `server/src/db/overpass-cache.json`), © OpenStreetMap contributors, ODbL.
- Live status and status history are simulated, not real-time data.

## Environment variables (server)

| Name | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Port the server listens on. |
| `NODE_ENV` | `development` | Set to `production` to enable production CORS warnings and protect `/metrics`. |
| `DATA_DIR` | `server/src/db` | Directory for database and cached data. |
| `CORS_ORIGIN` | Unset (open) | Comma-separated list of origins to restrict CORS access. |
| `TRUST_PROXY` | Off when unset | Number of proxy hops, `true`, or a subnet. Set to `1` behind one ingress or proxy so the geocode rate limit sees real client IPs. |
| `REPORT_SALT` | Unset | Secret appended to client IPs before hashing report identities; set a stable, private value in production. |
| `METRICS_TOKEN` | Unset | Bearer token required to access `/metrics` in production; metrics are hidden if unset. |
| `GEOCODER_URL` | `https://nominatim.openstreetmap.org/search` | Nominatim-compatible search endpoint used by the server. |
| `ENABLE_SIMULATOR` | `true` | Set to `false` or `0` to disable the simulator and retention job. |
| `EVENT_RETENTION_DAYS` | `28` | Days to retain status events. |
| `HISTORY_DAYS` | `28` | Seed history length in days (1–365); seed only. |
| `OCM_API_KEY` | Optional | Without it, the seed uses the committed cache. |
| `NOMINATIM_CONTACT_EMAIL` | Unset | Set this to your email address for Nominatim requests. |
| `ALLOW_SCHEMA_RESET` | Unset | Set to `true` to drop `stations` and `status_events` when the schema is old; use with care. |

## Environment variables (frontend build)

| Name | Default | Purpose |
| --- | --- | --- |
| `VITE_OSRM_URL` | `https://router.project-osrm.org/route/v1/driving` | Routing API base used by the trip planner. |
| `VITE_TILE_URL` | `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` | Street-map tile URL. |
| `VITE_TILE_ATTRIBUTION` | OpenStreetMap contributors | Attribution text for the street-map tiles. |

## API

`/api/geocode` is limited to 30 requests per minute per IP; `/api/health` and `/api/ready` are the liveness and readiness probes.

`GET /metrics`: Prometheus metrics (do not expose publicly).

## Notes

- `server/data.db` is gitignored. To rebuild it from the committed cache,
  delete it and run `npm run seed` from `server/`. For a fresh Open Charge Map
  pull, set `OCM_API_KEY` before running the seed.
- If Open Charge Map is unreachable during a reseed, the server falls back to
  the cached data from the last successful fetch (`server/src/db/ocm-raw-cache.json`).
- Override the backend URL the frontend talks to with a `VITE_API_BASE` env
  var (defaults to `http://localhost:5000`).
