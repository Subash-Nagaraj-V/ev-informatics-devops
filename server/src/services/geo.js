const EARTH_RADIUS_KM = 6371;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  return haversineKm(lat1, lng1, lat2, lng2) * 1000;
}

// Distance in km from point P to the segment A-B, plus how far along the
// segment (0..1) the closest point falls — using a flat-plane projection
// (accurate enough over the few-km span of a single route segment).
function distanceToSegment(lat, lng, lat1, lng1, lat2, lng2) {
  const latRef = toRad((lat1 + lat2) / 2);
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * Math.cos(latRef);

  const ax = lng1 * kmPerDegLng;
  const ay = lat1 * kmPerDegLat;
  const bx = lng2 * kmPerDegLng;
  const by = lat2 * kmPerDegLat;
  const px = lng * kmPerDegLng;
  const py = lat * kmPerDegLat;

  const abx = bx - ax;
  const aby = by - ay;
  const lengthSq = abx * abx + aby * aby;

  let t = lengthSq === 0 ? 0 : ((px - ax) * abx + (py - ay) * aby) / lengthSq;
  t = Math.max(0, Math.min(1, t));

  const closestX = ax + t * abx;
  const closestY = ay + t * aby;

  return { distanceKm: Math.hypot(px - closestX, py - closestY), t };
}

// Distance in km from point P to the segment A-B.
export function distanceToSegmentKm(lat, lng, lat1, lng1, lat2, lng2) {
  return distanceToSegment(lat, lng, lat1, lng1, lat2, lng2).distanceKm;
}

/**
 * Finds how close a point is to a multi-point route path (e.g. a real OSRM
 * driving route), not just the straight line between its endpoints — plus
 * how far along the route (in km from the start) the closest point falls,
 * so nearby stations can be ordered/spaced along the actual road.
 */
export function nearestPointOnRoute(lat, lng, path) {
  let minDistanceKm = Infinity;
  let alongRouteKm = 0;
  let cumulativeKm = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const [lat1, lng1] = path[i];
    const [lat2, lng2] = path[i + 1];
    const segLengthKm = haversineKm(lat1, lng1, lat2, lng2);
    const { distanceKm, t } = distanceToSegment(lat, lng, lat1, lng1, lat2, lng2);

    if (distanceKm < minDistanceKm) {
      minDistanceKm = distanceKm;
      alongRouteKm = cumulativeKm + t * segLengthKm;
    }
    cumulativeKm += segLengthKm;
  }

  return { distanceKm: minDistanceKm, alongRouteKm };
}
