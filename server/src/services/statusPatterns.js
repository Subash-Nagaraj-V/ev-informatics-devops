// Shared time-of-day / day-of-week status weighting, used both to generate
// synthetic history (seed) and to drive the live simulator, so the "current"
// live behavior is consistent with the historical patterns predictions are
// computed from.

const BASE_WEIGHTS = { Available: 0.55, Charging: 0.35, Fault: 0.05, Offline: 0.05 };
const PEAK_WEIGHTS = { Available: 0.35, Charging: 0.55, Fault: 0.05, Offline: 0.05 };
const LATE_NIGHT_WEIGHTS = { Available: 0.85, Charging: 0.08, Fault: 0.03, Offline: 0.04 };

const INDIA_WEEKDAY_NUMBERS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const INDIA_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  hour: "2-digit",
  hourCycle: "h23",
});

export function getIndiaTimeParts(date) {
  const parts = Object.fromEntries(
    INDIA_TIME_FORMATTER.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return {
    hourOfDay: Number(parts.hour),
    dayOfWeek: INDIA_WEEKDAY_NUMBERS[parts.weekday],
  };
}

export function isPeakHour(hourOfDay, dayOfWeek) {
  const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
  return isWeekday && ((hourOfDay >= 9 && hourOfDay <= 11) || (hourOfDay >= 18 && hourOfDay <= 21));
}

export function isLateNight(hourOfDay) {
  return hourOfDay >= 0 && hourOfDay <= 5;
}

export function statusWeights(hourOfDay, dayOfWeek) {
  if (isPeakHour(hourOfDay, dayOfWeek)) return PEAK_WEIGHTS;
  if (isLateNight(hourOfDay)) return LATE_NIGHT_WEIGHTS;
  return BASE_WEIGHTS;
}

export function weightedRandomStatus(hourOfDay, dayOfWeek) {
  const weights = statusWeights(hourOfDay, dayOfWeek);
  const r = Math.random();
  let cumulative = 0;
  for (const [status, weight] of Object.entries(weights)) {
    cumulative += weight;
    if (r <= cumulative) return status;
  }
  return "Available";
}
