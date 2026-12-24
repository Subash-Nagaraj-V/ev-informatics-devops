import { createHash } from "node:crypto";
import { db } from "../db/index.js";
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
  userLat,
  userLng,
  distanceMeters,
  reporterHash,
  now,
) {
  db.prepare(
    `
    INSERT INTO station_reports (stationId, type, status, userLat, userLng, distanceMeters, timestamp, reporter_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,
  ).run(
    stationId,
    type,
    status,
    userLat,
    userLng,
    distanceMeters,
    now.toISOString(),
    reporterHash,
  );
}

// How many "confirm" votes the station's *current* status has received
// since the consensus window opened — shown in the UI as a trust signal.
export function getConfidence(station, now) {
  const windowStart = new Date(now.getTime() - CONSENSUS_WINDOW_MS).toISOString();
  const { count } = db
    .prepare(
      `
      SELECT COUNT(*) AS count FROM station_reports
      WHERE stationId = ? AND type = 'confirm' AND status = ? AND timestamp >= ?
    `,
    )
    .get(station.id, station.currentStatus, windowStart);
  return { status: station.currentStatus, count };
}

export function recordConfirmation(
  station,
  userLat,
  userLng,
  distanceMeters,
  reporterHash,
  now,
) {
  recordReport(
    station.id,
    "confirm",
    station.currentStatus,
    userLat,
    userLng,
    distanceMeters,
    reporterHash,
    now,
  );
  return getConfidence(station, now);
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
  userLat,
  userLng,
  distanceMeters,
  reporterHash,
  now,
) {
  const dedupeWindowStart = new Date(now.getTime() - DUPLICATE_REPORT_WINDOW_MS).toISOString();
  const recentDuplicate = db
    .prepare(
      `
      SELECT 1 FROM station_reports
      WHERE stationId = ? AND type = 'report' AND reporter_hash = ? AND timestamp >= ?
      LIMIT 1
    `,
    )
    .get(station.id, reporterHash, dedupeWindowStart);
  if (recentDuplicate) {
    return { winningStatus: station.currentStatus, isConsensus: false };
  }
  recordReport(
    station.id,
    "report",
    reportedStatus,
    userLat,
    userLng,
    distanceMeters,
    reporterHash,
    now,
  );

  const windowStart = new Date(now.getTime() - CONSENSUS_WINDOW_MS).toISOString();
  const tally = db
    .prepare(
      `
      SELECT status, COUNT(DISTINCT reporter_hash) AS count FROM station_reports
      WHERE stationId = ? AND type = 'report' AND timestamp >= ?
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

  return { winningStatus, isConsensus: !!consensus };
}
