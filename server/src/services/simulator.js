import cron from "node-cron";
import { db } from "../db/index.js";
import { getIndiaTimeParts, weightedRandomStatus } from "./statusPatterns.js";

// How long a user report/consensus holds before the simulator resumes
// control — shared with services/reports.js so both agree on one duration.
export const REPORT_DURATION_MS = 20 * 60 * 1000; // 20 minutes

export function logStatusEvent(stationId, status, timestamp) {
  const { dayOfWeek, hourOfDay } = getIndiaTimeParts(timestamp);
  db.prepare(
    `
    INSERT INTO status_events (stationId, status, timestamp, dayOfWeek, hourOfDay)
    VALUES (?, ?, ?, ?, ?)
  `,
  ).run(
    stationId,
    status,
    timestamp.toISOString(),
    dayOfWeek,
    hourOfDay,
  );
}

function revertExpiredReports(now) {
  const expired = db
    .prepare(
      `
    SELECT id FROM stations
    WHERE source = 'user-reported' AND reportExpiresAt IS NOT NULL AND reportExpiresAt <= ?
  `,
    )
    .all(now.toISOString());

  for (const { id } of expired) {
    const { dayOfWeek, hourOfDay } = getIndiaTimeParts(now);
    const status = weightedRandomStatus(hourOfDay, dayOfWeek);
    db.prepare(
      `
      UPDATE stations
      SET currentStatus = ?, source = 'simulated', lastUpdated = ?, reportExpiresAt = NULL
      WHERE id = ?
    `,
    ).run(status, now.toISOString(), id);
    logStatusEvent(id, status, now);
  }
}

function driftSimulatedStations(now, fraction) {
  const simulated = db
    .prepare(`SELECT id, currentStatus FROM stations WHERE source = 'simulated'`)
    .all();
  const sampleSize = Math.round(simulated.length * fraction);
  if (sampleSize === 0) return;

  // Shuffle and take a slice so ~fraction of stations update each tick.
  const shuffled = [...simulated].sort(() => Math.random() - 0.5).slice(0, sampleSize);
  const { dayOfWeek, hourOfDay } = getIndiaTimeParts(now);

  for (const station of shuffled) {
    const status = weightedRandomStatus(hourOfDay, dayOfWeek);
    db.prepare(`UPDATE stations SET currentStatus = ?, lastUpdated = ? WHERE id = ?`).run(
      status,
      now.toISOString(),
      station.id,
    );
    logStatusEvent(station.id, status, now);
  }
}

export function startSimulator({ cronExpression = "*/45 * * * * *", driftFraction = 0.2 } = {}) {
  const task = cron.schedule(cronExpression, () => {
    const now = new Date();
    try {
      revertExpiredReports(now);
      driftSimulatedStations(now, driftFraction);
    } catch (err) {
      console.error("Simulator tick failed:", err);
    }
  });

  console.log(
    `Live simulation running (${cronExpression}, ~${driftFraction * 100}% of stations per tick)`,
  );
  return task;
}
