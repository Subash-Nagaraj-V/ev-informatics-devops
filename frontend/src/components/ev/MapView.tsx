/* eslint-disable @typescript-eslint/no-explicit-any */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import type * as LeafletNS from "leaflet";
import type * as ReactLeafletNS from "react-leaflet";
import type MarkerClusterGroupType from "react-leaflet-cluster";
import { getOperatorBadge } from "@/lib/operatorBadge";
import { formatDuration } from "@/lib/formatDuration";
import type { Station, StationStatus } from "./types";
import type { Feature, Polygon } from "geojson";
// Source: Natural Earth Admin-0 Countries (https://github.com/datasets/geo-countries), CC-BY via DataHub
// We processed the original MultiPolygon into an inverted donut mask with the world as the outer ring.
import indiaMask from "@/lib/india-inverted-mask.json";

// Nationwide default view — the network now spans real stations across India,
// not just one city, so the map starts zoomed out and (on the Live Map) snaps
// in to fit the loaded stations once data arrives.
export const INDIA_CENTER: [number, number] = [21.5, 78.9];
export const INDIA_ZOOM = 6;

// Above this zoom, station name labels stay visible without hovering —
// below it, individual markers are usually clustered anyway.
const LABEL_ALWAYS_VISIBLE_ZOOM = 13;
const MARKER_SIZE = 30;
const TILE_URL =
  import.meta.env.VITE_TILE_URL || "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION =
  import.meta.env.VITE_TILE_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export interface MapStop {
  lat: number;
  lng: number;
  label: string;
  estimatedWaitMinutes?: number;
}

interface Props {
  stations: Station[];
  selectedStationId?: string | null;
  onMarkerClick?: (station: Station) => void;
  routeCoordinates?: [number, number][] | null;
  stops?: MapStop[];
  endpoints?: { start: MapStop; end: MapStop } | null;
  center?: [number, number];
  zoom?: number;
  /** Pan/zoom to a specific point on demand (e.g. picking a station from search). */
  flyTo?: { lat: number; lng: number; zoom?: number } | null;
}

const STATUS_COLOR: Record<StationStatus, string> = {
  Available: "var(--status-available)",
  Charging: "var(--status-charging)",
  Fault: "var(--status-fault)",
  Offline: "var(--status-fault)",
};

function buildStationIcon(L: typeof LeafletNS, station: Station, isSelected: boolean) {
  const { initials, color } = getOperatorBadge(station.operator);
  const ring = STATUS_COLOR[station.currentStatus];
  const html = `<div class="ev-marker${isSelected ? " ev-marker--selected" : ""}" style="--badge-bg:${color};--ring-color:${ring};">${initials}</div>`;
  return L.divIcon({
    html,
    className: "ev-marker-wrapper",
    iconSize: [MARKER_SIZE, MARKER_SIZE],
    iconAnchor: [MARKER_SIZE / 2, MARKER_SIZE / 2],
  });
}

function clusterSize(count: number) {
  if (count < 10) return 40;
  if (count < 50) return 48;
  if (count < 200) return 56;
  return 64;
}

type LeafletCluster = { getChildCount: () => number };

function buildClusterIcon(L: typeof LeafletNS, cluster: LeafletCluster) {
  const count = cluster.getChildCount();
  const size = clusterSize(count);
  return L.divIcon({
    html: `<div class="ev-cluster">${count}</div>`,
    className: "ev-cluster-wrapper",
    iconSize: [size, size],
  });
}

// react-leaflet/leaflet touch `window`/`document` at module-evaluation time,
// which crashes under TanStack Start's SSR. Loading them lazily inside a
// client-only effect keeps them out of the server bundle's execution path.
//
// Wrapped in memo so state changes in the parent that have nothing to do
// with the map (opening the station modal, typing in the search box) don't
// cascade into re-rendering the map and all its markers — as long as the
// parent passes stable references (see routes/index.tsx's useCallback
// around onMarkerClick), this component's own render is skipped entirely.
function MapViewImpl({
  stations,
  selectedStationId,
  onMarkerClick,
  routeCoordinates,
  stops,
  endpoints,
  center = INDIA_CENTER,
  zoom = INDIA_ZOOM,
  flyTo,
}: Props) {
  const [mods, setMods] = useState<{
    RL: typeof ReactLeafletNS;
    L: typeof LeafletNS;
    MarkerClusterGroup: typeof MarkerClusterGroupType;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([import("react-leaflet"), import("leaflet"), import("react-leaflet-cluster")])
      .then(([RL, LMod, ClusterMod]) => {
        if (alive)
          setMods({
            RL,
            L: LMod,
            MarkerClusterGroup: ClusterMod.default,
          });
      })
      .catch((err: unknown) => {
        console.error("Failed to load map modules:", err);
        if (alive) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, []);

  if (loadError) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-6 text-center font-sans text-sm text-muted-foreground">
        <p className="font-semibold text-foreground">Couldn't load the map</p>
        <p className="max-w-md text-xs">{loadError}</p>
      </div>
    );
  }

  if (!mods) {
    return (
      <div className="flex h-full w-full items-center justify-center font-mono text-sm font-bold uppercase text-muted-foreground">
        Loading map…
      </div>
    );
  }

  return (
    <MapInner
      RL={mods.RL}
      L={mods.L}
      MarkerClusterGroup={mods.MarkerClusterGroup}
      stations={stations}
      selectedStationId={selectedStationId}
      onMarkerClick={onMarkerClick}
      routeCoordinates={routeCoordinates}
      stops={stops}
      endpoints={endpoints}
      center={center}
      zoom={zoom}
      flyTo={flyTo}
    />
  );
}

export const MapView = memo(MapViewImpl);

function FitBoundsController({
  useMap,
  bounds,
}: {
  useMap: typeof ReactLeafletNS.useMap;
  bounds: [number, number][];
}) {
  const map = useMap();
  useEffect(() => {
    if (bounds.length >= 2) {
      map.fitBounds(bounds as never, { padding: [40, 40], animate: false });
    }
  }, [map, bounds]);
  return null;
}

function FlyToController({
  useMap,
  flyTo,
}: {
  useMap: typeof ReactLeafletNS.useMap;
  flyTo?: { lat: number; lng: number; zoom?: number } | null;
}) {
  const map = useMap();
  const lastKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!flyTo) return;
    const key = `${flyTo.lat},${flyTo.lng}`;
    if (lastKeyRef.current === key) return;
    lastKeyRef.current = key;
    map.flyTo([flyTo.lat, flyTo.lng], flyTo.zoom ?? 15, { duration: 1.1 });
  }, [flyTo, map]);
  return null;
}

function ZoomWatcher({
  useMapEvents,
  onZoomChange,
}: {
  useMapEvents: typeof ReactLeafletNS.useMapEvents;
  onZoomChange: (zoom: number) => void;
}) {
  useMapEvents({
    zoomend: (e) => onZoomChange(e.target.getZoom()),
  });
  return null;
}

interface StationMarkerItemProps {
  Marker: typeof ReactLeafletNS.Marker;
  Tooltip: typeof ReactLeafletNS.Tooltip;
  L: typeof LeafletNS;
  station: Station;
  isSelected: boolean;
  showLabel: boolean;
  onMarkerClick?: (station: Station) => void;
}

function StationMarkerItemImpl({
  Marker,
  Tooltip,
  L,
  station,
  isSelected,
  showLabel,
  onMarkerClick,
}: StationMarkerItemProps) {
  const icon = useMemo(() => buildStationIcon(L, station, isSelected), [L, station, isSelected]);

  return (
    <Marker
      position={[station.lat, station.lng]}
      icon={icon}
      eventHandlers={{ click: () => onMarkerClick?.(station) }}
    >
      {/* Leaflet's Tooltip only reads `permanent` at construction time, so
          force a remount (via key) when crossing the always-visible-label
          zoom threshold instead of relying on a reactive prop update. */}
      <Tooltip
        key={showLabel ? "permanent" : "hover"}
        direction="top"
        offset={[0, -18]}
        opacity={1}
        permanent={showLabel}
        className="brutal-tooltip"
      >
        {station.name} · {station.currentStatus}
      </Tooltip>
    </Marker>
  );
}

// The stations array is refetched wholesale every 15s, so every station
// object gets a brand-new reference each poll even when nothing about it
// actually changed — the ~1,900 real stations in the network would
// otherwise all rebuild their marker icon on every single poll. Comparing
// the specific fields actually used in rendering (rather than object
// identity) means a marker only re-renders when something about it that's
// actually drawn on screen has changed.
function areStationMarkerPropsEqual(prev: StationMarkerItemProps, next: StationMarkerItemProps) {
  return (
    prev.Marker === next.Marker &&
    prev.Tooltip === next.Tooltip &&
    prev.L === next.L &&
    prev.isSelected === next.isSelected &&
    prev.showLabel === next.showLabel &&
    prev.onMarkerClick === next.onMarkerClick &&
    prev.station.id === next.station.id &&
    prev.station.lat === next.station.lat &&
    prev.station.lng === next.station.lng &&
    prev.station.name === next.station.name &&
    prev.station.operator === next.station.operator &&
    prev.station.currentStatus === next.station.currentStatus
  );
}

const StationMarkerItem = memo(StationMarkerItemImpl, areStationMarkerPropsEqual);

function MapInner({
  RL,
  L,
  MarkerClusterGroup,
  stations,
  selectedStationId,
  onMarkerClick,
  routeCoordinates,
  stops,
  endpoints,
  center,
  zoom,
  flyTo,
}: Props & {
  RL: typeof ReactLeafletNS;
  L: typeof LeafletNS;
  MarkerClusterGroup: typeof MarkerClusterGroupType;
}) {
  const {
    MapContainer,
    TileLayer,
    CircleMarker,
    Popup,
    Tooltip,
    Marker,
    Polyline,
    GeoJSON,
    useMap,
    useMapEvents,
  } = RL;
  const [currentZoom, setCurrentZoom] = useState(zoom ?? INDIA_ZOOM);

  const bounds = useMemo(() => {
    const points: [number, number][] = [];
    if (routeCoordinates?.length) points.push(...routeCoordinates);
    if (endpoints)
      points.push(
        [endpoints.start.lat, endpoints.start.lng],
        [endpoints.end.lat, endpoints.end.lng],
      );
    return points;
  }, [routeCoordinates, endpoints]);

  const iconCreateFunction = useMemo(
    () => (cluster: LeafletCluster) => buildClusterIcon(L, cluster),
    [L],
  );

  const showLabels = currentZoom >= LABEL_ALWAYS_VISIBLE_ZOOM;
  const [basemap, setBasemap] = useState<"street" | "satellite">("street");

  return (
    <>
      <MapContainer
        center={center}
        zoom={zoom}
        scrollWheelZoom
        maxBounds={[
          [6.0, 66.0],
          [38.0, 99.0],
        ]}
        maxBoundsViscosity={1.0}
        minZoom={5}
        maxZoom={19}
        className="h-full w-full"
      >
        {basemap === "street" && <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} />}

        {basemap === "satellite" && (
          <TileLayer
            attribution="Tiles &copy; Esri — Esri, Maxar, Earthstar Geographics"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          />
        )}

        {(() => {
          function MaskLayer({ basemap }: { basemap: string }) {
            const map = useMap();
            useEffect(() => {
              const layer = L.geoJSON(
                indiaMask as any,
                {
                  style: {
                    color: "transparent",
                    fillColor: basemap === "street" ? "#E4E2DC" : "#242424",
                    fillOpacity: basemap === "street" ? 0.7 : 0.9,
                    weight: 0,
                    interactive: false,
                  },
                  renderer: L.canvas({ padding: 1 }),
                } as any,
              ).addTo(map);
              return () => {
                map.removeLayer(layer);
              };
            }, [map, basemap]);
            return null;
          }
          return <MaskLayer basemap={basemap} />;
        })()}

        <MarkerClusterGroup
          chunkedLoading
          maxClusterRadius={60}
          spiderfyOnMaxZoom
          showCoverageOnHover={false}
          iconCreateFunction={iconCreateFunction}
        >
          {stations.map((station) => (
            <StationMarkerItem
              key={station.id}
              Marker={Marker}
              Tooltip={Tooltip}
              L={L}
              station={station}
              isSelected={station.id === selectedStationId}
              showLabel={showLabels}
              onMarkerClick={onMarkerClick}
            />
          ))}
        </MarkerClusterGroup>

        {routeCoordinates && routeCoordinates.length > 1 && (
          <Polyline
            positions={routeCoordinates}
            pathOptions={{
              color: "#1B4D3E",
              weight: 5,
              opacity: 0.8,
            }}
          />
        )}

        {endpoints && (
          <>
            <CircleMarker
              center={[endpoints.start.lat, endpoints.start.lng]}
              radius={8}
              pathOptions={{
                color: "#1B4D3E",
                weight: 2,
                fillColor: "#1B4D3E",
                fillOpacity: 1,
              }}
            >
              <Popup className="brutal-popup">{endpoints.start.label}</Popup>
            </CircleMarker>
            <CircleMarker
              center={[endpoints.end.lat, endpoints.end.lng]}
              radius={8}
              pathOptions={{
                color: "#B4501B",
                weight: 2,
                fillColor: "#B4501B",
                fillOpacity: 1,
              }}
            >
              <Popup className="brutal-popup">{endpoints.end.label}</Popup>
            </CircleMarker>
          </>
        )}

        {stops?.map((stop, i) => (
          <CircleMarker
            key={`stop-${i}`}
            center={[stop.lat, stop.lng]}
            radius={8}
            pathOptions={{
              color: "#946B00",
              weight: 2,
              fillColor: "#D9A21B",
              fillOpacity: 1,
            }}
          >
            <Popup className="brutal-popup">
              <div className="font-mono text-xs font-bold">{stop.label}</div>
              {stop.estimatedWaitMinutes != null && (
                <div className="font-mono text-xs">
                  Est. wait: {formatDuration(stop.estimatedWaitMinutes)}
                </div>
              )}
            </Popup>
          </CircleMarker>
        ))}

        <FitBoundsController useMap={useMap} bounds={bounds} />
        <FlyToController useMap={useMap} flyTo={flyTo} />
        <ZoomWatcher useMapEvents={useMapEvents} onZoomChange={setCurrentZoom} />

        {/* CRITICAL FIX: Leaflet sometimes fails to clip and render massive GeoJSON polygons 
            on the very first frame if no pan/move occurs, or if the container size wasn't 
            fully realized. Forcing a setView ensures it draws. */}
        {(() => {
          function InitialRenderFixer() {
            const map = useMap();
            useEffect(() => {
              const t = setTimeout(() => {
                map.panBy([1, 0], { animate: false });
                setTimeout(() => {
                  map.panBy([-1, 0], { animate: false });
                }, 50);
              }, 150);
              return () => clearTimeout(t);
            }, [map]);
            return null;
          }
          return <InitialRenderFixer />;
        })()}
      </MapContainer>

      {/* Sits outside MapContainer as a sibling, positioned relative to the
          same wrapper Leaflet's own zoom control anchors to — a Leaflet
          control would work too, but a plain button is simpler and avoids
          fighting Leaflet's imperative control API for a static toggle. */}
      <button
        type="button"
        onClick={() => setBasemap((m) => (m === "street" ? "satellite" : "street"))}
        className="glass-sm absolute right-3 top-3 z-[1000] rounded-lg px-3 py-1.5 font-sans text-xs font-semibold text-foreground shadow-md transition-colors hover:bg-secondary"
      >
        {basemap === "street" ? "Satellite" : "Street Map"}
      </button>
    </>
  );
}
