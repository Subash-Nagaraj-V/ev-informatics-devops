# Incident 001: backend unavailable (planned failure test)

Date: 2027-01-01. Local time (IST), accurate to about 15 s.

| Time | Event |
|---|---|
| 15:24:01 | Prometheus first saw the backend down |
| 15:35:21 | BackendDown alert fired |
| 15:36:46 | Backend scraped successfully again |

Downtime seen by monitoring: 765 s. Time to alert: 680 s.

## Cause
Backend deliberately scaled to 0 replicas to test detection.

## Impact
The API was unavailable, so station data could not be loaded.

## Detection and fix
Scrapes run every 15 s and the alert waits 1 minute. Fixed by scaling back to 1 replica.

## Gaps and next actions
- No notification is sent: add Alertmanager.
- One backend replica (SQLite) means a backend failure is an outage: consider PostgreSQL.
