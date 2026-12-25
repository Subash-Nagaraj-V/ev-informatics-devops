# Running this project with Docker

This repo runs three Compose services:

- **`seed`** — one-shot SQLite initializer using the committed station and
  amenity caches.
- **`backend`** — Express + SQLite API (real India charging-station data,
  the live-status simulator, crowdsourced reports).
- **`frontend`** — the TanStack Start frontend, server-rendered by a small
  Node process (Nitro's `node-server` build — see `frontend/vite.config.ts`).

They don't talk to each other inside Docker's network — the **browser**
calls the backend directly at its published port (`frontend/src/lib/api.ts`'s
`API_BASE`, default `http://localhost:5000`). So this is "two sibling
application containers plus a seed job on one host," not a service mesh.

## Quick start

```sh
# No .env file or API key is required.
docker compose up --build
```

- Compose runs the seed job first, then the backend, then the frontend. Seeding
  is idempotent and skips when the data volume already has stations.
- `env HISTORY_DAYS=2 docker compose up --build` uses less synthetic history
  for a faster first seed.
- Set `FRONTEND_PORT` to change the host port, for example
  `FRONTEND_PORT=8090 docker compose up --build`.
- Frontend: http://localhost:8080
- Backend readiness: http://localhost:5000/api/ready

Use `docker compose down` to stop the services. `docker compose down -v`
deletes the data volume. If the seed job reports an old-schema database,
follow the instructions in its error; the usual fix is `docker compose down -v`
and then `docker compose up --build` to seed a clean volume.

## What's in each image

**`server/Dockerfile`** — single stage. `better-sqlite3` is a native addon;
the image uses `node:22-bookworm-slim` (glibc, not Alpine/musl) so its
prebuilt binary installs without needing a C++ toolchain. It runs as the
unprivileged `node` user.

**`frontend/Dockerfile`** — two stages:

1. **builder**: full `npm ci` + `npm run build`. This produces
   `dist/client` (static assets) and `dist/server` (the SSR entrypoint).
   Nitro's `node-server` preset traces and inlines the dependencies that
   entrypoint actually needs, so...
2. **runtime**: ...the final image copies _only_ `dist/` on top of a bare
   `node:22-bookworm-slim` — no `node_modules`, no source, no dev
   dependencies. Small image, nothing in it that isn't needed at runtime.

## Persisting data

The SQLite DB and the Open Charge Map response cache both live under
`/app/data` inside the `backend` container (via the `DATA_DIR` env var —
see `server/src/db/index.js`), which `docker-compose.yml` mounts as a named
volume (`backend-data`). That means:

- Restarting or rebuilding the backend container keeps existing station
  data and crowdsourced reports.
- The seed job copies the committed caches into the volume when they are not
  already present, and seeds from those caches without requiring an API key.

## Deploying somewhere other than localhost

`VITE_API_BASE` is baked into the frontend's client bundle at _build_ time
(browsers can't read server-side env vars at runtime). If the frontend and
backend won't both be reachable at `localhost` — e.g. a real server with a
public domain — pass it as a build arg:

```sh
docker build --build-arg VITE_API_BASE=https://api.yourdomain.com -f frontend/Dockerfile -t ev-frontend frontend
```

and make sure the backend's CORS (`server/src/index.js`, currently
allow-all via the `cors` package's defaults) and published port match.
Compose accepts the same setting from the environment, defaulting to
`http://localhost:5000`. An empty value is only appropriate when the frontend
serves `/api` from the same domain:

```sh
VITE_API_BASE= docker compose build frontend
```

After building with the default, verify the client bundle includes the local
API address:

```sh
docker compose build frontend && docker compose run --rm --no-deps --entrypoint sh frontend -c "grep -R -F 'http://localhost:5000' /app/dist/client"
```

## Running one container without Compose

Useful while learning the individual `docker build`/`docker run` commands
rather than going straight to Compose:

```sh
docker build -t ev-backend ./server
docker volume create ev-backend-data
docker run --rm -v ev-backend-data:/app/data ev-backend sh -c "cp -n src/db/ocm-raw-cache.json src/db/overpass-cache.json /app/data/ && node src/db/seed.js"
docker run --rm -p 5000:5000 -v ev-backend-data:/app/data ev-backend

docker build -t ev-frontend -f frontend/Dockerfile frontend
docker run --rm -p 8080:3000 ev-frontend
```
