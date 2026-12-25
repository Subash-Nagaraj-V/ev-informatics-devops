# Architecture

EV Informatics is a small, single-backend application for browsing Indian EV charging stations,
reporting station status, and planning routes. The browser renders the interface and makes JSON
requests directly to the API. The API stores station and status data in a local SQLite database.

## Three tiers

1. **Frontend:** React pages served by TanStack Start. Vite is used for development and builds. The
   server renders route HTML; browser-side React hydrates it and runs interactive queries. The map
   libraries are loaded in a client effect because Leaflet needs `window` and `document`.
2. **API:** An Express server exposes station, prediction, route-station, geocoding, health, and
   metrics endpoints.
3. **Storage:** `better-sqlite3` opens a local SQLite file and enables WAL mode. The API reads and
   writes this database; the seed job initializes it.

```mermaid
flowchart LR
  Browser["Browser: React UI"] -->|"Pages and assets"| Frontend["TanStack Start / Vite"]
  Frontend -->|"Server-rendered HTML"| Browser
  Browser -->|"JSON requests (VITE_API_BASE)"| API["Express API"]
  API <--> DB[("SQLite database<br/>better-sqlite3, WAL")]
  Seed["One-shot seed job"] --> DB
  Seed --> Cache["OCM and Overpass cache files"]
  Seed -. optional refresh .-> OCM["Open Charge Map"]
  Seed -. amenity lookup if uncached .-> Overpass["Overpass API"]
  API -. place lookup .-> Nominatim["Nominatim"]
  Browser -. route request .-> OSRM["OSRM demo server"]
  Browser -. map tiles .-> Tiles["OpenStreetMap / Esri"]
```

In the default development setup, the browser talks to the API at `http://localhost:5000`. The
frontend API base can be changed with `VITE_API_BASE`. In Docker Compose, the API is published on
port 5000 and the frontend on port 8080 by default.

## Request flows

### Loading the map

The map page requests station data and metadata through React Query. The API reads both from
SQLite. Once station data arrives, the frontend creates Leaflet markers and clusters; tiles are
requested by the browser from the selected tile provider.

```mermaid
sequenceDiagram
  actor Driver
  participant Web as TanStack Start / Vite
  participant Browser as React in browser
  participant API as Express API
  participant DB as SQLite
  participant Tiles as OSM or Esri

  Driver->>Web: Open /map
  Web-->>Browser: Server-rendered page and client scripts
  Browser->>Browser: Hydrate the map route
  par Station list
    Browser->>API: GET /api/stations
    API->>DB: SELECT stations
    DB-->>API: Station rows
    API-->>Browser: Stations with decoded connectors and amenity tags
  and Filter metadata
    Browser->>API: GET /api/meta
    API->>DB: Read operators and connectors
    DB-->>API: Metadata
    API-->>Browser: Operators, connectors, totalStations
  end
  Browser->>Browser: Render markers and clusters
  Browser->>Tiles: Request map tiles
```

### Planning a trip

The place search is proxied through the API, but the road route is fetched by the browser directly
from OSRM. If the route is longer than the entered range, the planner asks the API for stations
near the route and selects charging stops in the browser.

```mermaid
sequenceDiagram
  actor Driver
  participant Browser as Planner in browser
  participant API as Express API
  participant Geo as Nominatim
  participant OSRM as OSRM demo server
  participant DB as SQLite

  Driver->>Browser: Search for and select start and destination
  Browser->>API: GET /api/geocode?q=place
  API->>Geo: Search place in India
  Geo-->>API: Place candidates
  API-->>Browser: Labels and coordinates
  Driver->>Browser: Enter range and submit
  Browser->>OSRM: GET driving route (GeoJSON geometry)
  OSRM-->>Browser: Distance, duration, route coordinates
  alt Route fits entered range
    Browser->>Browser: Build route result without charging stops
  else Route exceeds entered range
    Browser->>API: POST /api/route-stations with endpoints and route path
    API->>DB: Read stations and find distance / position along route
    DB-->>API: Candidate stations
    API-->>Browser: Nearby stations ordered along route
    Browser->>Browser: Choose spaced stops using 85% of entered range
    loop Each selected stop
      Browser->>API: GET /api/predict/:id
      API->>DB: Read station status history
      DB-->>API: Status events
      API-->>Browser: Estimated wait and confidence
    end
  end
  Browser-->>Driver: Route, safety audit, stops, and map
```

The planner retries OSRM once. If both attempts fail, it uses a straight-line distance estimate at
55 km/h. The route-station API uses a default 7 km buffer around the route. Stop selection is capped
at 12 stops; legs are checked against the full range and a safe range equal to 85% of it.

### Reporting a station status

Both confirming the displayed status and submitting a different status require browser geolocation.
The browser checks the distance first; the API repeats the 500 m check so it does not rely on the
client-side check alone.

```mermaid
sequenceDiagram
  actor Driver
  participant Browser as Station detail UI
  participant API as Express API
  participant DB as SQLite

  Driver->>Browser: Confirm status or choose a replacement status
  Browser->>Browser: Read navigator.geolocation
  Browser->>Browser: Calculate distance to station
  alt More than 500 m away or location unavailable
    Browser-->>Driver: Show proximity or location error
  else Within 500 m
    alt Confirm the displayed status
      Browser->>API: POST /api/stations/:id/confirm with coordinates
    else Report a different status
      Browser->>API: POST /api/stations/:id/report with status and coordinates
    end
    API->>DB: Load station and validate distance again
    alt Outside 500 m
      API-->>Browser: 403 proximity error
    else Within 500 m
      API->>DB: Store confirmation or status report
      opt Status report
        API->>DB: Update current status and append status event
      end
      DB-->>API: Saved result
      API-->>Browser: Confirmation or updated station
      Browser-->>Driver: Show success state
    end
  end
```

A status report is recorded in a 15-minute consensus window. Two or more reports for the same
status establish consensus; the applied report status expires after 20 minutes, after which the
simulator can resume control.

## Data model and seeding

The database schema is created by `server/src/db/index.js`. Connector and amenity arrays are stored
as JSON text in SQLite and decoded in station API responses.

| Table | Important columns | Purpose |
| --- | --- | --- |
| `stations` | `id`, `name`, `operator`, `lat`, `lng`, `connectors`, `amenityTags`, `currentStatus`, `source`, `lastUpdated`, `reportExpiresAt`, `address` | Current station details and status. |
| `status_events` | `id`, `stationId`, `status`, `timestamp`, `dayOfWeek`, `hourOfDay` | Status history used by predictions and retention. |
| `station_reports` | `id`, `stationId`, `type`, `status`, `userLat`, `userLng`, `distanceMeters`, `timestamp` | Confirmation and user-report audit records. |

Indexes support status-history lookups by station and station/hour, and report lookups by station
and timestamp. The schema does not declare foreign-key constraints.

The seed job (`server/src/db/seed.js`) exits early if stations already exist. Otherwise it:

1. Loads raw Open Charge Map records from `ocm-raw-cache.json` when no API key is configured, or
   fetches and refreshes the cache when `OCM_API_KEY` is set. A failed refresh falls back to the
   existing cache.
2. Normalizes names, addresses, connectors, and coordinates. It rejects invalid/out-of-India
   coordinates, merges similar stations within 50 m, records near-matches for review, and excludes
   stations without a car-compatible connector.
3. Loads amenity tags from `overpass-cache.json`, or queries Overpass and uses name/address
   heuristics when needed.
4. Inserts stations and synthetic hourly history in a database transaction. A station marked
   non-operational by its source starts as `Offline`; other initial statuses are selected by the
   time-weighted status generator.

`HISTORY_DAYS` controls how many days of synthetic history are seeded. Cache and database files use
`DATA_DIR` when it is set. Without it, the database defaults to `server/data.db`, while the seed
cache readers use `server/src/db`.

## Background jobs and environment

When `ENABLE_SIMULATOR` is enabled (the default), the API starts two jobs:

- **Status simulator:** runs every 45 seconds. It changes about 20% of simulated stations per
  tick, using time-of-day and day-of-week weights. User-reported statuses are held for 20 minutes
  before they become eligible for simulated updates.
- **Event retention:** runs daily at 03:00 and deletes old `status_events` in batches of up to
  50,000 rows. It keeps 28 days by default.

Setting `ENABLE_SIMULATOR` to `false` or `0` disables both jobs. The seed history is generated
separately, by the seed command.

| Variable | Default | Effect |
| --- | --- | --- |
| `ENABLE_SIMULATOR` | Enabled | Starts the simulator and retention jobs unless set to `false` or `0`. |
| `EVENT_RETENTION_DAYS` | `28` | Days of `status_events` to keep; must be a positive whole number. |
| `HISTORY_DAYS` | `28` | Synthetic history days generated by the seed job; accepted range is 1–365. |
| `PORT` | `5000` | Express listening port. |
| `DATA_DIR` | Database: `server/`; caches: `server/src/db/` | Shared directory for the database and cache files when explicitly set. |
| `OCM_API_KEY` | Unset | Uses the committed cache when absent; requests fresh OCM data when set. |
| `NOMINATIM_CONTACT_EMAIL` | Unset | Adds contact information to the geocoding service's User-Agent. |
| `CORS_ORIGIN` | Unset | Unset or `*` allows all origins; otherwise accepts a comma-separated origin list. |
| `TRUST_PROXY` | Unset | Configures Express proxy trust when running behind a proxy. |
| `ALLOW_SCHEMA_RESET` | Unset | When `true`, allows startup to drop the two legacy-schema tables if detected. Use with care. |

The frontend API base is controlled separately by `VITE_API_BASE`; it defaults to
`http://localhost:5000`.

## Operational endpoints and shutdown

- `GET /api/health` returns `{ "status": "ok" }`. It is a liveness check and does not check whether
  station data has been seeded.
- `GET /api/ready` checks the database and requires at least one station; otherwise it returns
  HTTP 503.
- `GET /metrics` exposes Prometheus request-duration and default process metrics.

On `SIGTERM` or `SIGINT`, the server stops the simulator and retention tasks, closes idle
connections, closes the HTTP server, and then closes SQLite. A 10-second watchdog exits with an
error if shutdown does not complete in time.

## Tests and deployment

- **API tests:** `cd server && npm test` runs Node's built-in `node:test` suite. It creates a
  temporary database, seeds it from copied caches, starts a test server, checks endpoints, and
  cleans up.
- **Browser tests:** `cd frontend && npm run e2e:install` installs Chromium;
  `cd frontend && npm run e2e` runs Playwright, and
  `cd frontend && npm run shots` captures screenshots. The
  Playwright web servers seed a temporary database and start the frontend and API. Tests use the
  real local API/database; planner geocoding, OSRM, and map tile requests are intercepted by the
  test helper.
- **Docker Compose:** `docker-compose.yml` defines three services. The one-shot `seed` service
  copies cache files into the `backend-data` volume and seeds it. `backend` waits for the seed
  service to complete and serves Express on port 5000. `frontend` waits for the backend health
  check and serves the built TanStack Start app on port 3000 inside the container (8080 on the host
  by default). The frontend browser calls the host-published API directly. `docker compose down -v`
  removes the named data volume.

## Limits and trade-offs

- The current deployment uses one SQLite file and one backend service. SQLite serializes writes;
  the Compose layout is designed for one backend replica, not a horizontally scaled API fleet.
- Live availability is simulated, not supplied by a real-time Indian charging network feed.
  Predictions are based on synthetic status history.
- The project README describes the Open Charge Map India query as limited to 2,000 records. In
  the fetcher, 2,000 is the page size: it follows offsets for up to 40 pages (a client-side ceiling
  of 80,000 raw records) and can stop earlier on an empty or short page or repeated IDs. The
  checked-in cache produces 1,889 stations after validation, merging, and exclusions. This is a
  subset of all charging locations.
- Place search depends on the public Nominatim service. Requests are cached in memory for 24 hours,
  upstream queries are throttled to at least 1.1 seconds apart, and the API limits each client IP
  to 30 geocode requests per minute.
- Driving routes depend on the public OSRM demo service. After two failed attempts, the planner
  falls back to a straight-line estimate, which is not a road route.
- Map tiles come from public OpenStreetMap or Esri tile hosts and require network access.

## Decisions

- **SQLite:** station data and history fit in one local database file. `better-sqlite3` avoids a
  separate database service, and WAL mode supports the app's read-heavy map and API requests. The
  single-writer model keeps deployment simple but sets the current one-backend limit.
- **Leaflet:** the map needs street/satellite tile layers, station markers, route overlays, and
  clustering for the nationwide station list. The code uses Leaflet through React Leaflet and
  `react-leaflet-cluster`.
- **Server-rendered frontend:** TanStack Start provides server-rendered route shells and route
  metadata, then hydrates React for interactive search and maps. Leaflet itself is loaded only in
  the browser because it expects browser globals.
- **Separate seed job:** station normalization, cache use, and history generation happen before
  the API is considered ready. Compose makes the seed a one-shot prerequisite so the serving
  process does not own or repeat data initialization on each request.
