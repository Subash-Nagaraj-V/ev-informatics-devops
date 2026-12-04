import type { ReportedStatus, Station, StationStatus } from "@/components/ev/types";

export const API_BASE = import.meta.env.VITE_API_BASE ?? "http://localhost:5000";

export interface PredictionResult {
  estimatedWaitMinutes: number;
  confidence: number;
}

export interface RouteStation extends Station {
  distanceToRouteKm: number;
  alongRouteKm: number;
}

export interface StationMeta {
  operators: string[];
  connectors: string[];
  totalStations?: number;
}

export interface Confidence {
  status: StationStatus;
  count: number;
}

export interface GeocodeResult {
  /** Disambiguated display text, e.g. "Tiruchirappalli, Tiruchirappalli District, Tamil Nadu". */
  label: string;
  lat: number;
  lng: number;
  type: string | null;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export function fetchStations(): Promise<Station[]> {
  return apiFetch("/api/stations");
}

export function fetchStation(id: string): Promise<Station> {
  return apiFetch(`/api/stations/${id}`);
}

export function fetchMeta(): Promise<StationMeta> {
  return apiFetch("/api/meta");
}

export function reportStation(
  id: string,
  status: StationStatus,
  lat: number,
  lng: number,
): Promise<Station> {
  return apiFetch(`/api/stations/${id}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, lat, lng }),
  });
}

export function confirmStation(
  id: string,
  lat: number,
  lng: number,
): Promise<{ distanceMeters: number; confidence: Confidence }> {
  return apiFetch(`/api/stations/${id}/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lat, lng }),
  });
}

export function fetchConfidence(id: string): Promise<Confidence> {
  return apiFetch(`/api/stations/${id}/confidence`);
}

export function geocodePlace(query: string): Promise<GeocodeResult[]> {
  return apiFetch(`/api/geocode?q=${encodeURIComponent(query)}`);
}

export function fetchPrediction(id: string): Promise<PredictionResult> {
  return apiFetch(`/api/predict/${id}`);
}

export interface FetchRouteStationsOptions {
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  /** Real driving-route waypoints ([lat,lng] pairs), so matches follow the
   * actual road instead of a straight line between the two endpoints. */
  path?: [number, number][];
  bufferKm?: number;
  vehicleType?: "car" | "bike";
}

export function fetchRouteStations(params: FetchRouteStationsOptions): Promise<RouteStation[]> {
  return apiFetch("/api/route-stations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

// The existing ReportStatusButtons component speaks a UI-facing vocabulary
// (free / occupied / out_of_order); the backend expects the actual status enum.
export function reportedStatusToStationStatus(status: ReportedStatus): StationStatus {
  switch (status) {
    case "free":
      return "Available";
    case "occupied":
      return "Charging";
    case "out_of_order":
      return "Fault";
    case "offline":
      return "Offline";
  }
}
