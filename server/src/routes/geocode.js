import { Router } from "express";
import { geocodePlace } from "../services/geocode.js";

const router = Router();

router.get("/geocode", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (q.length < 2) {
    res.json([]);
    return;
  }

  try {
    const results = await geocodePlace(q);
    res.json(results);
  } catch (err) {
    console.error("Geocode error:", err);
    res.status(502).json({ error: "Couldn't reach the geocoding service. Please try again." });
  }
});

export default router;
