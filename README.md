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

## DevOps architecture

```mermaid
flowchart LR
  Dev[Developer] -->|pull request| GH[GitHub]
  GH --> CI[GitHub Actions: test, lint, scan, build]
  CI -->|main only| REG[GitHub Container Registry]
  J[Jenkins on laptop] -->|polls main| GH
  J -->|kubectl apply, rollback on failure| K
  REG -->|image pull| K
  subgraph K[kind cluster]
    FE[Frontend x2]
    BE[Backend x1 + SQLite volume]
    P[Prometheus] -->|scrapes| BE
  end
```

## Run on Kubernetes

Needs Docker, kind and kubectl.

```bash
kind create cluster --name ev
kubectl create secret generic metrics-token --from-literal=token="$(openssl rand -hex 32)"
kubectl apply -k k8s/base
kubectl apply -k k8s/monitoring
kubectl rollout status deploy/backend
kubectl port-forward svc/backend 5000:5000 &
kubectl port-forward svc/frontend 8090:3000 &
kubectl port-forward deploy/prometheus 9090:9090 &
```

App: http://localhost:8090/map. Alerts: http://localhost:9090/alerts
