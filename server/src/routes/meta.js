import { Router } from "express";
import { db } from "../db/index.js";
import { formatStationResponse, isCarCapable } from "./stations.js";

const router = Router();

router.get("/meta", (req, res) => {
  const stations = db
    .prepare("SELECT operator, connectors, supportedVehicles FROM stations")
    .all()
    .map(formatStationResponse)
    .filter(isCarCapable);
  const operators = Array.from(new Set(stations.map((station) => station.operator))).sort();

  const connectorSet = new Set();
  for (const station of stations) {
    if (Array.isArray(station.connectors)) {
      for (const c of station.connectors) {
        if (c?.connectorType) connectorSet.add(c.connectorType);
      }
    }
  }

  const connectors = Array.from(connectorSet).sort();
  const totalStations = stations.length;
  res.json({ operators, connectors, totalStations });
});

export default router;
