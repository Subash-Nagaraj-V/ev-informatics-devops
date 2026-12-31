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

const tableInfo = db.prepare("PRAGMA table_info(stations)").all();
const hasOldSchema =
  tableInfo.length > 0 &&
  tableInfo.some((col) => col.name === "connectorType" || col.name === "supportedVehicles");
if (hasOldSchema) {
  if (process.env.ALLOW_SCHEMA_RESET === "true") {
    console.warn(
      "ALLOW_SCHEMA_RESET=true: dropping the old stations and status_events tables. Run `npm run seed` afterwards.",
    );
    db.exec("DROP TABLE IF EXISTS stations");
    db.exec("DROP TABLE IF EXISTS status_events");
  } else {
    console.error(
      `The database at ${DB_PATH} uses an old schema and cannot be used as it is.\n` +
        "Refusing to start so no data is dropped by accident.\n" +
        "To rebuild it: delete that data.db file (or start with ALLOW_SCHEMA_RESET=true to drop the stations and status_events tables), then run `npm run seed`.",
    );
    process.exit(1);
  }
}

db.exec(`
  CREATE TABLE IF NOT EXISTS stations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    operator TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    connectors TEXT NOT NULL,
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
    userLat REAL,
    userLng REAL,
    distanceMeters INTEGER NOT NULL DEFAULT 0,
    timestamp TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_station_reports_station_time ON station_reports (stationId, timestamp);
`);

const reportColumns = db.prepare("PRAGMA table_info(station_reports)").all();
if (!reportColumns.some((column) => column.name === "reporter_hash")) {
  db.exec("ALTER TABLE station_reports ADD COLUMN reporter_hash TEXT");
}
if (!reportColumns.some((column) => column.name === "distanceMeters")) {
  db.exec("ALTER TABLE station_reports ADD COLUMN distanceMeters INTEGER NOT NULL DEFAULT 0");
}

const reporterCoordinateColumns = db.prepare("PRAGMA table_info(station_reports)").all();
const coordinatesAreNotNull = reporterCoordinateColumns
  .filter((column) => column.name === "userLat" || column.name === "userLng")
  .some((column) => column.notnull === 1);
db.prepare(
  `UPDATE station_reports SET userLat = ${coordinatesAreNotNull ? "0" : "NULL"}, userLng = ${coordinatesAreNotNull ? "0" : "NULL"}
   WHERE userLat IS NOT NULL OR userLng IS NOT NULL`,
).run();
export const REPORT_COORDINATE_PLACEHOLDER = coordinatesAreNotNull ? 0 : null;

export const STATUSES = ["Available", "Charging", "Fault", "Offline"];
export const SOURCES = ["simulated", "user-reported"];
