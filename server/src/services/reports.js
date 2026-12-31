import { createHash } from "node:crypto";
import { db, REPORT_COORDINATE_PLACEHOLDER } from "../db/index.js";
import { haversineMeters } from "./geo.js";
import { logStatusEvent, REPORT_DURATION_MS } from "./simulator.js";

export const MAX_REPORT_DISTANCE_METERS = 500;
export const CONSENSUS_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const PROXIMITY_ERROR_MESSAGE = "You must be near this station to report its status";
const DUPLICATE_REPORT_WINDOW_MS = 60 * 60 * 1000;

export function hashReporterIp(ip) {
  return createHash("sha256")
    .update(`${ip}${process.env.REPORT_SALT ?? ""}`)
    .digest("hex");
}

export function checkProximity(station, userLat, userLng) {
  const distanceMeters = haversineMeters(station.lat, station.lng, userLat, userLng);
  return { withinRange: distanceMeters <= MAX_REPORT_DISTANCE_METERS, distanceMeters };
}

function recordReport(
  stationId,
  type,
  status,
  distanceMeters,
  reporterHash,
  now,
) {
  const timestamp = now.toISOString();
  const dedupeWindowStart = new Date(now.getTime() - DUPLICATE_REPORT_WINDOW_MS).toISOString();
  const recent = db.prepare(
    `SELECT id, status FROM station_reports
     WHERE stationId = ? AND reporter_hash = ? AND timestamp >= ?
     ORDER BY timestamp DESC, id DESC LIMIT 1`,
  ).get(stationId, reporterHash, dedupeWindowStart);
  const deleteDuplicateReports = () =>
    db.prepare(
      `DELETE FROM station_reports
       WHERE stationId = ? AND reporter_hash = ? AND timestamp >= ? AND id != ?`,
    ).run(stationId, reporterHash, dedupeWindowStart, recent.id);
  if (recent?.status === status) {
    deleteDuplicateReports();
    return "unchanged";
  }

  if (recent) {
    db.prepare(
      `UPDATE station_reports
       SET type = ?, status = ?, userLat = ?, userLng = ?, distanceMeters = ?, timestamp = ?
       WHERE id = ?`,
    ).run(
      type,
      status,
      REPORT_COORDINATE_PLACEHOLDER,
      REPORT_COORDINATE_PLACEHOLDER,
      Math.round(distanceMeters),
      timestamp,
      recent.id,
    );
    deleteDuplicateReports();
    return "updated";
  }

  db.prepare(
    `INSERT INTO station_reports (stationId, type, status, userLat, userLng, distanceMeters, timestamp, reporter_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    stationId,
    type,
    status,
    REPORT_COORDINATE_PLACEHOLDER,
    REPORT_COORDINATE_PLACEHOLDER,
    Math.round(distanceMeters),
    timestamp,
    reporterHash,
  );
  return "created";
}

// How many "confirm" votes the station's *current* status has received
// since the consensus window opened — shown in the UI as a trust signal.
export function getConfidence(station, now) {
  const windowStart = new Date(now.getTime() - CONSENSUS_WINDOW_MS).toISOString();
  const { count } = db
    .prepare(
      `
      SELECT COUNT(*) AS count FROM (
        SELECT type, status,
          ROW_NUMBER() OVER (PARTITION BY reporter_hash ORDER BY timestamp DESC, id DESC) AS position
        FROM station_reports
        WHERE stationId = ? AND reporter_hash IS NOT NULL AND timestamp >= ?
      )
      WHERE position = 1 AND type = 'confirm' AND status = ?
    `,
    )
    .get(station.id, windowStart, station.currentStatus);
  return { status: station.currentStatus, count };
}

export function recordConfirmation(
  station,
  distanceMeters,
  reporterHash,
  now,
) {
  const outcome = recordReport(
    station.id,
    "confirm",
    station.currentStatus,
    distanceMeters,
    reporterHash,
    now,
  );
  return { confidence: getConfidence(station, now), outcome };
}

/**
 * Records a status report and applies the consensus rule: if 2+ reports for
 * the same status land within the 15-minute window, that status wins over
 * any lone conflicting report; otherwise the just-submitted report applies
 * on its own (the original single-report-holds-for-20-minutes behavior).
 */
export function recordReportAndResolve(
  station,
  reportedStatus,
  distanceMeters,
  reporterHash,
  now,
) {
  const outcome = recordReport(
    station.id,
    "report",
    reportedStatus,
    distanceMeters,
    reporterHash,
    now,
  );
  if (outcome === "unchanged") {
    return { winningStatus: station.currentStatus, isConsensus: false, outcome };
  }

  const windowStart = new Date(now.getTime() - CONSENSUS_WINDOW_MS).toISOString();
  const tally = db
    .prepare(
      `
      SELECT status, COUNT(*) AS count FROM (
        SELECT type, status, reporter_hash,
          ROW_NUMBER() OVER (PARTITION BY reporter_hash ORDER BY timestamp DESC, id DESC) AS position
        FROM station_reports
        WHERE stationId = ? AND reporter_hash IS NOT NULL AND timestamp >= ?
      )
      WHERE position = 1 AND type = 'report'
      GROUP BY status
    `,
    )
    .all(station.id, windowStart);

  const consensus = tally.filter((row) => row.count >= 2).sort((a, b) => b.count - a.count)[0];
  const winningStatus = consensus ? consensus.status : reportedStatus;

  const expiresAt = new Date(now.getTime() + REPORT_DURATION_MS);
  db.prepare(
    `
    UPDATE stations
    SET currentStatus = ?, source = 'user-reported', lastUpdated = ?, reportExpiresAt = ?
    WHERE id = ?
  `,
  ).run(winningStatus, now.toISOString(), expiresAt.toISOString(), station.id);
  logStatusEvent(station.id, winningStatus, now);

  return { winningStatus, isConsensus: !!consensus, outcome };
}
