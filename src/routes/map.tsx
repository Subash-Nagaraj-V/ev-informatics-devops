import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Info } from "lucide-react";

import { TopNavbar } from "@/components/ev/TopNavbar";
import { FilterBar } from "@/components/ev/FilterBar";
import { StationSearchCombobox } from "@/components/ev/StationSearchCombobox";
import { MapPlaceholder } from "@/components/ev/MapPlaceholder";
import { StationDetailModal } from "@/components/ev/StationDetailModal";
import {
  confirmStation,
  fetchMeta,
  fetchStations,
  reportStation,
  reportedStatusToStationStatus,
} from "@/lib/api";
import type { Filters, Station } from "@/components/ev/types";

export const Route = createFileRoute("/map")({
  component: LiveMapPage,
});

function LiveMapPage() {
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<Filters>({
    operators: [],
    connectors: [],
    amenities: [],
  });
  const hasInitializedFilters = useRef(false);
  const [selected, setSelected] = useState<Station | null>(null);
  const [open, setOpen] = useState(false);
  const [showCoverageInfo, setShowCoverageInfo] = useState(false);
  const [flyTo, setFlyTo] = useState<{ lat: number; lng: number; zoom?: number } | null>(null);

  const {
    data: stations = [],
    isError: stationsError,
    refetch: refetchStations,
  } = useQuery({
    queryKey: ["stations"],
    queryFn: fetchStations,
    refetchInterval: 15_000,
  });

  const { data: meta } = useQuery({
    queryKey: ["meta"],
    queryFn: fetchMeta,
  });

  const derivedMeta = useMemo(() => {
    const ops = [...new Set(stations.map((s) => s.operator))];
    const conns = [
      ...new Set(
        stations.flatMap((s) =>
          s.connectors ? s.connectors.map((c) => c.connectorType) : [s.connectorType || "Unknown"],
        ),
      ),
    ].filter(Boolean);
    return { operators: ops, connectors: conns };
  }, [stations]);

  useEffect(() => {
    if (hasInitializedFilters.current) return;
    if (meta) {
      hasInitializedFilters.current = true;
      setFilters({
        operators: [...meta.operators],
        connectors: [...meta.connectors],
        amenities: [],
      });
    } else if (stations.length > 0) {
      hasInitializedFilters.current = true;
      setFilters({
        operators: derivedMeta.operators,
        connectors: derivedMeta.connectors,
        amenities: [],
      });
    }
  }, [meta, stations, derivedMeta]);

  const reportMutation = useMutation({
    mutationFn: ({
      id,
      status,
      lat,
      lng,
    }: {
      id: string;
      status: Parameters<typeof reportStation>[1];
      lat: number;
      lng: number;
    }) => reportStation(id, status, lat, lng),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stations"] });
      queryClient.invalidateQueries({ queryKey: ["predict"] });
      queryClient.invalidateQueries({ queryKey: ["confidence"] });
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  const confirmMutation = useMutation({
    mutationFn: ({ id, lat, lng }: { id: string; lat: number; lng: number }) =>
      confirmStation(id, lat, lng),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["confidence"] });
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  const visible = useMemo(
    () =>
      stations.filter((s) => {
        if (filters.operators.length > 0 && !filters.operators.includes(s.operator)) {
          return false;
        }
        if (filters.connectors.length > 0) {
          const sTypes = s.connectors
            ? s.connectors.map((c) => c.connectorType)
            : [s.connectorType || "Unknown"];
          const matches = sTypes.some((ct) => filters.connectors.includes(ct));
          if (!matches) return false;
        }
        if (filters.amenities && filters.amenities.length > 0) {
          const tags = s.amenityTags || [];
          const matchesAmenity = filters.amenities.some((sel) =>
            tags.some((t) => t.toLowerCase().includes(sel.toLowerCase())),
          );
          if (!matchesAmenity) return false;
        }
        return true;
      }),
    [filters, stations],
  );

  const selectedLive = selected ? (visible.find((s) => s.id === selected.id) ?? selected) : null;

  const handleStationPicked = useCallback((station: Station) => {
    setSelected(station);
    setOpen(true);
    setFlyTo({ lat: station.lat, lng: station.lng, zoom: 15 });
  }, []);

  const handleMarkerClick = useCallback((station: Station) => {
    setSelected(station);
    setOpen(true);
  }, []);

  return (
    <div className="flex h-screen flex-col text-foreground">
      <TopNavbar activeView="map" />

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-3">
        <StationSearchCombobox stations={stations} onSelect={handleStationPicked} />
        <FilterBar
          filters={filters}
          onFiltersChange={setFilters}
          operators={meta?.operators ?? derivedMeta.operators}
          connectors={meta?.connectors ?? derivedMeta.connectors}
        />
        <div className="ml-auto flex items-center gap-2 font-sans text-xs text-muted-foreground">
          <span>
            Showing {visible.length.toLocaleString()} of {stations.length.toLocaleString()} stations
          </span>
          <button
            type="button"
            onClick={() => setShowCoverageInfo(!showCoverageInfo)}
            className="glass-sm inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-primary transition-colors hover:bg-secondary"
          >
            <Info className="h-3.5 w-3.5" />
            Coverage Disclosure
          </button>
        </div>
      </div>

      {showCoverageInfo && (
        <div className="border-b border-primary/20 bg-primary/10 px-4 py-2.5 font-sans text-xs text-foreground">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="font-bold">Dataset & Coverage Note:</span> Data is sourced directly
              from Open Charge Map&apos;s crowdsourced registry of Indian EV charging infrastructure
              ({stations.length.toLocaleString()} validated stations). While comprehensive,
              crowd-sourced registries may reflect a subset of total real-world deployments.
            </div>
            <button
              type="button"
              onClick={() => setShowCoverageInfo(false)}
              className="text-xs font-bold text-muted-foreground hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Map */}
      <div className="relative flex-1 overflow-hidden">
        {stationsError ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-background px-4 text-center">
            <p className="font-sans text-sm text-muted-foreground">
              Couldn't load stations. Check that the server is running.
            </p>
            <button
              type="button"
              onClick={() => void refetchStations()}
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Try again
            </button>
          </div>
        ) : (
          <MapPlaceholder
            stations={visible}
            selectedStationId={selectedLive?.id}
            onMarkerClick={handleMarkerClick}
            flyTo={flyTo}
          />
        )}
      </div>
      <StationDetailModal
        station={selectedLive}
        open={open}
        onOpenChange={setOpen}
        onReport={(id, status, lat, lng) =>
          reportMutation.mutate({ id, status: reportedStatusToStationStatus(status), lat, lng })
        }
        onConfirm={(id, lat, lng) => confirmMutation.mutate({ id, lat, lng })}
      />
    </div>
  );
}
