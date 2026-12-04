import { Router } from "express";
import { predictWait } from "../services/predictor.js";

const router = Router();

router.get("/predict/:id", (req, res) => {
  const result = predictWait(req.params.id);
  if (!result) return res.status(404).json({ error: "Station not found" });
  res.json(result);
});

export default router;
