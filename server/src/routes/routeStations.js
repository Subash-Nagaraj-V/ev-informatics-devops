import { Router } from "express";
import { db } from "../db/index.js";
import { nearestPointOnRoute } from "../services/geo.js";
import { formatStationResponse } from "./stations.js";

const router = Router();
const DEFAULT_BUFFER_KM = 7;

router.post("/route-stations", (req, res) => {
  const startLat = Number(req.body.startLat || req.query.startLat);
  const startLng = Number(req.body.startLng || req.query.startLng);
  const endLat = Number(req.body.endLat || req.query.endLat);
  const endLng = Number(req.body.endLng || req.query.endLng);
  const bufferKm =
    req.body.bufferKm || req.query.bufferKm
      ? Number(req.body.bufferKm || req.query.bufferKm)
      : DEFAULT_BUFFER_KM;
  const vehicleType =
    req.body.vehicleType || req.query.vehicleType
      ? String(req.body.vehicleType || req.query.vehicleType)
      : null;

  if ([startLat, startLng, endLat, endLng].some((v) => Number.isNaN(v))) {
    return res
      .status(400)
      .json({ error: "startLat, startLng, endLat, endLng are required numbers" });
  }

  let path = [
    [startLat, startLng],
    [endLat, endLng],
  ];
  if (req.body.path || req.query.path) {
    try {
      const pathData = req.body.path || req.query.path;
      const parsed = typeof pathData === "string" ? JSON.parse(pathData) : pathData;
      if (Array.isArray(parsed) && parsed.length >= 2) path = parsed;
    } catch {
      return res.status(400).json({ error: "path must be an array of [lat,lng] pairs" });
    }
  }

  const rawStations = db.prepare("SELECT * FROM stations").all();
  let stations = rawStations.map(formatStationResponse);

  if (vehicleType) {
    stations = stations.filter(
      (s) => s.supportedVehicles && s.supportedVehicles.includes(vehicleType),
    );
  }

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
