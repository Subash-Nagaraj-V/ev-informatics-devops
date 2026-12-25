import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Car, Download, AlertTriangle, CheckCircle, ShieldAlert, Info } from "lucide-react";
import { toast } from "sonner";
import { TopNavbar } from "@/components/ev/TopNavbar";
import {
  isTooClose,
  normalizeCorridor,
  TripPlannerForm,
  type TripPlan,
} from "@/components/ev/TripPlannerForm";
import { MapPlaceholder } from "@/components/ev/MapPlaceholder";
import type { MapStop } from "@/components/ev/MapView";
import { useIsMobile } from "@/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import { downsampleRoute, fetchRoute } from "@/lib/routing";
import {
  fetchMeta,
  fetchPrediction,
  fetchRouteStations,
  type GeocodeResult,
  type RouteStation,
} from "@/lib/api";
import { downloadJourneyPdf, type JourneyStop } from "@/lib/journeyPdf";
import { formatDuration } from "@/lib/formatDuration";

export const Route = createFileRoute("/planner")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    start?: string;
    dest?: string;
    range?: number;
    startLat?: number;
    startLng?: number;
    destLat?: number;
    destLng?: number;
    corridor?: number;
  } => ({
    start: typeof search.start === "string" && search.start.trim() ? search.start : undefined,
    dest: typeof search.dest === "string" && search.dest.trim() ? search.dest : undefined,
    range: (() => {
      const value = parseSearchNumber(search.range);
      return value !== undefined && value >= 1 ? value : undefined;
    })(),
    startLat: parseSearchCoordinate(search.startLat, 90),
    startLng: parseSearchCoordinate(search.startLng, 180),
    destLat: parseSearchCoordinate(search.destLat, 90),
    destLng: parseSearchCoordinate(search.destLng, 180),
    corridor: (() => {
      const normalized = normalizeCorridor(search.corridor);
      return search.corridor === normalized || search.corridor === Number(normalized)
        ? Number(normalized)
        : undefined;
    })(),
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
  status: "fine" | "caution" | "severe";
  overageKm: number;
}

interface PlanResult {
  start: string;
  destination: string;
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
  overallSafety: "fine" | "caution" | "severe";
  corridorKm: number;
}

const RANGE_SAFETY_FACTOR = 0.85;
const MAX_DISPLAYABLE_STOPS = 12;

function parseSearchNumber(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseSearchCoordinate(value: unknown, limit: number): number | undefined {
  const parsed = parseSearchNumber(value);
  return parsed !== undefined && parsed >= -limit && parsed <= limit ? parsed : undefined;
}

function placeFromSearch(
  label: string | undefined,
  lat: number | undefined,
  lng: number | undefined,
): GeocodeResult | null {
  if (!label || lat === undefined || lng === undefined) return null;
  return { label, lat, lng, type: null };
}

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
): { legs: RouteLeg[]; overallSafety: "fine" | "caution" | "severe" } {
  const safeRangeKm = Math.round(rangeKm * RANGE_SAFETY_FACTOR);
  const legs: RouteLeg[] = [];

  const waypoints = [
    { label: startLabel, alongKm: 0 },
    ...chosenStops.map((s) => ({ label: s.name, alongKm: s.alongRouteKm })),
    { label: destLabel, alongKm: totalDistanceKm },
  ];

  let overallSafety: "fine" | "caution" | "severe" = "fine";

  for (let i = 0; i < waypoints.length - 1; i++) {
    const from = waypoints[i];
    const to = waypoints[i + 1];
    const dist = Math.max(0, to.alongKm - from.alongKm);

    let status: "fine" | "caution" | "severe" = "fine";
    let overageKm = 0;

    if (dist > rangeKm * 1.0) {
      status = "severe";
      overageKm = Math.round(dist - safeRangeKm);
      overallSafety = "severe";
    } else if (dist > safeRangeKm) {
      status = "caution";
      overageKm = Math.round(dist - safeRangeKm);
      if (overallSafety !== "severe") overallSafety = "caution";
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
  const {
    start: searchStart,
    dest: searchDest,
    range: searchRange,
    startLat: searchStartLat,
    startLng: searchStartLng,
    destLat: searchDestLat,
    destLng: searchDestLng,
    corridor: searchCorridor,
  } = Route.useSearch();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [result, setResult] = useState<PlanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [mobileFormExpanded, setMobileFormExpanded] = useState(true);
  const [initialStart, setInitialStart] = useState<GeocodeResult | null>(() =>
    placeFromSearch(searchStart, searchStartLat, searchStartLng),
  );
  const [initialDest, setInitialDest] = useState<GeocodeResult | null>(() =>
    placeFromSearch(searchDest, searchDestLat, searchDestLng),
  );
  const [initialRangeKm, setInitialRangeKm] = useState<number | undefined>(() => searchRange);
  const [initialCorridorKm, setInitialCorridorKm] = useState<number>(() =>
    Number(normalizeCorridor(searchCorridor)),
  );
  const [activePlan, setActivePlan] = useState<TripPlan | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const isPlanningRef = useRef(false);
  const autoPlanKeyRef = useRef<string | null>(null);
  const copiedTimeoutRef = useRef<number | null>(null);
  const { data: meta } = useQuery({
    queryKey: ["meta"],
    queryFn: fetchMeta,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (result && isMobile) setMobileFormExpanded(false);
  }, [result, isMobile]);

  useEffect(() => {
    const startPlace = placeFromSearch(searchStart, searchStartLat, searchStartLng);
    const destPlace = placeFromSearch(searchDest, searchDestLat, searchDestLng);
    setInitialStart(startPlace);
    setInitialDest(destPlace);
    setInitialRangeKm(searchRange);
    setInitialCorridorKm(Number(normalizeCorridor(searchCorridor)));

    if (
      !startPlace ||
      !destPlace ||
      searchRange === undefined ||
      isTooClose(startPlace, destPlace)
    ) {
      return;
    }

    const autoPlanKey = JSON.stringify([
      startPlace.label,
      startPlace.lat,
      startPlace.lng,
      destPlace.label,
      destPlace.lat,
      destPlace.lng,
      searchRange,
      Number(normalizeCorridor(searchCorridor)),
    ]);
    if (autoPlanKeyRef.current === autoPlanKey) return;
    autoPlanKeyRef.current = autoPlanKey;
    handlePlan({
      start: startPlace,
      destination: destPlace,
      rangeKm: searchRange,
      corridorKm: Number(normalizeCorridor(searchCorridor)),
    });
  }, [
    searchStart,
    searchDest,
    searchRange,
    searchStartLat,
    searchStartLng,
    searchDestLat,
    searchDestLng,
    searchCorridor,
  ]);

  useEffect(
    () => () => {
      if (copiedTimeoutRef.current !== null) window.clearTimeout(copiedTimeoutRef.current);
    },
    [],
  );

  async function handlePlan(plan: TripPlan) {
    if (isPlanningRef.current || isTooClose(plan.start, plan.destination)) return;
    isPlanningRef.current = true;
    setActivePlan(plan);
    setMobileFormExpanded(true);
    setError(null);
    setResult(null);

    const startCoords = { lat: plan.start.lat, lng: plan.start.lng };
    const endCoords = { lat: plan.destination.lat, lng: plan.destination.lng };

    setLoading(true);
    try {
      const route = await fetchRoute(startCoords, endCoords);
      const withinRange = route.distanceKm <= plan.rangeKm;
      const safeRangeKm = plan.rangeKm * RANGE_SAFETY_FACTOR;

      let stops: MapStop[] = [];
      let journeyStops: JourneyStop[] = [];
      let stopsNeeded = 0;
      let routeFullyCovered = true;
      let chosen: RouteStation[] = [];

      if (route.distanceKm > safeRangeKm) {
        const usableRangeKm = safeRangeKm;
        stopsNeeded = Math.max(0, Math.ceil(route.distanceKm / usableRangeKm) - 1);
        // stopsNeeded is only the ideal minimum for evenly spaced stops. Real stations are
        // sparser, so let the picker add stops (up to the display cap) until the rest of
        // the route fits the usable range.
        const maxStopsToShow = MAX_DISPLAYABLE_STOPS;

        const simplifiedPath = downsampleRoute(route.coordinates);
        const routePath =
          simplifiedPath.length > 500
            ? Array.from(
                { length: 500 },
                (_, index) =>
                  simplifiedPath[Math.round((index * (simplifiedPath.length - 1)) / 499)],
              )
            : simplifiedPath;
        const nearby = await fetchRouteStations({
          startLat: startCoords.lat,
          startLng: startCoords.lng,
          endLat: endCoords.lat,
          endLng: endCoords.lng,
          path: routePath,
          bufferKm: plan.corridorKm,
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
      );

      setResult({
        start: plan.start.label,
        destination: plan.destination.label,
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
        corridorKm: plan.corridorKm,
      });
      autoPlanKeyRef.current = JSON.stringify([
        plan.start.label,
        plan.start.lat,
        plan.start.lng,
        plan.destination.label,
        plan.destination.lat,
        plan.destination.lng,
        plan.rangeKm,
        plan.corridorKm,
      ]);
      void navigate({
        to: "/planner",
        replace: true,
        search: {
          start: plan.start.label,
          dest: plan.destination.label,
          startLat: plan.start.lat,
          startLng: plan.start.lng,
          destLat: plan.destination.lat,
          destLng: plan.destination.lng,
          range: plan.rangeKm,
          corridor: plan.corridorKm,
        },
      });
    } catch {
      setError("Couldn't plan this route. Please try again.");
    } finally {
      setLoading(false);
      isPlanningRef.current = false;
    }
  }

  async function handleCopyLink() {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      const textarea = document.createElement("textarea");
      textarea.value = window.location.href;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      } finally {
        textarea.remove();
      }
    }

    if (!copied) {
      toast.error("Couldn't copy the link. Please copy the URL from your browser.");
      return;
    }

    setLinkCopied(true);
    if (copiedTimeoutRef.current !== null) window.clearTimeout(copiedTimeoutRef.current);
    copiedTimeoutRef.current = window.setTimeout(() => setLinkCopied(false), 2000);
  }

  function handleSearchWider() {
    if (!activePlan || !result || result.corridorKm >= 25) return;
    const nextCorridor = result.corridorKm === 7 ? 15 : 25;
    handlePlan({ ...activePlan, corridorKm: nextCorridor });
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
        legs: result.legs.map((leg) => ({
          from: leg.fromLabel,
          to: leg.toLabel,
          distanceKm: leg.distanceKm,
          exceedsSafeRange: leg.status !== "fine",
          overageKm: leg.overageKm,
        })),
        safeRangeKm: result.safeRangeKm,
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
      <div className="relative flex flex-1 flex-col overflow-visible md:flex-row md:overflow-hidden">
        <div className="m-3 flex flex-col gap-3 md:m-4 md:mr-0 md:w-full md:max-w-md md:shrink-0 md:gap-4 md:overflow-y-auto">
          {isMobile && result && !mobileFormExpanded ? (
            <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 font-sans text-sm shadow-lg shadow-foreground/5">
              <span className="min-w-0 flex-1 break-words whitespace-normal font-medium">
                {result.start.split(",")[0].trim()} → {result.destination.split(",")[0].trim()} ·{" "}
                {result.rangeKm} km range
              </span>
              <button
                type="button"
                onClick={() => setMobileFormExpanded(true)}
                className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
              >
                Edit
              </button>
            </div>
          ) : (
            <div className="[&>div]:p-4 [&>div>form]:space-y-3 [&>div>h1]:mb-3 md:[&>div]:p-6 md:[&>div>form]:space-y-4 md:[&>div>h1]:mb-6">
              <TripPlannerForm
                onPlan={handlePlan}
                loading={loading}
                initialStart={initialStart}
                initialDestination={initialDest}
                initialRangeKm={initialRangeKm}
                initialCorridorKm={initialCorridorKm}
              />
            </div>
          )}

          {loading && (
            <div className="rounded-xl border border-status-charging/30 bg-status-charging/10 px-4 py-2.5 font-sans text-sm font-semibold text-status-charging">
              Planning route…
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-status-fault/30 bg-status-fault/10 px-4 py-2.5 font-sans text-sm font-semibold text-status-fault">
              {error}
            </div>
          )}

          {isMobile && result && (
            <div className="flex flex-col gap-3 font-sans text-sm">
              <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-lg shadow-foreground/5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
                    <Car className="h-3.5 w-3.5" />
                    EV Route
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-right text-xs text-muted-foreground">
                      Safe range: <strong>{result.safeRangeKm} km</strong>
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="shrink-0 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
                    >
                      {linkCopied ? "Link copied" : "Copy link"}
                    </button>
                  </div>
                </div>

                <SafetyBanner result={result} />
                <CorridorNotice
                  result={result}
                  loading={loading}
                  onSearchWider={handleSearchWider}
                />

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <span>
                    Distance: <strong>{result.distanceKm.toFixed(1)} km</strong>
                  </span>
                  <span>
                    Est. travel time: <strong>{formatDuration(result.durationMin)}</strong>
                  </span>
                </div>

                {result.source === "straight-line" && (
                  <div className="flex items-start gap-2 rounded-xl border border-status-charging/30 bg-status-charging/10 p-3 text-xs font-semibold text-status-charging">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      Could not fetch actual road directions. Route suggestions and distance
                      estimates are based on straight-line calculations and may be incomplete.
                    </div>
                  </div>
                )}
              </div>

              {result.journeyStops.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={downloading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 font-sans text-sm font-semibold text-primary-foreground shadow-md shadow-primary/20 transition-all hover:brightness-110 disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  {downloading ? "Generating PDF…" : "Download Offline Journey PDF"}
                </button>
              )}

              <div className="relative h-[40vh] min-h-64 overflow-hidden rounded-xl border border-border">
                <MapPlaceholder
                  stations={[]}
                  routeCoordinates={result.routeCoordinates}
                  endpoints={result.endpoints}
                  stops={result.stops}
                  center={[result.endpoints.start.lat, result.endpoints.start.lng]}
                />
              </div>

              <details className="rounded-xl border border-border bg-card px-3.5 py-3 text-xs">
                <summary className="cursor-pointer font-bold uppercase tracking-wide text-muted-foreground hover:text-primary">
                  Leg-by-leg safety audit ({result.legs.length})
                </summary>
                <div className="mt-3 flex flex-col gap-2">
                  <LegAuditItems legs={result.legs} />
                </div>
              </details>

              <details className="rounded-xl border border-border bg-card px-3.5 py-3 text-xs">
                <summary className="cursor-pointer font-bold uppercase tracking-wide text-muted-foreground hover:text-primary">
                  Charging stops ({result.journeyStops.length})
                </summary>
                <div className="mt-3 flex flex-col gap-2">
                  {result.journeyStops.length > 0 ? (
                    <ChargingStopItems stops={result.journeyStops} />
                  ) : (
                    <p className="text-muted-foreground">
                      No charging stops are needed for this route.
                    </p>
                  )}
                </div>
              </details>

              <details className="rounded-xl border border-border bg-secondary/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-semibold text-foreground hover:text-primary">
                  Dataset &amp; Coverage Note
                </summary>
                <p className="mt-1.5 leading-relaxed">
                  Open Charge Map station data
                  {meta?.totalStations
                    ? ` (${meta.totalStations.toLocaleString()} stations indexed)`
                    : ""}
                  . Crowd-sourced registries may reflect a subset of real-world deployments.
                </p>
              </details>
            </div>
          )}

          {!isMobile && result && (
            <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 font-sans text-sm shadow-lg shadow-foreground/5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
                  <Car className="h-3.5 w-3.5" />
                  EV Route
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-right text-xs text-muted-foreground">
                    Safe Range: <strong>{result.safeRangeKm} km</strong> (85% of {result.rangeKm}km)
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="shrink-0 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
                  >
                    {linkCopied ? "Link copied" : "Copy link"}
                  </button>
                </div>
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
                <div className="flex items-start gap-2 rounded-xl border border-status-charging/30 bg-status-charging/10 p-3 text-xs font-semibold text-status-charging">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    Could not fetch actual road directions. Route suggestions and distance estimates
                    are based on straight-line calculations and may be incomplete.
                  </div>
                </div>
              )}

              {/* Overall Safety Banner */}
              {result.overallSafety === "fine" ? (
                <div className="flex items-center gap-2 rounded-xl border border-status-available/30 bg-status-available/10 p-3 text-xs font-semibold text-status-available">
                  <CheckCircle className="h-4 w-4 shrink-0 text-status-available" />
                  <span>
                    All leg distances are within safe usable range (85% battery threshold).
                  </span>
                </div>
              ) : result.overallSafety === "caution" ? (
                <div className="flex items-center gap-2 rounded-xl border border-status-charging/30 bg-status-charging/10 p-3 text-xs font-semibold text-status-charging">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-status-charging" />
                  <span>
                    Caution: One or more legs exceed safe usable range ({result.safeRangeKm}km), but
                    stay within full battery range ({result.rangeKm}km).
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-status-fault/30 bg-status-fault/10 p-3 text-xs font-semibold text-status-fault">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-status-fault" />
                  <span>
                    High Risk: One or more legs exceed full vehicle range ({result.rangeKm}km)!
                    Infrastructure gaps exist along this route.
                  </span>
                </div>
              )}
              <CorridorNotice result={result} loading={loading} onSearchWider={handleSearchWider} />

              {/* Leg-by-leg Audit */}
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Leg-by-Leg Safety Audit
                </span>
                {result.legs.map((leg, idx) => {
                  let badgeClass =
                    "border-status-available/30 bg-status-available/10 text-status-available";
                  let labelText = "Safe Range OK";

                  if (leg.status === "caution") {
                    badgeClass =
                      "border-status-charging/30 bg-status-charging/10 text-status-charging";
                    labelText = `+${leg.overageKm} km over safe range`;
                  } else if (leg.status === "severe") {
                    badgeClass = "border-status-fault/30 bg-status-fault/10 text-status-fault";
                    labelText = `+${leg.overageKm} km OVER MAX RANGE!`;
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
                            const badgeColor =
                              "bg-secondary text-secondary-foreground border-border";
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

        {!isMobile && (
          <div className="relative mx-4 mb-4 h-80 shrink-0 overflow-hidden rounded-lg border border-border md:m-0 md:h-auto md:flex-1 md:rounded-none md:border-0">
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
        )}
      </div>
    </div>
  );
}

function SafetyBanner({ result }: { result: PlanResult }) {
  if (result.overallSafety === "fine") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-status-available/30 bg-status-available/10 p-3 text-xs font-semibold text-status-available">
        <CheckCircle className="h-4 w-4 shrink-0 text-status-available" />
        <span>All leg distances are within safe usable range (85% battery threshold).</span>
      </div>
    );
  }

  if (result.overallSafety === "caution") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-status-charging/30 bg-status-charging/10 p-3 text-xs font-semibold text-status-charging">
        <AlertTriangle className="h-4 w-4 shrink-0 text-status-charging" />
        <span>
          Caution: One or more legs exceed safe usable range ({result.safeRangeKm}km), but stay
          within full battery range ({result.rangeKm}km).
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 rounded-xl border border-status-fault/30 bg-status-fault/10 p-3 text-xs font-semibold text-status-fault">
      <ShieldAlert className="h-4 w-4 shrink-0 text-status-fault" />
      <span>
        High Risk: One or more legs exceed full vehicle range ({result.rangeKm}km)! Infrastructure
        gaps exist along this route.
      </span>
    </div>
  );
}

function CorridorNotice({
  result,
  loading,
  onSearchWider,
}: {
  result: PlanResult;
  loading: boolean;
  onSearchWider: () => void;
}) {
  if (!result.legs.some((leg) => leg.status !== "fine")) return null;

  if (result.corridorKm >= 25) {
    return (
      <div
        role="status"
        className="rounded-xl border border-status-charging/30 bg-status-charging/10 p-3 text-xs font-semibold text-status-charging"
      >
        Even a 25 km corridor found no charger on that stretch.
      </div>
    );
  }

  const nextWidth = result.corridorKm === 7 ? 15 : 25;
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-xl border border-status-charging/30 bg-status-charging/10 p-3 text-xs font-semibold text-status-charging sm:flex-row sm:items-center sm:justify-between"
    >
      <span>
        No charger was found within {result.corridorKm} km of the road for part of this trip. A
        wider corridor may find one.
      </span>
      <button
        type="button"
        disabled={loading}
        onClick={onSearchWider}
        className="shrink-0 rounded-lg border border-status-charging/40 px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-status-charging/10 disabled:opacity-50"
      >
        Search within {nextWidth} km
      </button>
    </div>
  );
}

function LegAuditItems({ legs }: { legs: RouteLeg[] }) {
  return (
    <>
      {legs.map((leg, idx) => {
        let badgeClass = "border-status-available/30 bg-status-available/10 text-status-available";
        let labelText = "Safe Range OK";

        if (leg.status === "caution") {
          badgeClass = "border-status-charging/30 bg-status-charging/10 text-status-charging";
          labelText = `+${leg.overageKm} km over safe range`;
        } else if (leg.status === "severe") {
          badgeClass = "border-status-fault/30 bg-status-fault/10 text-status-fault";
          labelText = `+${leg.overageKm} km OVER MAX RANGE!`;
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
              <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${badgeClass}`}>
                {labelText}
              </span>
            </div>
          </div>
        );
      })}
    </>
  );
}

function ChargingStopItems({ stops }: { stops: JourneyStop[] }) {
  return (
    <>
      {stops.map((s, i) => (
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
              ? s.connectors.map((c) => `${c.connectorType} (${c.powerRatingKW}kW)`).join(", ")
              : `${s.connectorType || "Unknown"} (${s.powerRatingKW || 22}kW)`}
          </p>
          {s.amenityTags && s.amenityTags.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1">
              {s.amenityTags.map((tag: string) => {
                const isConfirmed = tag.startsWith("onsite:");
                const isNearby = tag.startsWith("nearby:");
                const name = tag.replace(/^(onsite|nearby|inferred):/, "");
                const prefix = isConfirmed ? "Onsite " : isNearby ? "Nearby " : "Inferred ";
                const badgeColor = "bg-secondary text-secondary-foreground border-border";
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
    </>
  );
}
