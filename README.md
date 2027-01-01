# EV Charging Informatics Platform
[![CI](https://github.com/Subash-Nagaraj-V/ev-informatics-devops/actions/workflows/ci.yml/badge.svg)](https://github.com/Subash-Nagaraj-V/ev-informatics-devops/actions/workflows/ci.yml)


An EV charging station map and trip planner for India.
It combines local data, status reports, wait-time predictions, and routing.

## Features

- Maps real Indian charging stations.
- Simulates live occupancy and tracks status history.
- Predicts wait times from historical patterns.
- Plans routes with range and charging corridor filters.
- Supports crowd-sourced status reports and confirmations.

## Run locally

Clone the repository, then run the backend setup:

```bash
cd server && npm ci && npm run seed && npm start
```

In a second terminal, install and run the frontend:

```bash
cd frontend && npm ci && npm run dev
```

## Docker

```bash
docker compose up --build
```

## Tests

```bash
cd frontend && npm run check
cd server && npm test
```

For browser tests or screenshots:

```bash
cd frontend && npm run e2e:install
cd frontend && npm run e2e
cd frontend && npm run shots
```

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [Design](docs/DESIGN.md)
- [Deployment](docs/DEPLOY.md)
- [Docker](docs/DOCKER.md)

## Data

- Station data is from Open Charge Map and licensed under CC BY 4.0.
- Map and amenity data use OpenStreetMap contributors.
- Live status and status history are simulated unless a driver reports status.
- Open Charge Map queries are capped at 2,000 records.

## DevOps results

- CI blocks merges on failed tests, leaked secrets or fixable high/critical image vulnerabilities.
- Jenkins deploys each commit on `main` to a local Kubernetes (kind) cluster.
- A broken release was rolled back automatically.
- Frontend rolling restart: 215 requests, 0 failures.
- Backend outage detected by a Prometheus alert: [incident report](docs/INCIDENT-001.md).
