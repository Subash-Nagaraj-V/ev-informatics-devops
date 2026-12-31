import "dotenv/config";
import { createHash, timingSafeEqual } from "node:crypto";
import express from "express";
import cors from "cors";
import compression from "compression";
import { db } from "./db/index.js";
import stationsRouter from "./routes/stations.js";
import predictRouter from "./routes/predict.js";
import routeStationsRouter from "./routes/routeStations.js";
import metaRouter from "./routes/meta.js";
import geocodeRouter from "./routes/geocode.js";
import { startSimulator } from "./services/simulator.js";
import { startRetention } from "./services/retention.js";
import { metricsHandler, metricsMiddleware } from "./middleware/metrics.js";

const PORT = process.env.PORT || 5000;

if (!process.env.REPORT_SALT) {
  console.warn("REPORT_SALT is unset; reporter hashes will not be protected by a secret salt.");
}

const { count: stationCount } = db.prepare("SELECT COUNT(*) AS count FROM stations").get();
if (stationCount === 0) {
  console.log("No stations in the database. Run `npm run seed` first.");
}

const app = express();
const rawTrustProxy = (process.env.TRUST_PROXY ?? "").trim();
if (rawTrustProxy) {
  const trustProxy = /^\d+$/.test(rawTrustProxy)
    ? Number(rawTrustProxy)
    : rawTrustProxy === "true"
      ? true
      : rawTrustProxy;
  app.set("trust proxy", trustProxy);
  console.log(`Trusting proxy headers: ${rawTrustProxy}`);
}

const corsOrigins = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
const corsOpen = corsOrigins.includes("*");
if (process.env.NODE_ENV === "production" && !process.env.CORS_ORIGIN?.trim()) {
  console.warn("CORS_ORIGIN is unset in production; cross-origin requests are disabled.");
}
if (corsOpen || (corsOrigins.length === 0 && process.env.NODE_ENV !== "production")) {
  app.use(cors());
} else if (corsOrigins.length > 0) {
  app.use(cors({ origin: corsOrigins }));
  console.log(`CORS restricted to: ${corsOrigins.join(", ")}`);
}
app.use(compression());
app.use(express.json({ limit: "200kb" }));
app.use(metricsMiddleware);
app.use((req, res, next) => {
  if (req.method === "GET" && req.path === "/api/meta") {
    res.set("Cache-Control", "no-cache");
  }
  next();
});
app.get("/api/health", (req, res) => res.json({ status: "ok" }));
app.get("/api/ready", (req, res) => {
  try {
    db.prepare("SELECT 1").get();
    const { count } = db.prepare("SELECT COUNT(*) AS count FROM stations").get();
    if (count === 0) return res.status(503).json({ status: "not-seeded" });
    return res.json({ status: "ready" });
  } catch {
    return res.status(503).json({ status: "not-ready" });
  }
});
app.get("/metrics", (req, res, next) => {
  if (process.env.NODE_ENV !== "production") return metricsHandler(req, res, next);

  const configuredToken = process.env.METRICS_TOKEN;
  if (!configuredToken) return res.sendStatus(404);

  const match = /^Bearer (.+)$/.exec(req.get("Authorization") ?? "");
  const providedToken = match?.[1] ?? "";
  const expectedBytes = Buffer.from(configuredToken);
  const providedBytes = Buffer.from(providedToken);
  const tokenMatches = timingSafeEqual(
    createHash("sha256").update(providedBytes).digest(),
    createHash("sha256").update(expectedBytes).digest(),
  );
  if (providedBytes.length !== expectedBytes.length || !tokenMatches) {
    return res.sendStatus(401);
  }
  return metricsHandler(req, res, next);
});
app.use("/api", stationsRouter);
app.use("/api", predictRouter);
app.use("/api", routeStationsRouter);
app.use("/api", metaRouter);
app.use("/api", geocodeRouter);

app.use((err, req, res, next) => {
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON request body" });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body is too large" });
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

let simulatorTask = null;
let retentionTask = null;
let shuttingDown = false;
const simulatorEnabled = !["false", "0"].includes(
  (process.env.ENABLE_SIMULATOR ?? "").trim().toLowerCase(),
);
const server = app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
  if (simulatorEnabled) {
    simulatorTask = startSimulator();
    retentionTask = startRetention();
  } else {
    console.log("Simulator disabled via ENABLE_SIMULATOR");
  }
});

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`Received ${signal}, shutting down...`);
  const safetyTimer = setTimeout(() => {
    console.error("Forced shutdown");
    process.exit(1);
  }, 10_000);
  safetyTimer.unref();

  try {
    simulatorTask?.stop();
  } catch {}

  try {
    retentionTask?.stop();
  } catch {}

  server.closeIdleConnections?.();
  server.close(() => {
    try {
      db.close();
    } catch {}
    console.log("Shutdown complete");
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
