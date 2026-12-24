import { db } from "../db/index.js";
import { getIndiaTimeParts } from "./statusPatterns.js";

const DEFAULT_WAIT_MINUTES = 20;
const MIN_SAMPLES_FOR_FULL_CONFIDENCE = 8;

// Estimate wait time from historical status_events at the same hour-of-day /
// day-of-week as now. Looks at how often the station was occupied at this
// slot, and — for the occupied instances — how long (in the event history)
// it took to next flip back to "Available".
export function predictWait(stationId) {
  const station = db.prepare("SELECT * FROM stations WHERE id = ?").get(stationId);
  if (!station) return null;

  if (station.currentStatus === "Available") {
    return { estimatedWaitMinutes: 0, confidence: 1 };
  }

  const now = new Date();
  const { dayOfWeek, hourOfDay } = getIndiaTimeParts(now);

  const events = db
    .prepare(
      `
    SELECT status, timestamp FROM status_events
    WHERE stationId = ?
    ORDER BY timestamp ASC
  `,
    )
    .all(stationId);

  const matchIndexes = [];
  events.forEach((e, idx) => {
    const { dayOfWeek: eventDay, hourOfDay: eventHour } = getIndiaTimeParts(
      new Date(e.timestamp),
    );
    if (eventDay === dayOfWeek && eventHour === hourOfDay) matchIndexes.push(idx);
  });

  const occupiedMatches = matchIndexes.filter((idx) => events[idx].status !== "Available");

  const waitsMinutes = [];
  for (const idx of occupiedMatches) {
    const startTime = new Date(events[idx].timestamp).getTime();
    for (let j = idx + 1; j < events.length; j++) {
      if (events[j].status === "Available") {
        waitsMinutes.push((new Date(events[j].timestamp).getTime() - startTime) / 60000);
        break;
      }
    }
  }

  const estimatedWaitMinutes = waitsMinutes.length
    ? Math.round(waitsMinutes.reduce((a, b) => a + b, 0) / waitsMinutes.length)
    : DEFAULT_WAIT_MINUTES;

  const confidence = Number(
    Math.min(1, matchIndexes.length / MIN_SAMPLES_FOR_FULL_CONFIDENCE).toFixed(2),
  );

  return { estimatedWaitMinutes, confidence };
}
