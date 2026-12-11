import { Router } from "express";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { geocodePlace } from "../services/geocode.js";

const router = Router();
const geocodeLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: "Too many search requests. Please wait a minute and try again.",
});

router.get("/geocode", geocodeLimiter, async (req, res) => {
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
