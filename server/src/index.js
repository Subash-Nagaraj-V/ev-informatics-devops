import "dotenv/config";
import express from "express";
import cors from "cors";
import "./db/index.js";
import { seedDatabase } from "./db/seed.js";
import stationsRouter from "./routes/stations.js";
import predictRouter from "./routes/predict.js";
import routeStationsRouter from "./routes/routeStations.js";
import metaRouter from "./routes/meta.js";
import geocodeRouter from "./routes/geocode.js";
import { startSimulator } from "./services/simulator.js";

const PORT = process.env.PORT || 5000;

await seedDatabase();

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (req, res) => res.json({ status: "ok" }));
app.use("/api", stationsRouter);
app.use("/api", predictRouter);
app.use("/api", routeStationsRouter);
app.use("/api", metaRouter);
app.use("/api", geocodeRouter);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
  startSimulator();
});
