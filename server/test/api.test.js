import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { get as httpGet } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { after, before, test } from "node:test";
import { getIndiaTimeParts } from "../src/services/statusPatterns.js";

const SERVER_DIR = process.cwd();
const DB_SOURCE_DIR = path.join(SERVER_DIR, "src", "db");
const tempDirs = [];
const childProcesses = [];
const servers = [];

let seededServer;
let baseUrl;
let reportServer;
let reportBaseUrl;
let firstStationId;
let firstStation;
let seededDataDir;

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ev-informatics-api-test-"));
  tempDirs.push(dir);
  return dir;
}

function waitForExit(proc) {
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return Promise.resolve(proc.exitCode);
  }
  return new Promise((resolve) => proc.once("close", (code) => resolve(code)));
}

async function startServer({ dataDir, port, env = {} }) {
  const serverEnv = {
    ...process.env,
    NODE_ENV: "test",
    METRICS_TOKEN: "",
    ...env,
    DATA_DIR: dataDir,
    PORT: String(port),
    ENABLE_SIMULATOR: "false",
    OCM_API_KEY: "",
    CORS_ORIGIN: env.CORS_ORIGIN ?? "",
  };
  if (env.TRUST_PROXY === null) delete serverEnv.TRUST_PROXY;

  const proc = spawn(process.execPath, ["src/index.js"], {
    cwd: SERVER_DIR,
    env: serverEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  childProcesses.push(proc);

  let stdout = "";
  let stderr = "";
  proc.stdout.setEncoding("utf8");
  proc.stderr.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  proc.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  const exited = waitForExit(proc);
  let stopPromise;
  const handle = {
    proc,
    stop() {
      if (!stopPromise) {
        if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGTERM");
        stopPromise = exited;
      }
      return stopPromise;
    },
  };

  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        callback(value);
      };
      const timeout = setTimeout(
        () =>
          finish(
            reject,
            new Error(
              `Server did not start within 15 seconds. stdout: ${stdout}\nstderr: ${stderr}`,
            ),
          ),
        15_000,
      );

      proc.stdout.on("data", () => {
        if (stdout.includes("Server listening")) finish(resolve);
      });
      proc.once("error", (error) => finish(reject, error));
      proc.once("close", (code) => {
        finish(
          reject,
          new Error(`Server exited before starting with code ${code}. stderr: ${stderr}`),
        );
      });
    });
  } catch (error) {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGTERM");
    throw error;
  }

  servers.push(handle);
  return handle;
}

function randomPort() {
  return 5100 + Math.floor(Math.random() * 500);
}

before(async () => {
  const dataDir = makeTempDir();
  seededDataDir = dataDir;
  for (const filename of ["ocm-raw-cache.json", "overpass-cache.json"]) {
    fs.copyFileSync(path.join(DB_SOURCE_DIR, filename), path.join(dataDir, filename));
  }

  const seedResult = spawnSync(process.execPath, ["src/db/seed.js"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      HISTORY_DAYS: "1",
      OCM_API_KEY: "",
    },
    encoding: "utf8",
    timeout: 45_000,
  });
  assert.equal(
    seedResult.status,
    0,
    `Seed failed with status ${seedResult.status}:\n${seedResult.stderr}\n${seedResult.stdout}`,
  );

  const port = randomPort();
  seededServer = await startServer({ dataDir, port });
  baseUrl = `http://127.0.0.1:${port}`;

  const reportPort = randomPort();
  reportServer = await startServer({
    dataDir,
    port: reportPort,
    env: { TRUST_PROXY: "1", REPORT_SALT: "test-report-salt" },
  });
  reportBaseUrl = `http://127.0.0.1:${reportPort}`;
});

after(async () => {
  try {
    if (seededServer) {
      const exitCode = await seededServer.stop();
      assert.equal(exitCode, 0, "seeded server should shut down gracefully on SIGTERM");
    }
    for (const server of servers) {
      if (server !== seededServer) await server.stop();
    }
  } finally {
    for (const proc of childProcesses) {
      if (proc.exitCode === null && proc.signalCode === null) {
        proc.kill("SIGTERM");
        await waitForExit(proc);
      }
    }
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("GET /api/health returns ok", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("GET /metrics exposes Prometheus and default process metrics", async () => {
  const response = await fetch(`${baseUrl}/metrics`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/plain\b/);
  const metrics = await response.text();
  assert.ok(metrics.includes("http_request_duration_seconds"));
  assert.ok(metrics.includes("process_cpu_user_seconds_total"));
});

test("production metrics require a configured bearer token", async () => {
  const noTokenDir = makeTempDir();
  const noTokenPort = randomPort();
  const noTokenServer = await startServer({
    dataDir: noTokenDir,
    port: noTokenPort,
    env: { NODE_ENV: "production", METRICS_TOKEN: "" },
  });
  const noTokenResponse = await fetch(`http://127.0.0.1:${noTokenPort}/metrics`);
  assert.equal(noTokenResponse.status, 404);

  const tokenDir = makeTempDir();
  const tokenPort = randomPort();
  const tokenServer = await startServer({
    dataDir: tokenDir,
    port: tokenPort,
    env: { NODE_ENV: "production", METRICS_TOKEN: "metrics-test-secret" },
  });
  const metricsUrl = `http://127.0.0.1:${tokenPort}/metrics`;
  const unauthorizedResponse = await fetch(metricsUrl);
  assert.equal(unauthorizedResponse.status, 401);
  const authorizedResponse = await fetch(metricsUrl, {
    headers: { Authorization: "Bearer metrics-test-secret" },
  });
  assert.equal(authorizedResponse.status, 200);
  await Promise.all([noTokenServer.stop(), tokenServer.stop()]);
});

test("production without CORS_ORIGIN sends no CORS allow-origin header", async () => {
  const dataDir = makeTempDir();
  const port = randomPort();
  const server = await startServer({
    dataDir,
    port,
    env: { NODE_ENV: "production", CORS_ORIGIN: "" },
  });
  const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
    headers: { Origin: "https://untrusted.example" },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  await server.stop();
});

test("GET /api/ready reports the seeded database ready", async () => {
  const response = await fetch(`${baseUrl}/api/ready`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ready" });
});

test("stations and meta return the seeded station count", async () => {
  const response = await fetch(`${baseUrl}/api/stations`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-cache");
  const etag = response.headers.get("etag");
  assert.ok(etag);
  const conditionalResponse = await new Promise((resolve, reject) => {
    const request = httpGet(
      `${baseUrl}/api/stations`,
      { headers: { "If-None-Match": etag } },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res));
      },
    );
    request.on("error", reject);
  });
  assert.equal(conditionalResponse.statusCode, 304);
  const stations = await response.json();
  assert.ok(Array.isArray(stations));
  assert.ok(stations.length > 1800, `expected more than 1800 stations, got ${stations.length}`);
  assert.ok(stations.every((station) => !Object.hasOwn(station, "supportedVehicles")));
  firstStation = stations[0];
  firstStationId = firstStation.id;

  const metaResponse = await fetch(`${baseUrl}/api/meta`);
  assert.equal(metaResponse.status, 200);
  assert.equal(metaResponse.headers.get("cache-control"), "no-cache");
  assert.ok(metaResponse.headers.get("etag"));
  const meta = await metaResponse.json();
  assert.equal(meta.totalStations, stations.length);
});

test("GET /api/stations is gzip-compressed when requested", async () => {
  const response = await new Promise((resolve, reject) => {
    const req = httpGet(
      `${baseUrl}/api/stations`,
      { headers: { "Accept-Encoding": "gzip" } },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res));
      },
    );
    req.on("error", reject);
  });
  assert.equal(response.headers["content-encoding"], "gzip");
});

test("getIndiaTimeParts uses Asia/Kolkata across UTC day boundaries", () => {
  const originalTimezone = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    assert.deepEqual(getIndiaTimeParts(new Date("2026-12-23T20:00:00Z")), {
      hourOfDay: 1,
      dayOfWeek: 4,
    });
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
});

test("POST /api/route-stations returns stations ordered along the route", async () => {
  const response = await fetch(`${baseUrl}/api/route-stations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      startLat: 13.0827,
      startLng: 80.2707,
      endLat: 12.9716,
      endLng: 77.5946,
    }),
  });
  assert.equal(response.status, 200);
  const stations = await response.json();
  assert.ok(Array.isArray(stations));
  assert.ok(stations.length > 0, "expected stations along the route");
  for (let index = 1; index < stations.length; index += 1) {
    assert.ok(
      stations[index - 1].alongRouteKm <= stations[index].alongRouteKm,
      "route stations should be sorted by alongRouteKm",
    );
  }
});

async function fetchRouteStationsForBuffer(bufferKm) {
  const body = {
    startLat: 13.0827,
    startLng: 80.2707,
    endLat: 12.9716,
    endLng: 77.5946,
  };
  if (bufferKm !== undefined) body.bufferKm = bufferKm;

  const response = await fetch(`${baseUrl}/api/route-stations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, 200);
  return response.json();
}

test("POST /api/route-stations clamps bufferKm to 50 km", async () => {
  const [maximum, oversized] = await Promise.all([
    fetchRouteStationsForBuffer(50),
    fetchRouteStationsForBuffer(100000),
  ]);
  assert.equal(oversized.length, maximum.length);
});

test("POST /api/route-stations defaults invalid bufferKm to 7 km", async () => {
  const [defaultStations, invalidStations] = await Promise.all([
    fetchRouteStationsForBuffer(undefined),
    fetchRouteStationsForBuffer("abc"),
  ]);
  assert.equal(invalidStations.length, defaultStations.length);
});

test("a larger route-station corridor never returns fewer stations", async () => {
  const [narrow, wide] = await Promise.all([
    fetchRouteStationsForBuffer(7),
    fetchRouteStationsForBuffer(25),
  ]);
  assert.ok(wide.length >= narrow.length);
});

test("POST /api/route-stations rejects paths over 2000 points", async () => {
  const response = await fetch(`${baseUrl}/api/route-stations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      startLat: 13.0827,
      startLng: 80.2707,
      endLat: 12.9716,
      endLng: 77.5946,
      path: Array.from({ length: 3000 }, () => [13, 80]),
    }),
  });
  assert.equal(response.status, 400);
  assert.ok((await response.json()).error);
});

test("POST /api/route-stations rejects malformed path points", async () => {
  const response = await fetch(`${baseUrl}/api/route-stations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      startLat: 13.0827,
      startLng: 80.2707,
      endLat: 12.9716,
      endLng: 77.5946,
      path: [null, null],
    }),
  });
  assert.equal(response.status, 400);
  assert.ok((await response.json()).error);
});

async function submitStatusReport(forwardedIp, status, station = firstStation) {
  return fetch(`${reportBaseUrl}/api/stations/${encodeURIComponent(station.id)}/report`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": forwardedIp,
    },
    body: JSON.stringify({ status, lat: station.lat, lng: station.lng }),
  });
}

test("status reports share a 10-per-minute IP limit", async () => {
  for (let requestNumber = 1; requestNumber <= 12; requestNumber += 1) {
    const response = await submitStatusReport("198.51.100.10", "Available");
    if (requestNumber <= 10) {
      assert.equal(response.status, 200);
      continue;
    }
    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), {
      error: "Too many reports. Please wait a minute.",
    });
  }

  const confirmResponse = await fetch(
    `${reportBaseUrl}/api/stations/${encodeURIComponent(firstStationId)}/confirm`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "198.51.100.10",
      },
      body: JSON.stringify({ lat: firstStation.lat, lng: firstStation.lng }),
    },
  );
  assert.equal(confirmResponse.status, 429);
  assert.deepEqual(await confirmResponse.json(), {
    error: "Too many reports. Please wait a minute.",
  });
});

test("repeat status reports from one IP do not form consensus", async () => {
  const first = await submitStatusReport("198.51.100.20", "Fault");
  assert.equal(first.status, 200);
  const firstResult = await first.json();
  assert.equal(firstResult.outcome, "created");
  assert.equal(firstResult.isConsensus, false);
  assert.equal(firstResult.appliedStatus, "Fault");

  const repeat = await submitStatusReport("198.51.100.20", "Offline");
  assert.equal(repeat.status, 200);
  const repeatResult = await repeat.json();
  assert.equal(repeatResult.outcome, "updated");
  assert.equal(repeatResult.isConsensus, false);
  assert.equal(repeatResult.appliedStatus, "Offline");

  const unchanged = await submitStatusReport("198.51.100.20", "Offline");
  assert.equal(unchanged.status, 200);
  assert.equal((await unchanged.json()).outcome, "unchanged");

  const database = new Database(path.join(seededDataDir, "data.db"), { readonly: true });
  try {
    const report = database
      .prepare(
        "SELECT COUNT(*) AS count, MAX(status) AS status, MAX(userLat) AS userLat, MAX(userLng) AS userLng, MAX(distanceMeters) AS distanceMeters FROM station_reports WHERE stationId = ? AND type = 'report' AND reporter_hash = ?",
      )
      .get(
        firstStationId,
        createHash("sha256").update("198.51.100.20test-report-salt").digest("hex"),
      );
    assert.equal(report.count, 1);
    assert.equal(report.status, "Offline");
    assert.ok(report.userLat === null || report.userLat === 0);
    assert.ok(report.userLng === null || report.userLng === 0);
    assert.equal(Number.isInteger(report.distanceMeters), true);
  } finally {
    database.close();
  }
});

test("confirming twice from one IP counts only once", async () => {
  const stationResponse = await fetch(
    `${reportBaseUrl}/api/stations/${encodeURIComponent(firstStationId)}`,
  );
  const station = await stationResponse.json();
  const url = `${reportBaseUrl}/api/stations/${encodeURIComponent(firstStationId)}/confirm`;
  const options = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": "198.51.100.21",
    },
    body: JSON.stringify({ lat: firstStation.lat, lng: firstStation.lng }),
  };
  const first = await fetch(url, options);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).outcome, "created");
  const second = await fetch(url, options);
  assert.equal(second.status, 200);
  const secondResult = await second.json();
  assert.equal(secondResult.outcome, "unchanged");
  assert.equal(secondResult.confidence.count, 1);
  const sameStatusReport = await submitStatusReport("198.51.100.21", station.currentStatus);
  assert.equal((await sameStatusReport.json()).outcome, "unchanged");
  const database = new Database(path.join(seededDataDir, "data.db"), { readonly: true });
  try {
    const report = database
      .prepare(
        "SELECT COUNT(*) AS count, MAX(userLat) AS userLat, MAX(userLng) AS userLng FROM station_reports WHERE stationId = ? AND reporter_hash = ?",
      )
      .get(
        firstStationId,
        createHash("sha256").update("198.51.100.21test-report-salt").digest("hex"),
      );
    assert.equal(report.count, 1);
    assert.ok(report.userLat === null || report.userLat === 0);
    assert.ok(report.userLng === null || report.userLng === 0);
  } finally {
    database.close();
  }
});

test("status reports reject coordinates outside India's rough bounds", async () => {
  const response = await fetch(
    `${reportBaseUrl}/api/stations/${encodeURIComponent(firstStationId)}/report`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "198.51.100.25",
      },
      body: JSON.stringify({ status: "Available", lat: 38, lng: firstStation.lng }),
    },
  );
  assert.equal(response.status, 400);
  assert.ok((await response.json()).error);
});

test("status reports from two forwarded IPs form consensus", async () => {
  const database = new Database(path.join(seededDataDir, "data.db"), { readonly: true });
  let consensusStation;
  try {
    consensusStation = database
      .prepare("SELECT id, lat, lng FROM stations WHERE id != ? ORDER BY id LIMIT 1")
      .get(firstStationId);
  } finally {
    database.close();
  }

  const first = await submitStatusReport("198.51.100.30", "Offline", consensusStation);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).isConsensus, false);

  const second = await submitStatusReport("198.51.100.31", "Offline", consensusStation);
  assert.equal(second.status, 200);
  assert.equal((await second.json()).isConsensus, true);

  const hashDatabase = new Database(path.join(seededDataDir, "data.db"), { readonly: true });
  try {
    const storedHash = hashDatabase
      .prepare(
        "SELECT reporter_hash FROM station_reports WHERE stationId = ? AND type = 'report' ORDER BY id DESC LIMIT 1",
      )
      .get(consensusStation.id).reporter_hash;
    const expectedHash = createHash("sha256")
      .update("198.51.100.31test-report-salt")
      .digest("hex");
    assert.equal(storedHash, expectedHash);
  } finally {
    hashDatabase.close();
  }
});

test("GET /api/predict/:id returns numeric prediction fields", async () => {
  assert.ok(firstStationId, "station list test should set a station ID first");
  const response = await fetch(`${baseUrl}/api/predict/${encodeURIComponent(firstStationId)}`);
  assert.equal(response.status, 200);
  const prediction = await response.json();
  assert.equal(typeof prediction.estimatedWaitMinutes, "number");
  assert.equal(typeof prediction.confidence, "number");
});

test("GET /api/geocode rate limits after 30 requests", async () => {
  for (let requestNumber = 1; requestNumber <= 30; requestNumber += 1) {
    const response = await fetch(`${baseUrl}/api/geocode?q=a`);
    assert.equal(response.status, 200, `request ${requestNumber} should not be rate limited`);
    assert.deepEqual(await response.json(), []);
  }

  const limitedResponse = await fetch(`${baseUrl}/api/geocode?q=a`);
  assert.equal(limitedResponse.status, 429);
  assert.ok(limitedResponse.headers.get("retry-after"));
});

test("geocode suggestions use the local city list without contacting Nominatim", async () => {
  const dataDir = makeTempDir();
  const port = randomPort();
  const server = await startServer({
    dataDir,
    port,
    env: { GEOCODER_URL: "http://127.0.0.1:1/search" },
  });
  const response = await fetch(`http://127.0.0.1:${port}/api/geocode?q=Vellore&mode=suggest`);
  assert.equal(response.status, 200);
  const places = await response.json();
  assert.ok(places.some((place) => place.label.startsWith("Vellore")));
  await server.stop();
});

test("empty database is not ready and returns no stations", async () => {
  const dataDir = makeTempDir();
  const port = randomPort();
  const server = await startServer({ dataDir, port });
  const emptyBaseUrl = `http://127.0.0.1:${port}`;

  const readyResponse = await fetch(`${emptyBaseUrl}/api/ready`);
  assert.equal(readyResponse.status, 503);
  assert.deepEqual(await readyResponse.json(), { status: "not-seeded" });

  const stationsResponse = await fetch(`${emptyBaseUrl}/api/stations`);
  assert.equal(stationsResponse.status, 200);
  assert.deepEqual(await stationsResponse.json(), []);
});

test("TRUST_PROXY=1 rate limits forwarded clients independently", async () => {
  const dataDir = makeTempDir();
  const port = randomPort();
  const server = await startServer({ dataDir, port, env: { TRUST_PROXY: "1" } });
  const serverUrl = `http://127.0.0.1:${port}/api/geocode?q=a`;

  for (let client = 1; client <= 35; client += 1) {
    const response = await fetch(serverUrl, {
      headers: { "X-Forwarded-For": `10.0.0.${client}` },
    });
    assert.notEqual(response.status, 429, `forwarded client ${client} should not be rate limited`);
    await response.text();
  }
});

test("without TRUST_PROXY, forwarded clients share the rate limit", async () => {
  const dataDir = makeTempDir();
  const port = randomPort();
  const server = await startServer({ dataDir, port, env: { TRUST_PROXY: null } });
  const serverUrl = `http://127.0.0.1:${port}/api/geocode?q=a`;
  let wasRateLimited = false;

  for (let client = 1; client <= 35; client += 1) {
    const response = await fetch(serverUrl, {
      headers: { "X-Forwarded-For": `10.0.0.${client}` },
    });
    if (response.status === 429) wasRateLimited = true;
    await response.text();
  }

  assert.ok(wasRateLimited, "requests should be rate limited using the shared direct-client IP");
});

test("old-schema database prevents server startup", async () => {
  const dataDir = makeTempDir();
  const database = new Database(path.join(dataDir, "data.db"));
  database.exec("CREATE TABLE stations (id TEXT PRIMARY KEY, supportedVehicles TEXT)");
  database.close();

  const proc = spawn(process.execPath, ["src/index.js"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      PORT: String(randomPort()),
      ENABLE_SIMULATOR: "false",
      OCM_API_KEY: "",
      CORS_ORIGIN: "",
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  childProcesses.push(proc);
  proc.stderr.setEncoding("utf8");
  let stderr = "";
  proc.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  const exitCode = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Old-schema server did not exit in time")),
      15_000,
    );
    proc.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    proc.once("close", (code) => {
      clearTimeout(timeout);
      resolve(code);
    });
  });

  assert.equal(exitCode, 1);
  assert.match(stderr, /old schema/i);
});
