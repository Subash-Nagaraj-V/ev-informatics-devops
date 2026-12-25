// Geolocation gating shared by the "is this accurate?" confirm flow and the
// status-report flow — both require the reporting device to actually be near
// the station before anything is sent to the server (which re-validates the
// same 500m radius independently).

export const MAX_REPORT_DISTANCE_METERS = 500;
export const PROXIMITY_ERROR_MESSAGE = "You must be near this station to report its status";
const PERMISSION_DENIED_MESSAGE =
  "Location access is blocked — enable it for this site in your browser settings to report status";
const POSITION_UNAVAILABLE_MESSAGE =
  "Couldn't determine your location. Allow location access for this site in your browser and try again.";
const TIMEOUT_MESSAGE = "Location request timed out. Please try again";
const UNSUPPORTED_MESSAGE = "Your browser doesn't support location services";

export interface GeoCheckResult {
  ok: boolean;
  lat?: number;
  lng?: number;
  distanceMeters?: number;
  message?: string;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getCurrentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is not supported by this browser"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 10_000,
      maximumAge: 0,
    });
  });
}

/**
 * Fetches the device's current position and checks it against a station's
 * coordinates. Resolves with `ok: false` (never throws) on denied permission,
 * timeout, or being too far — the caller just shows `message`.
 */
export async function checkNearStation(station: {
  lat: number;
  lng: number;
}): Promise<GeoCheckResult> {
  try {
    const position = await getCurrentPosition();
    const { latitude, longitude } = position.coords;
    const distanceMeters = haversineMeters(latitude, longitude, station.lat, station.lng);
    if (distanceMeters > MAX_REPORT_DISTANCE_METERS) {
      return {
        ok: false,
        lat: latitude,
        lng: longitude,
        distanceMeters,
        message: PROXIMITY_ERROR_MESSAGE,
      };
    }
    return { ok: true, lat: latitude, lng: longitude, distanceMeters };
  } catch (err) {
    return { ok: false, message: geolocationErrorMessage(err) };
  }
}

function geolocationErrorMessage(err: unknown): string {
  // Duck-typed rather than `instanceof GeolocationPositionError` — the real
  // browser API, our own "not supported" rejection, and test mocks all just
  // need to look like `{ code: 1|2|3 }` (the standard's own numeric codes).
  const code = (err as { code?: number } | null)?.code;
  switch (code) {
    case 1: // PERMISSION_DENIED
      return PERMISSION_DENIED_MESSAGE;
    case 2: // POSITION_UNAVAILABLE
      return POSITION_UNAVAILABLE_MESSAGE;
    case 3: // TIMEOUT
      return TIMEOUT_MESSAGE;
    default:
      return UNSUPPORTED_MESSAGE;
  }
}
