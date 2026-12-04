import { Router } from "express";
import { db } from "../db/index.js";

const router = Router();

router.get("/meta", (req, res) => {
  const operators = db
    .prepare("SELECT DISTINCT operator FROM stations ORDER BY operator ASC")
    .all()
    .map((r) => r.operator);

  const rows = db.prepare("SELECT connectors FROM stations").all();
  const connectorSet = new Set();
  for (const r of rows) {
    try {
      const list = JSON.parse(r.connectors);
      if (Array.isArray(list)) {
        for (const c of list) {
          if (c?.connectorType) connectorSet.add(c.connectorType);
        }
      }
    } catch {}
  }

  const connectors = Array.from(connectorSet).sort();
  const totalStations = db.prepare("SELECT COUNT(*) AS count FROM stations").get().count;
  res.json({ operators, connectors, totalStations });
});

export default router;
