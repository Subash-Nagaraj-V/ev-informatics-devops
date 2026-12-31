import cron from "node-cron";
import { db } from "../db/index.js";

const BATCH_SIZE = 50000;
const DEFAULT_DAYS = 28;
const REPORT_RETENTION_DAYS = 30;

export async function pruneOldEvents(days, now = new Date()) {
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  const pruneBatch = db.prepare(
    `DELETE FROM status_events WHERE id IN (SELECT id FROM status_events WHERE timestamp < ? LIMIT ${BATCH_SIZE})`,
  );
  let totalDeleted = 0;

  while (true) {
    const { changes } = pruneBatch.run(cutoff);
    totalDeleted += changes;
    if (changes === 0) break;
    await new Promise((r) => setImmediate(r));
  }

  return totalDeleted;
}

export async function runRetention(days) {
  try {
    const deleted = await pruneOldEvents(days);
    console.log(`Retention: pruned ${deleted} status events older than ${days} days`);
  } catch (err) {
    console.error("Retention prune failed:", err);
  }

  try {
    const cutoff = new Date(
      Date.now() - REPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    const { changes } = db.prepare("DELETE FROM station_reports WHERE timestamp < ?").run(cutoff);
    console.log(
      `Retention: pruned ${changes} station reports older than ${REPORT_RETENTION_DAYS} days`,
    );
  } catch (err) {
    console.error("Report retention prune failed:", err);
  }

  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch (err) {
    console.error("WAL checkpoint failed:", err);
  }
}

export function startRetention() {
  const raw = process.env.EVENT_RETENTION_DAYS;
  let days = DEFAULT_DAYS;

  if (raw !== undefined && raw !== "") {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1) {
      days = parsed;
    } else {
      console.warn(`Invalid EVENT_RETENTION_DAYS="${raw}", using default ${DEFAULT_DAYS}`);
    }
  }

  const task = cron.schedule("0 3 * * *", () => {
    runRetention(days);
  });
  console.log(`Retention running (daily 03:00, keeping ${days} days of status history)`);
  return task;
}
