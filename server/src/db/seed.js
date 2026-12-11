import "dotenv/config";
import { pathToFileURL } from "node:url";
import { db } from "./index.js";
import { weightedRandomStatus } from "../services/statusPatterns.js";
import { fetchIndiaStations } from "../services/openChargeMap.js";
import { computeAmenityTagsForStations } from "../services/overpass.js";

const DEFAULT_HISTORY_DAYS = 28;

function resolveHistoryDays() {
  const raw = process.env.HISTORY_DAYS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_HISTORY_DAYS;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 365) return parsed;
  console.warn(`Invalid HISTORY_DAYS="${raw}" (use a whole number from 1 to 365), using default ${DEFAULT_HISTORY_DAYS}`);
  return DEFAULT_HISTORY_DAYS;
}

function seedHistoryForStation(stationId, now, historyDays) {
  const insertEvent = db.prepare(`
    INSERT INTO status_events (stationId, status, timestamp, dayOfWeek, hourOfDay)
    VALUES (@stationId, @status, @timestamp, @dayOfWeek, @hourOfDay)
  `);

  let lastStatus = "Available";

  const events = [];
  for (let daysAgo = historyDays - 1; daysAgo >= 0; daysAgo--) {
    for (let hour = 0; hour < 24; hour++) {
      const timestamp = new Date(now);
      timestamp.setDate(timestamp.getDate() - daysAgo);
      timestamp.setHours(hour, 0, 0, 0);
      if (timestamp > now) continue;

      const dayOfWeek = timestamp.getDay();
      const status = weightedRandomStatus(hour, dayOfWeek);
      events.push({
        stationId,
        status,
        timestamp: timestamp.toISOString(),
        dayOfWeek,
        hourOfDay: hour,
      });
      lastStatus = status;
    }
  }

  for (const event of events) insertEvent.run(event);
  return { lastStatus };
}

export async function seedDatabase() {
  const historyDays = resolveHistoryDays();
  const { count } = db.prepare("SELECT COUNT(*) AS count FROM stations").get();
  if (count > 0) {
    console.log(`Database already has ${count} stations — skipping seed.`);
    return;
  }

  console.log("Fetching real Indian charging station data from Open Charge Map…");
  const rawStations = await fetchIndiaStations();

  console.log("Computing amenity tags via Overpass / heuristic fallbacks…");
  const stations = await computeAmenityTagsForStations(rawStations);

  const now = new Date();

  const insertStation = db.prepare(`
    INSERT INTO stations
      (id, name, operator, lat, lng, connectors, supportedVehicles, amenityTags, currentStatus, source, lastUpdated, reportExpiresAt, address)
    VALUES
      (@id, @name, @operator, @lat, @lng, @connectors, @supportedVehicles, @amenityTags, @currentStatus, 'simulated', @lastUpdated, NULL, @address)
  `);

  const insertAll = db.transaction((rows) => {
    for (const station of rows) {
      const id = `OCM${station.externalId}`;
      const { lastStatus } = seedHistoryForStation(id, now, historyDays);
      const currentStatus = station.isOperational ? lastStatus : "Offline";

      insertStation.run({
        id,
        name: station.name,
        operator: station.operator,
        lat: station.lat,
        lng: station.lng,
        connectors: JSON.stringify(station.connectors || []),
        supportedVehicles: JSON.stringify(station.supportedVehicles || ["car"]),
        amenityTags: JSON.stringify(station.amenityTags || []),
        currentStatus,
        lastUpdated: now.toISOString(),
        address: station.address,
      });
    }
  });

  insertAll(stations);
  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch (err) {
    console.error("WAL checkpoint failed:", err);
  }
  console.log(
    `Seeded ${stations.length} real charging stations (Open Charge Map) with ${historyDays} days of simulated history each.`,
  );
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  seedDatabase();
}
