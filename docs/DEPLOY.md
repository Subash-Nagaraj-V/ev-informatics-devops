# Deployment

1. Create a small Ubuntu VM and open only TCP ports 22, 80, and 443.
   Allow SSH only with SSH keys, and disable password authentication.
2. Install Docker Engine and the Docker Compose plugin using Docker's
   Ubuntu packages. Add the deployment user to the `docker` group.
3. Clone the private repository with a read-only deploy key:

   ```bash
   git clone git@github.com:Subash-Nagaraj-V/ev-informatics.git
   cd ev-informatics
   ```

4. Copy the environment template, restrict it, and fill in real values:

   ```bash
   cp deploy/.env.production.example deploy/.env.production
   chmod 600 deploy/.env.production
   ```

5. Create a free DuckDNS subdomain and point its IP address at the VM.
6. Start the production stack:

   ```bash
   docker compose -f deploy/docker-compose.prod.yml \
     --env-file deploy/.env.production up -d --build
   ```

7. Verify the public endpoints:

   ```bash
   curl https://$SITE_DOMAIN/api/health
   curl https://$SITE_DOMAIN/api/ready
   curl https://$SITE_DOMAIN/metrics
   ```

   `/api/health` and `/api/ready` must succeed. `/metrics` must return 404.

8. Schedule `deploy/backup.sh` with cron. For example, run it every day:

   ```bash
   0 3 * * * /absolute/path/to/ev-informatics/deploy/backup.sh
   ```

9. Update a running deployment:

   ```bash
   git pull --ff-only
   docker compose -f deploy/docker-compose.prod.yml \
     --env-file deploy/.env.production up -d --build
   ```

## Deploying on Render (free)

Create two web services from this repository's `main` branch.

**Backend service**

- Root directory: `server`
- Build command: `npm ci && npm run seed`
- Start command: `npm start`
- Environment: `NODE_VERSION=22`, `NODE_ENV=production`, `TZ=Asia/Kolkata`,
  `TRUST_PROXY=1`, `REPORT_SALT`, `NOMINATIM_CONTACT_EMAIL`, and
  `CORS_ORIGIN` set to the frontend service address.

**Frontend service**

- Root directory: `frontend`
- Build command: `npm ci && npm run build`
- Start command: `node dist/server/index.mjs`
- Environment: `NODE_VERSION=22` and `VITE_API_BASE` set to the backend service
  address.

Free services sleep after 15 idle minutes. The database resets on restart or
redeploy, so driver reports are lost. Station status is simulated; people
sharing one IP count as one reporter, and GPS coordinates can be faked.
Backups contain report data, so copy them off the server and encrypt them.

## Security checklist

- Keep the host firewall enabled and allow only ports 22, 80, and 443.
- Enable automatic Ubuntu security updates.
- Do not publish backend or frontend container ports outside Caddy.
- Never commit `deploy/.env.production` or any other environment secret.
- Keep the repository private.

## Configuration

Run `openssl rand -hex 32` to generate secrets.

| Name | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Port the server listens on. |
| `NODE_ENV` | `development` | Runtime mode; production also protects metrics. |
| `DATA_DIR` | Database: `server/`; caches: `server/src/db/` | Shared database and cache directory when explicitly set. |
| `CORS_ORIGIN` | Unset (development: open; production: same-origin only) | Comma-separated allowed browser origins; `*` explicitly allows all origins. |
| `TRUST_PROXY` | Off | Proxy hops or Express proxy trust setting. |
| `REPORT_SALT` | Unset | Secret appended to report-device IP hashes. |
| `METRICS_TOKEN` | Unset | Bearer token required for `/metrics` in production. |
| `GEOCODER_URL` | Nominatim search URL | Nominatim-compatible server search endpoint. |
| `ENABLE_SIMULATOR` | `true` | Set to `false` or `0` to disable simulation and retention. |
| `EVENT_RETENTION_DAYS` | `28` | Number of days of status events to retain. |
| `HISTORY_DAYS` | `28` | Synthetic history days for seeding, from 1 to 365. |
| `OCM_API_KEY` | Optional | Fetches fresh data; otherwise seeding uses cache. |
| `NOMINATIM_CONTACT_EMAIL` | Unset | Contact email included with Nominatim requests. |
| `ALLOW_SCHEMA_RESET` | Unset | Set true to reset an old stations schema. |
| `VITE_API_BASE` | `http://localhost:5000` | Frontend API base URL. |
| `VITE_OSRM_URL` | OSRM demo route URL | Trip-planner routing API base. |
| `VITE_TILE_URL` | OpenStreetMap tile URL | Street-map tile URL. |
| `VITE_TILE_ATTRIBUTION` | OpenStreetMap contributors | Street-map attribution text. |
| `TZ` | Unset | Container and process timezone. |

The production environment also uses `SITE_DOMAIN`,
`NOMINATIM_CONTACT_EMAIL`, and `HISTORY_DAYS`.

## Known limits

Public OpenStreetMap tile, Nominatim, and OSRM services have usage limits.
A hosted provider with a key is needed for real traffic.
Check the free-tier terms of any host before signing up.
