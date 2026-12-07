import { Router } from "express";
import { db, STATUSES } from "../db/index.js";
import {
  checkProximity,
  getConfidence,
  recordConfirmation,
  recordReportAndResolve,
  PROXIMITY_ERROR_MESSAGE,
} from "../services/reports.js";

const router = Router();

export function formatStationResponse(station) {
  if (!station) return null;
  let connectors = [];
  let supportedVehicles = ["car"];
  let amenityTags = [];
  try {
    connectors =
      typeof station.connectors === "string" ? JSON.parse(station.connectors) : station.connectors;
  } catch {}
  try {
    supportedVehicles =
      typeof station.supportedVehicles === "string"
        ? JSON.parse(station.supportedVehicles)
        : station.supportedVehicles;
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
    supportedVehicles: supportedVehicles || ["car"],
    amenityTags: amenityTags || [],
  };
}

export function isCarCapable(station) {
  return Array.isArray(station.supportedVehicles) && station.supportedVehicles.includes("car");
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
  const lat = Number(body?.lat);
  const lng = Number(body?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

router.get("/stations", (req, res) => {
  const rawStations = db.prepare("SELECT * FROM stations ORDER BY id ASC").all();
  res.json(rawStations.map(formatStationResponse).filter(isCarCapable));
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

router.post("/stations/:id/confirm", (req, res) => {
  const coords = parseLatLng(req.body);
  if (!coords) return res.status(400).json({ error: "lat and lng are required numbers" });

  const station = getStationOr404(req, res);
  if (!station) return;

  const { withinRange, distanceMeters } = checkProximity(station, coords.lat, coords.lng);
  if (!withinRange) {
    return res.status(403).json({ error: PROXIMITY_ERROR_MESSAGE, distanceMeters });
  }

  const now = new Date();
  const confidence = recordConfirmation(station, coords.lat, coords.lng, distanceMeters, now);
  res.json({ distanceMeters, confidence });
});

router.post("/stations/:id/report", (req, res) => {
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
  const { winningStatus, isConsensus } = recordReportAndResolve(
    station,
    status,
    coords.lat,
    coords.lng,
    distanceMeters,
    now,
  );

  const updated = db.prepare("SELECT * FROM stations WHERE id = ?").get(req.params.id);
  res.json({
    ...formatStationResponse(updated),
    distanceMeters,
    isConsensus,
    appliedStatus: winningStatus,
  });
});

export default router;
