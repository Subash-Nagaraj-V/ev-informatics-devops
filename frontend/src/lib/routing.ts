export interface RouteResult {
  distanceKm: number;
  durationMin: number;
  coordinates: [number, number][]; // [lat, lng] pairs, ready for a Leaflet Polyline
  source: "osrm" | "straight-line";
}

const OSRM_BASE =
  import.meta.env.VITE_OSRM_URL || "https://router.project-osrm.org/route/v1/driving";

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

/**
 * Fetches a real driving route from the free OSRM public demo server.
 * Retries once if the first attempt fails or times out before falling back
 * to a straight-line estimate.
 */
export async function fetchRoute(
  start: { lat: number; lng: number },
  end: { lat: number; lng: number },
): Promise<RouteResult> {
  const url = `${OSRM_BASE}/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`OSRM responded ${res.status}`);
      const data = await res.json();
      const route = data?.routes?.[0];
      if (!route) throw new Error("OSRM returned no route");

      const coordinates: [number, number][] = route.geometry.coordinates.map(
        ([lng, lat]: [number, number]) => [lat, lng],
      );

      return {
        distanceKm: route.distance / 1000,
        durationMin: route.duration / 60,
        coordinates,
        source: "osrm",
      };
    } catch (err) {
      if (attempt === 1) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
    }
  }

  const distanceKm = haversineKm(start, end);
  const AVERAGE_SPEED_KMH = 55;
  return {
    distanceKm,
    durationMin: (distanceKm / AVERAGE_SPEED_KMH) * 60,
    coordinates: [
      [start.lat, start.lng],
      [end.lat, end.lng],
    ],
    source: "straight-line",
  };
}

/**
 * Computes the perpendicular distance from point p to the line segment between p1 and p2 in meters.
 */
function perpendicularDistanceMeters(
  p: [number, number],
  p1: [number, number],
  p2: [number, number],
): number {
  const latMidRad = (((p1[0] + p2[0]) / 2) * Math.PI) / 180;
  const cosLat = Math.cos(latMidRad);
  const dx = (p2[1] - p1[1]) * cosLat * 111320;
  const dy = (p2[0] - p1[0]) * 110574;
  const px = (p[1] - p1[1]) * cosLat * 111320;
  const py = (p[0] - p1[0]) * 110574;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.sqrt(px * px + py * py);
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2));
  const projX = t * dx;
  const projY = t * dy;
  return Math.sqrt((px - projX) ** 2 + (py - projY) ** 2);
}

/**
 * Simplifies a polyline path using the Ramer-Douglas-Peucker algorithm.
 * Guarantees that points deviating more than epsilonMeters from the road line are preserved,
 * preventing the polyline from cutting across street corners and buildings.
 */
export function ramerDouglasPeucker(
  points: [number, number][],
  epsilonMeters = 15,
): [number, number][] {
  if (points.length <= 2) return points;
  let maxDist = 0;
  let index = 0;
  const end = points.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDistanceMeters(points[i], points[0], points[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > epsilonMeters) {
    const left = ramerDouglasPeucker(points.slice(0, index + 1), epsilonMeters);
    const right = ramerDouglasPeucker(points.slice(index), epsilonMeters);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[end]];
}

/**
 * Simplifies route coordinates to reduce point count while strictly preserving geometry
 * along turns and intersections using Ramer-Douglas-Peucker curvature preservation.
 */
export function downsampleRoute(
  coordinates: [number, number][],
  epsilonMeters = 15,
): [number, number][] {
  if (coordinates.length <= 2) return coordinates;
  return ramerDouglasPeucker(coordinates, epsilonMeters);
}
