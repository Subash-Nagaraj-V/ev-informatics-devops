import { Router } from "express";
import { db, STATUSES } from "../db/index.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import {
  checkProximity,
  getConfidence,
  hashReporterIp,
  recordConfirmation,
  recordReportAndResolve,
  PROXIMITY_ERROR_MESSAGE,
} from "../services/reports.js";

const router = Router();
const reportLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 10,
  message: "Too many reports. Please wait a minute.",
});

export function formatStationResponse(station) {
  if (!station) return null;
  let connectors = [];
  let amenityTags = [];
  try {
    connectors =
      typeof station.connectors === "string" ? JSON.parse(station.connectors) : station.connectors;
  } catch {}
  try {
    amenityTags =
      typeof station.amenityTags === "string"
        ? JSON.parse(station.amenityTags)
        : station.amenityTags;
  } catch {}

  return {
    ...station,
    connectors: connectors || [],
    amenityTags: amenityTags || [],
  };
}

function getStationOr404(req, res) {
  const station = db.prepare("SELECT * FROM stations WHERE id = ?").get(req.params.id);
  if (!station) {
    res.status(404).json({ error: "Station not found" });
    return null;
  }
  return formatStationResponse(station);
}

function parseLatLng(body) {
  const { lat, lng } = body ?? {};
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < 6 ||
    lat > 37 ||
    lng < 68 ||
    lng > 98
  ) {
    return null;
  }
  return { lat, lng };
}

router.get("/stations", (req, res) => {
  res.set("Cache-Control", "no-cache");
  const rawStations = db.prepare("SELECT * FROM stations ORDER BY id ASC").all();
  res.json(rawStations.map(formatStationResponse));
});

router.get("/stations/:id", (req, res) => {
  const station = getStationOr404(req, res);
  if (!station) return;
  res.json(station);
});

router.get("/stations/:id/confidence", (req, res) => {
  const station = getStationOr404(req, res);
  if (!station) return;
  res.json(getConfidence(station, new Date()));
});

router.post("/stations/:id/confirm", reportLimiter, (req, res) => {
  const coords = parseLatLng(req.body);
  if (!coords) return res.status(400).json({ error: "lat and lng are required numbers" });

  const station = getStationOr404(req, res);
  if (!station) return;

  const { withinRange, distanceMeters } = checkProximity(station, coords.lat, coords.lng);
  if (!withinRange) {
    return res.status(403).json({ error: PROXIMITY_ERROR_MESSAGE, distanceMeters });
  }

  const now = new Date();
  const { confidence, outcome } = recordConfirmation(
    station,
    Math.round(distanceMeters),
    hashReporterIp(req.ip || "unknown"),
    now,
  );
  res.json({ accepted: true, outcome, distanceMeters: Math.round(distanceMeters), confidence });
});

router.post("/stations/:id/report", reportLimiter, (req, res) => {
  const { status } = req.body ?? {};
  if (!STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${STATUSES.join(", ")}` });
  }

  const coords = parseLatLng(req.body);
  if (!coords) return res.status(400).json({ error: "lat and lng are required numbers" });

  const station = getStationOr404(req, res);
  if (!station) return;

  const { withinRange, distanceMeters } = checkProximity(station, coords.lat, coords.lng);
  if (!withinRange) {
    return res.status(403).json({ error: PROXIMITY_ERROR_MESSAGE, distanceMeters });
  }

  const now = new Date();
  const { winningStatus, isConsensus, outcome } = recordReportAndResolve(
    station,
    status,
    Math.round(distanceMeters),
    hashReporterIp(req.ip || "unknown"),
    now,
  );

  const updated = db.prepare("SELECT * FROM stations WHERE id = ?").get(req.params.id);
  res.json({
    accepted: true,
    outcome,
    ...formatStationResponse(updated),
    distanceMeters: Math.round(distanceMeters),
    isConsensus,
    appliedStatus: winningStatus,
  });
});

export default router;
