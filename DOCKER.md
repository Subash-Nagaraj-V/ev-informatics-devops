# Running this project with Docker

This repo is two independent services, each with its own image:

- **`server/`** — Express + SQLite API (real India charging-station data,
  the live-status simulator, crowdsourced reports).
- **root (`/`)** — the TanStack Start frontend, server-rendered by a small
  Node process (Nitro's `node-server` build — see `vite.config.ts`).

They don't talk to each other inside Docker's network — the **browser**
calls the backend directly at its published port (`src/lib/api.ts`'s
`API_BASE`, default `http://localhost:5000`). So this is "two sibling
containers on one host," not a service mesh — the simplest topology that's
actually correct here, and a reasonable base if you later want to explore a
reverse proxy, an internal Docker network, or moving this to Kubernetes.

## Quick start

```sh
# 1. one-time: create server/.env with your Open Charge Map key
cp server/.env.example server/.env
# edit server/.env and fill in OCM_API_KEY

# 2. build and run both containers
docker compose up --build
```

- Frontend: http://localhost:8080
- Backend health check: http://localhost:5000/api/health

First boot re-seeds ~1,900 real stations from Open Charge Map (or from the
cached copy — see below), which takes a little while. Watch for `Server
listening on port 5000` in the logs.

Stop everything with `Ctrl+C`, or `docker compose down` from another
terminal. Add `-v` (`docker compose down -v`) to also delete the persisted
database volume and force a full reseed next time.

## What's in each image

**`server/Dockerfile`** — single stage. `better-sqlite3` is a native addon;
the image uses `node:22-bookworm-slim` (glibc, not Alpine/musl) so its
prebuilt binary installs without needing a C++ toolchain.

**`Dockerfile`** (frontend, root) — two stages:

1. **builder**: full `npm install` + `npm run build`. This produces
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
- If Open Charge Map is unreachable on startup, the server falls back to
  the cached copy in that same volume instead of failing to boot.

## Deploying somewhere other than localhost

`VITE_API_BASE` is baked into the frontend's client bundle at _build_ time
(browsers can't read server-side env vars at runtime). If the frontend and
backend won't both be reachable at `localhost` — e.g. a real server with a
public domain — pass it as a build arg:

```sh
docker build --build-arg VITE_API_BASE=https://api.yourdomain.com -t ev-frontend .
```

and make sure the backend's CORS (`server/src/index.js`, currently
allow-all via the `cors` package's defaults) and published port match.

## Running one container without Compose

Useful while learning the individual `docker build`/`docker run` commands
rather than going straight to Compose:

```sh
docker build -t ev-backend ./server
docker run --rm -p 5000:5000 --env-file server/.env -v ev-backend-data:/app/data ev-backend

docker build -t ev-frontend .
docker run --rm -p 8080:3000 ev-frontend
```
