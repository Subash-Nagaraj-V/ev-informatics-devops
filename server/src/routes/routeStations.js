import { Router } from "express";
import { db } from "../db/index.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { nearestPointOnRoute } from "../services/geo.js";
import { formatStationResponse } from "./stations.js";

const router = Router();
const DEFAULT_BUFFER_KM = 7;
const routeStationsLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  message: "Too many route requests. Please wait a minute.",
});

function parseFiniteNumber(value) {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || value.trim() === "")
  ) {
    return Number.NaN;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function isValidPathPoint(point) {
  return (
    Array.isArray(point) &&
    point.length === 2 &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    point[0] >= 6 &&
    point[0] <= 37 &&
    point[1] >= 68 &&
    point[1] <= 98
  );
}

router.post("/route-stations", routeStationsLimiter, (req, res) => {
  const body = req.body ?? {};
  const getInput = (key) => (Object.hasOwn(body, key) ? body[key] : req.query[key]);
  const startLat = parseFiniteNumber(getInput("startLat"));
  const startLng = parseFiniteNumber(getInput("startLng"));
  const endLat = parseFiniteNumber(getInput("endLat"));
  const endLng = parseFiniteNumber(getInput("endLng"));
  const rawBufferKm = body.bufferKm ?? req.query.bufferKm;
  const parsedBufferKm =
    typeof rawBufferKm === "number" ||
    (typeof rawBufferKm === "string" && rawBufferKm.trim() !== "")
      ? Number(rawBufferKm)
      : Number.NaN;
  const bufferKm = Number.isFinite(parsedBufferKm)
    ? Math.max(1, Math.min(50, parsedBufferKm))
    : DEFAULT_BUFFER_KM;

  if (![startLat, startLng, endLat, endLng].every(Number.isFinite)) {
    return res
      .status(400)
      .json({ error: "startLat, startLng, endLat, endLng are required numbers" });
  }

  let path = [
    [startLat, startLng],
    [endLat, endLng],
  ];
  const hasBodyPath = Object.hasOwn(body, "path");
  const hasQueryPath = Object.hasOwn(req.query, "path");
  if (hasBodyPath || hasQueryPath) {
    try {
      const pathData = hasBodyPath ? body.path : req.query.path;
      const parsed = typeof pathData === "string" ? JSON.parse(pathData) : pathData;
      if (!Array.isArray(parsed) || parsed.length < 2) {
        return res.status(400).json({ error: "path must contain [lat,lng] pairs" });
      }
      if (parsed.length > 2000) {
        return res.status(400).json({ error: "path must not contain more than 2000 points" });
      }
      if (!parsed.every(isValidPathPoint)) {
        return res.status(400).json({ error: "path must contain valid [lat,lng] pairs" });
      }
      path = parsed;
    } catch {
      return res.status(400).json({ error: "path must be an array of [lat,lng] pairs" });
    }
  }

  const rawStations = db.prepare("SELECT * FROM stations").all();
  const stations = rawStations.map(formatStationResponse);

  const nearby = stations
    .map((station) => {
      const { distanceKm, alongRouteKm } = nearestPointOnRoute(station.lat, station.lng, path);
      return { ...station, distanceToRouteKm: distanceKm, alongRouteKm };
    })
    .filter((s) => s.distanceToRouteKm <= bufferKm)
    .sort((a, b) => a.alongRouteKm - b.alongRouteKm);

  res.json(nearby);
});

export default router;
