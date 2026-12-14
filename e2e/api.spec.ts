import { expect, test } from "@playwright/test";
import { API } from "./helpers";

interface Station {
  id: string;
  supportedVehicles?: unknown;
}

interface StationMeta {
  totalStations: number;
}

interface Prediction {
  estimatedWaitMinutes: number;
  confidence: number;
}

interface RouteStation {
  alongRouteKm: number;
}

test("health and readiness endpoints report a running seeded API", async ({ request }) => {
  const health = await request.get(`${API}/api/health`);
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toEqual({ status: "ok" });

  const ready = await request.get(`${API}/api/ready`);
  expect(ready.ok()).toBeTruthy();
  expect(await ready.json()).toEqual({ status: "ready" });
});

test("meta matches the seeded station response shape", async ({ request }) => {
  const [metaResponse, stationsResponse] = await Promise.all([
    request.get(`${API}/api/meta`),
    request.get(`${API}/api/stations`),
  ]);
  expect(metaResponse.ok()).toBeTruthy();
  expect(stationsResponse.ok()).toBeTruthy();

  const meta = (await metaResponse.json()) as StationMeta;
  const stations = (await stationsResponse.json()) as Station[];
  expect(meta.totalStations).toBe(stations.length);
  expect(meta.totalStations).toBeGreaterThan(1800);
  expect(stations.every((station) => !("supportedVehicles" in station))).toBeTruthy();
});

test("metrics and station prediction endpoints return expected data", async ({ request }) => {
  const metrics = await request.get(`${API}/metrics`);
  expect(metrics.status()).toBe(200);
  expect(await metrics.text()).toContain("http_request_duration_seconds");

  const stationsResponse = await request.get(`${API}/api/stations`);
  const stations = (await stationsResponse.json()) as Station[];
  const predictionResponse = await request.get(`${API}/api/predict/${stations[0].id}`);
  expect(predictionResponse.ok()).toBeTruthy();
  const prediction = (await predictionResponse.json()) as Prediction;
  expect(typeof prediction.estimatedWaitMinutes).toBe("number");
  expect(typeof prediction.confidence).toBe("number");
});

test("route stations are returned in along-route order", async ({ request }) => {
  const response = await request.post(`${API}/api/route-stations`, {
    data: {
      startLat: 13.0827,
      startLng: 80.2707,
      endLat: 12.9716,
      endLng: 77.5946,
    },
  });
  expect(response.ok()).toBeTruthy();
  const stations = (await response.json()) as RouteStation[];
  expect(stations.length).toBeGreaterThan(0);
  expect(stations.map((station) => station.alongRouteKm)).toEqual(
    [...stations.map((station) => station.alongRouteKm)].sort((a, b) => a - b),
  );
});
