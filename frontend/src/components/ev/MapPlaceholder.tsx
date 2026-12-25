import { MapView, type MapStop } from "./MapView";
import type { Station } from "./types";

interface Props {
  children?: React.ReactNode;
  stations: Station[];
  selectedStationId?: string | null;
  onMarkerClick?: (station: Station) => void;
  routeCoordinates?: [number, number][] | null;
  stops?: MapStop[];
  endpoints?: { start: MapStop; end: MapStop } | null;
  center?: [number, number];
  zoom?: number;
  flyTo?: { lat: number; lng: number; zoom?: number } | null;
}

// Edge-to-edge map, no floating card/margin — it sits in its own clearly
// bounded zone below the toolbar, so nothing but Leaflet's own controls ever
// appears on top of it.
export function MapPlaceholder({ children, ...mapProps }: Props) {
  return (
    <div data-map-root className="relative h-full w-full">
      <MapView {...mapProps} />
      {children}
    </div>
  );
}
