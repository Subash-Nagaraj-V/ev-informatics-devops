import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Bike, Car, Download, AlertTriangle, CheckCircle, ShieldAlert, Info } from "lucide-react";
import { toast } from "sonner";
import { TopNavbar } from "@/components/ev/TopNavbar";
import { TripPlannerForm, type TripPlan, type VehicleType } from "@/components/ev/TripPlannerForm";
import { MapPlaceholder } from "@/components/ev/MapPlaceholder";
import type { MapStop } from "@/components/ev/MapView";
import { useQuery } from "@tanstack/react-query";
import { downsampleRoute, fetchRoute } from "@/lib/routing";
import {
  fetchMeta,
  fetchPrediction,
  fetchRouteStations,
  geocodePlace,
  type GeocodeResult,
  type RouteStation,
} from "@/lib/api";
import { downloadJourneyPdf, type JourneyStop } from "@/lib/journeyPdf";
import { formatDuration } from "@/lib/formatDuration";

export const Route = createFileRoute("/planner")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    vehicle: "car" | "bike";
    start?: string;
    dest?: string;
    range?: number;
  } => ({
    vehicle: search.vehicle === "bike" ? "bike" : "car",
    start: typeof search.start === "string" ? search.start : undefined,
    dest: typeof search.dest === "string" ? search.dest : undefined,
    range:
      typeof search.range === "number"
        ? search.range
        : typeof search.range === "string" && !isNaN(Number(search.range))
          ? Number(search.range)
          : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Trip Planner — EV Informatics" },
      { name: "description", content: "Plan an EV road trip with range-aware charging stops." },
      { property: "og:title", content: "Trip Planner — EV Informatics" },
      {
        property: "og:description",
        content: "Plan an EV road trip with range-aware charging stops.",
      },
    ],
  }),
  component: PlannerPage,
});

export interface RouteLeg {
  fromLabel: string;
  toLabel: string;
  distanceKm: number;
  safeRangeKm: number;
  fullRangeKm: number;
  status: "fine" | "caution" | "severe" | "extreme";
  overageKm: number;
}

interface PlanResult {
  start: string;
  destination: string;
  vehicleType: VehicleType;
  rangeKm: number;
  safeRangeKm: number;
  distanceKm: number;
  durationMin: number;
  source: "osrm" | "straight-line";
  routeCoordinates: [number, number][];
  endpoints: { start: MapStop; end: MapStop };
  withinRange: boolean;
  stops: MapStop[];
  journeyStops: JourneyStop[];
  stopsNeeded: number;
  routeFullyCovered: boolean;
  legs: RouteLeg[];
  overallSafety: "fine" | "caution" | "severe" | "extreme";
}

const RANGE_SAFETY_FACTOR = 0.85;
const MAX_DISPLAYABLE_STOPS = 12;

function selectSpacedStops(
  candidates: RouteStation[],
  rangeKm: number,
  totalDistanceKm: number,
  maxStops: number,
): RouteStation[] {
  const usableRangeKm = rangeKm * RANGE_SAFETY_FACTOR;
  const sorted = [...candidates].sort((a, b) => a.alongRouteKm - b.alongRouteKm);
  const stops: RouteStation[] = [];
  let position = 0;

  while (stops.length < maxStops && totalDistanceKm - position > usableRangeKm) {
    const reachLimit = position + usableRangeKm;
    const withinReach = sorted.filter(
      (s) => s.alongRouteKm > position && s.alongRouteKm <= reachLimit,
    );

    let pick: RouteStation | undefined;
    if (withinReach.length > 0) {
      pick = withinReach.reduce((a, b) => (a.alongRouteKm > b.alongRouteKm ? a : b));
    } else {
      const ahead = sorted.filter((s) => s.alongRouteKm > position);
      if (ahead.length === 0) break;
      pick = ahead.reduce((a, b) => (a.alongRouteKm < b.alongRouteKm ? a : b));
    }

    stops.push(pick);
    position = pick.alongRouteKm;
  }

  return stops;
}

function computeRouteLegs(
  startLabel: string,
  destLabel: string,
  chosenStops: RouteStation[],
  totalDistanceKm: number,
  rangeKm: number,
  vehicleType: VehicleType,
): { legs: RouteLeg[]; overallSafety: "fine" | "caution" | "severe" | "extreme" } {
  const safeRangeKm = Math.round(rangeKm * RANGE_SAFETY_FACTOR);
  const legs: RouteLeg[] = [];

  const waypoints = [
    { label: startLabel, alongKm: 0 },
    ...chosenStops.map((s) => ({ label: s.name, alongKm: s.alongRouteKm })),
    { label: destLabel, alongKm: totalDistanceKm },
  ];

  let overallSafety: "fine" | "caution" | "severe" | "extreme" = "fine";

  for (let i = 0; i < waypoints.length - 1; i++) {
    const from = waypoints[i];
    const to = waypoints[i + 1];
    const dist = Math.max(0, to.alongKm - from.alongKm);

    let status: "fine" | "caution" | "severe" | "extreme" = "fine";
    let overageKm = 0;

    if (vehicleType === "bike" && dist > safeRangeKm * 2) {
      status = "extreme";
      overageKm = Math.round(dist - safeRangeKm);
      overallSafety = "extreme";
    } else if (dist > rangeKm * 1.0) {
      status = "severe";
      overageKm = Math.round(dist - safeRangeKm);
      if (overallSafety !== "extreme") overallSafety = "severe";
    } else if (dist > safeRangeKm) {
      status = "caution";
      overageKm = Math.round(dist - safeRangeKm);
      if (overallSafety !== "extreme" && overallSafety !== "severe") overallSafety = "caution";
    }

    legs.push({
      fromLabel: from.label,
      toLabel: to.label,
      distanceKm: Number(dist.toFixed(1)),
      safeRangeKm,
      fullRangeKm: rangeKm,
      status,
      overageKm,
    });
  }

  return { legs, overallSafety };
}

function PlannerPage() {
  const { vehicle, start: searchStart, dest: searchDest, range: searchRange } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [result, setResult] = useState<PlanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [initialStart, setInitialStart] = useState<GeocodeResult | null>(null);
  const [initialDest, setInitialDest] = useState<GeocodeResult | null>(null);
  const isPlanningRef = useRef(false);
  const { data: meta } = useQuery({
    queryKey: ["meta"],
    queryFn: fetchMeta,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!searchStart || !searchDest) return;
    let cancelled = false;

    async function autoResolveAndPlan() {
      const resolve = async (q: string): Promise<GeocodeResult> => {
        const lower = q.trim().toLowerCase();
        if (lower === "trichy" || lower.includes("tiruchirappalli")) {
          return {
            label: "Tiruchirappalli, Tamil Nadu",
            lat: 10.8071144,
            lng: 78.6880939,
            type: "city",
          };
        }
        if (lower === "madurai") {
          return {
            label: "Madurai, Tamil Nadu",
            lat: 9.9261153,
            lng: 78.1140983,
            type: "city",
          };
        }
        const res = await geocodePlace(q);
        if (res && res.length > 0) return res[0];
        throw new Error(`Location "${q}" not found`);
      };

      try {
        const [startPlace, destPlace] = await Promise.all([
          resolve(searchStart!),
          resolve(searchDest!),
        ]);
        if (cancelled) return;
        setInitialStart(startPlace);
        setInitialDest(destPlace);
        handlePlan({
          start: startPlace,
          destination: destPlace,
          rangeKm: searchRange ?? (vehicle === "bike" ? 100 : 300),
          vehicleType: vehicle,
        });
      } catch (e) {
        console.error("Auto-plan error:", e);
      }
    }

    autoResolveAndPlan();
    return () => {
      cancelled = true;
    };
  }, [searchStart, searchDest, vehicle, searchRange]);

  async function handlePlan(plan: TripPlan) {
    if (isPlanningRef.current) return;
    isPlanningRef.current = true;
    setError(null);
    setResult(null);

    const startCoords = { lat: plan.start.lat, lng: plan.start.lng };
    const endCoords = { lat: plan.destination.lat, lng: plan.destination.lng };

    setLoading(true);
    try {
      const route = await fetchRoute(startCoords, endCoords);
      const withinRange = route.distanceKm <= plan.rangeKm;

      let stops: MapStop[] = [];
      let journeyStops: JourneyStop[] = [];
      let stopsNeeded = 0;
      let routeFullyCovered = true;
      let chosen: RouteStation[] = [];

      if (!withinRange) {
        const usableRangeKm = plan.rangeKm * RANGE_SAFETY_FACTOR;
        stopsNeeded = Math.max(0, Math.ceil(route.distanceKm / usableRangeKm) - 1);
        const maxStopsToShow = Math.min(stopsNeeded, MAX_DISPLAYABLE_STOPS);

        const nearby = await fetchRouteStations({
          startLat: startCoords.lat,
          startLng: startCoords.lng,
          endLat: endCoords.lat,
          endLng: endCoords.lng,
          path: downsampleRoute(route.coordinates),
          vehicleType: plan.vehicleType,
        });

        chosen = selectSpacedStops(nearby, plan.rangeKm, route.distanceKm, maxStopsToShow);
        const lastPosition = chosen.length > 0 ? chosen[chosen.length - 1].alongRouteKm : 0;
        routeFullyCovered = route.distanceKm - lastPosition <= usableRangeKm;

        const predictions = await Promise.all(
          chosen.map((s) => fetchPrediction(s.id).catch(() => null)),
        );

        journeyStops = chosen.map((s, i) => ({
          name: s.name,
          operator: s.operator,
          lat: s.lat,
          lng: s.lng,
          connectorType: s.connectorType,
          powerRatingKW: s.powerRatingKW,
          connectors: s.connectors,
          amenityTags: s.amenityTags,
          estimatedWaitMinutes: predictions[i]?.estimatedWaitMinutes,
          currentStatus: s.currentStatus,
        }));

        stops = journeyStops.map((s) => ({
          lat: s.lat,
          lng: s.lng,
          label: `${s.name} (${s.operator})`,
          estimatedWaitMinutes: s.estimatedWaitMinutes,
        }));
      }

      const { legs, overallSafety } = computeRouteLegs(
        plan.start.label,
        plan.destination.label,
        chosen,
        route.distanceKm,
        plan.rangeKm,
        plan.vehicleType,
      );

      setResult({
        start: plan.start.label,
        destination: plan.destination.label,
        vehicleType: plan.vehicleType,
        rangeKm: plan.rangeKm,
        safeRangeKm: Math.round(plan.rangeKm * RANGE_SAFETY_FACTOR),
        distanceKm: route.distanceKm,
        durationMin: route.durationMin,
        source: route.source,
        routeCoordinates: route.coordinates,
        endpoints: {
          start: { lat: startCoords.lat, lng: startCoords.lng, label: plan.start.label },
          end: { lat: endCoords.lat, lng: endCoords.lng, label: plan.destination.label },
        },
        withinRange,
        stops,
        journeyStops,
        stopsNeeded,
        routeFullyCovered,
        legs,
        overallSafety,
      });
    } catch {
      setError("Couldn't plan this route. Please try again.");
    } finally {
      setLoading(false);
      isPlanningRef.current = false;
    }
  }

  async function handleDownloadPdf() {
    if (!result) return;
    setDownloading(true);
    try {
      await downloadJourneyPdf({
        start: result.start,
        destination: result.destination,
        rangeKm: result.rangeKm,
        distanceKm: result.distanceKm,
        durationMin: result.durationMin,
        source: result.source,
        routeCoordinates: result.routeCoordinates,
        stops: result.journeyStops,
        endpoints: {
          start: { lat: result.endpoints.start.lat, lng: result.endpoints.start.lng },
          end: { lat: result.endpoints.end.lat, lng: result.endpoints.end.lng },
        },
        stopsNeeded: result.stopsNeeded,
        routeFullyCovered: result.routeFullyCovered,
      });
    } catch {
      toast.error("Couldn't generate the PDF. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col text-foreground lg:h-screen">
      <TopNavbar activeView="planner" />
      <div className="relative flex flex-1 flex-col overflow-visible lg:flex-row lg:overflow-hidden">
        <div className="m-4 flex flex-col gap-4 lg:mr-0 lg:w-full lg:max-w-md lg:shrink-0 lg:overflow-y-auto">
          <TripPlannerForm
            vehicleType={vehicle}
            onVehicleTypeChange={(next: VehicleType) => navigate({ search: { vehicle: next } })}
            onPlan={handlePlan}
            loading={loading}
            initialStart={initialStart}
            initialDestination={initialDest}
          />

          {loading && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 font-sans text-sm font-semibold text-amber-400">
              Planning route…
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 font-sans text-sm font-semibold text-rose-400">
              {error}
            </div>
          )}

          {result && (
            <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 font-sans text-sm shadow-lg shadow-black/20">
              <div className="flex items-center justify-between">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
                  {result.vehicleType === "bike" ? (
                    <Bike className="h-3.5 w-3.5" />
                  ) : (
                    <Car className="h-3.5 w-3.5" />
                  )}
                  {result.vehicleType === "bike" ? "Bike route" : "Car route"}
                </div>

                <span className="text-xs text-muted-foreground">
                  Safe Range: <strong>{result.safeRangeKm} km</strong> (85% of {result.rangeKm}km)
                </span>
              </div>

              <div>
                <p>
                  Distance: <strong>{result.distanceKm.toFixed(1)} km</strong>
                </p>
                <p>
                  Est. travel time: <strong>{formatDuration(result.durationMin)}</strong>
                </p>
              </div>

              {/* OSRM Fallback Banner */}
              {result.source === "straight-line" && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs font-semibold text-amber-300">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    Could not fetch actual road directions. Route suggestions and distance estimates
                    are based on straight-line calculations and may be incomplete.
                  </div>
                </div>
              )}

              {/* Overall Safety Banner */}
              {result.overallSafety === "fine" ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-300">
                  <CheckCircle className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>
                    All leg distances are within safe usable range (85% battery threshold).
                  </span>
                </div>
              ) : result.overallSafety === "caution" ? (
                <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs font-semibold text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>
                    Caution: One or more legs exceed safe usable range ({result.safeRangeKm}km), but
                    stay within full battery range ({result.rangeKm}km).
                  </span>
                </div>
              ) : result.overallSafety === "extreme" ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs font-medium text-sky-200">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                  <span>
                    This trip includes a genuinely unreachable stretch for a two/three-wheeler on
                    public fast-charging. You will need a full charge before starting or an unlisted
                    charging source to complete it.
                  </span>
                </div>
              ) : result.vehicleType === "bike" ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs font-medium text-sky-200">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                  <span>
                    Limited public fast-charging for two/three-wheelers along this route — most
                    riders charge at home overnight. If you&apos;re relying on public charging for
                    this trip, plan ahead.
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-300">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
                  <span>
                    High Risk: One or more legs exceed full vehicle range ({result.rangeKm}km)!
                    Infrastructure gaps exist along this route.
                  </span>
                </div>
              )}

              {/* Leg-by-leg Audit */}
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Leg-by-Leg Safety Audit
                </span>
                {result.legs.map((leg, idx) => {
                  const isBike = result.vehicleType === "bike";
                  let badgeClass = "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
                  let labelText = "Safe Range OK";
                  let extremeDesc: React.ReactNode = null;

                  if (leg.status === "caution") {
                    badgeClass = isBike
                      ? "border-sky-500/30 bg-sky-500/10 text-sky-300"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-300";
                    labelText = `+${leg.overageKm} km over safe range`;
                  } else if (leg.status === "severe") {
                    badgeClass = isBike
                      ? "border-sky-500/30 bg-sky-500/10 text-sky-300"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-300";
                    labelText = isBike
                      ? `+${leg.overageKm} km beyond single charge`
                      : `+${leg.overageKm} km OVER MAX RANGE!`;
                  } else if (leg.status === "extreme") {
                    badgeClass = "border-sky-500/50 bg-sky-500/20 text-sky-200";
                    labelText = `+${leg.overageKm} km beyond single charge`;
                    extremeDesc = (
                      <div className="mt-2 text-[11px] leading-relaxed text-sky-200/80">
                        This stretch has no charging option within reach — it&apos;s over{" "}
                        {(leg.distanceKm / leg.safeRangeKm).toFixed(1)}x your bike&apos;s safe
                        range. This leg isn&apos;t realistically completable via public charging;
                        you&apos;d need a full charge before starting or an unlisted charging
                        source.
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`leg-${idx}`}
                      className="flex flex-col rounded-xl border border-border bg-secondary/30 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="font-semibold text-foreground">
                            Leg {idx + 1}: {leg.fromLabel} &rarr; {leg.toLabel}
                          </span>
                          <span className="text-muted-foreground">
                            {leg.distanceKm} km (Safe Limit: {leg.safeRangeKm} km)
                          </span>
                        </div>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${badgeClass}`}
                        >
                          {labelText}
                        </span>
                      </div>
                      {extremeDesc}
                    </div>
                  );
                })}
              </div>

              {/* Stops List */}
              {result.journeyStops.length > 0 && (
                <div className="flex flex-col gap-2 border-t border-border pt-3">
                  <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    Charging Stops ({result.journeyStops.length})
                  </span>
                  {result.journeyStops.map((s, i) => (
                    <div
                      key={`${s.name}-${i}`}
                      className="flex flex-col gap-1 rounded-xl border border-border bg-secondary/40 px-3 py-2.5 text-xs"
                    >
                      <p className="font-semibold text-foreground">
                        {i + 1}. {s.name}
                      </p>
                      <p className="text-muted-foreground">{s.operator}</p>
                      <p className="text-muted-foreground">
                        {s.connectors && s.connectors.length > 0
                          ? s.connectors
                              .map((c) => `${c.connectorType} (${c.powerRatingKW}kW)`)
                              .join(", ")
                          : `${s.connectorType || "Unknown"} (${s.powerRatingKW || 22}kW)`}
                      </p>
                      {s.amenityTags && s.amenityTags.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {s.amenityTags.map((tag: string) => {
                            const isConfirmed = tag.startsWith("onsite:");
                            const isNearby = tag.startsWith("nearby:");
                            const name = tag.replace(/^(onsite|nearby|inferred):/, "");
                            const prefix = isConfirmed
                              ? "Onsite "
                              : isNearby
                                ? "Nearby "
                                : "Inferred ";
                            const badgeColor = isConfirmed
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                              : isNearby
                                ? "bg-blue-500/15 text-blue-300 border-blue-500/30"
                                : "bg-purple-500/15 text-purple-300 border-purple-500/30";
                            return (
                              <span
                                key={tag}
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badgeColor}`}
                              >
                                {prefix}
                                {name.charAt(0).toUpperCase() + name.slice(1)}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {result.journeyStops.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={downloading}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 font-sans text-sm font-semibold text-primary-foreground shadow-md shadow-primary/20 transition-all hover:brightness-110 disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  {downloading ? "Generating PDF…" : "Download Offline Journey PDF"}
                </button>
              )}

              <details className="mt-1 rounded-xl border border-border bg-secondary/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-semibold text-foreground hover:text-primary">
                  Dataset &amp; Coverage Note
                </summary>
                <p className="mt-1.5 leading-relaxed">
                  Route stop selection searches real Indian charging infrastructure from Open Charge
                  Map
                  {meta?.totalStations
                    ? ` (${meta.totalStations.toLocaleString()} stations indexed)`
                    : ""}
                  . While comprehensive, crowd-sourced registries may reflect a subset of total
                  real-world deployments.
                </p>
              </details>
            </div>
          )}
        </div>

        <div className="relative mx-4 mb-4 h-80 shrink-0 overflow-hidden rounded-lg border border-border lg:m-0 lg:h-auto lg:flex-1 lg:rounded-none lg:border-0">
          <MapPlaceholder
            stations={[]}
            routeCoordinates={result?.routeCoordinates}
            endpoints={result?.endpoints}
            stops={result?.stops}
            center={
              result?.endpoints.start
                ? [result.endpoints.start.lat, result.endpoints.start.lng]
                : undefined
            }
          />
        </div>
      </div>
    </div>
  );
}
