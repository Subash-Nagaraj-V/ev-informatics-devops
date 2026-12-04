import Database from "better-sqlite3";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DATA_DIR lets a container mount one volume over both the DB and the OCM
// cache (see services/openChargeMap.js) so real station data survives a
// container restart/rebuild. Unset locally, so local dev keeps using the
// same server/data.db path it always has.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "..");
const DB_PATH = path.join(DATA_DIR, "data.db");

export const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");

// Migration check: if table exists with old single connector column, drop it so it reseeds with new schema.
const tableInfo = db.prepare("PRAGMA table_info(stations)").all();
if (tableInfo.length > 0 && tableInfo.some((col) => col.name === "connectorType")) {
  console.log("Migrating database: dropping old stations schema...");
  db.exec("DROP TABLE stations");
  db.exec("DROP TABLE IF EXISTS status_events");
}

db.exec(`
  CREATE TABLE IF NOT EXISTS stations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    operator TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    connectors TEXT NOT NULL,
    supportedVehicles TEXT NOT NULL,
    amenityTags TEXT NOT NULL DEFAULT '[]',
    currentStatus TEXT NOT NULL DEFAULT 'Available',
    source TEXT NOT NULL DEFAULT 'simulated',
    lastUpdated TEXT NOT NULL,
    reportExpiresAt TEXT,
    address TEXT
  );

  CREATE TABLE IF NOT EXISTS status_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stationId TEXT NOT NULL,
    status TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    dayOfWeek INTEGER NOT NULL,
    hourOfDay INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_status_events_station ON status_events (stationId);
  CREATE INDEX IF NOT EXISTS idx_status_events_station_hour ON status_events (stationId, dayOfWeek, hourOfDay);

  -- Crowdsourced "is this accurate?" confirmations and on-the-ground status
  -- reports, each requiring the reporting device to be near the station.
  -- This is the audit trail behind the consensus rule in services/reports.js.
  CREATE TABLE IF NOT EXISTS station_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stationId TEXT NOT NULL,
    type TEXT NOT NULL, -- 'confirm' | 'report'
    status TEXT NOT NULL,
    userLat REAL NOT NULL,
    userLng REAL NOT NULL,
    distanceMeters REAL NOT NULL,
    timestamp TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_station_reports_station_time ON station_reports (stationId, timestamp);
`);

export const STATUSES = ["Available", "Charging", "Fault", "Offline"];
export const SOURCES = ["simulated", "user-reported"];
