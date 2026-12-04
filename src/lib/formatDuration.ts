/**
 * Formats a duration given in minutes as "Xh Ym" once it reaches an hour
 * (e.g. 250 -> "4h 10m"), or "Xm" below that (e.g. 45 -> "45m") — shared by
 * every wait-time/ETA/driving-duration display so they all read the same
 * way instead of raw minute counts.
 */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total}m`;
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  return `${hours}h ${mins}m`;
}
