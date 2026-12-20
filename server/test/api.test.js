import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { after, before, test } from "node:test";

const SERVER_DIR = process.cwd();
const DB_SOURCE_DIR = path.join(SERVER_DIR, "src", "db");
const tempDirs = [];
const childProcesses = [];
const servers = [];

let seededServer;
let baseUrl;
let firstStationId;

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
    ...env,
    DATA_DIR: dataDir,
    PORT: String(port),
    ENABLE_SIMULATOR: "false",
    OCM_API_KEY: "",
    CORS_ORIGIN: "",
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

test("GET /api/ready reports the seeded database ready", async () => {
  const response = await fetch(`${baseUrl}/api/ready`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ready" });
});

test("stations and meta return the seeded station count", async () => {
  const response = await fetch(`${baseUrl}/api/stations`);
  assert.equal(response.status, 200);
  const stations = await response.json();
  assert.ok(Array.isArray(stations));
  assert.ok(stations.length > 1800, `expected more than 1800 stations, got ${stations.length}`);
  assert.ok(stations.every((station) => !Object.hasOwn(station, "supportedVehicles")));
  firstStationId = stations[0].id;

  const metaResponse = await fetch(`${baseUrl}/api/meta`);
  assert.equal(metaResponse.status, 200);
  const meta = await metaResponse.json();
  assert.equal(meta.totalStations, stations.length);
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
