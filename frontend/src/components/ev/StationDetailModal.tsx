import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchConfidence, fetchPrediction, subscribeToReportResults } from "@/lib/api";
import { checkNearStation, PROXIMITY_ERROR_MESSAGE } from "@/lib/geoReport";
import { formatDuration } from "@/lib/formatDuration";
import { ReportStatusButtons } from "./ReportStatusButtons";
import type { ReportedStatus, Station } from "./types";

interface Props {
  station: Station | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReport?: (stationId: string, status: ReportedStatus, lat: number, lng: number) => void;
  onConfirm?: (stationId: string, lat: number, lng: number) => void;
}

export function StationDetailModal({ station, open, onOpenChange, onReport, onConfirm }: Props) {
  const { data: prediction, isLoading } = useQuery({
    queryKey: ["predict", station?.id],
    queryFn: () => fetchPrediction(station!.id),
    enabled: open && !!station,
    refetchInterval: open ? 15_000 : false,
  });

  const { data: confidence } = useQuery({
    queryKey: ["confidence", station?.id],
    queryFn: () => fetchConfidence(station!.id),
    enabled: open && !!station,
    refetchInterval: open ? 15_000 : false,
  });

  const [showPicker, setShowPicker] = useState(false);
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Reset the confirmation flow whenever a different station is opened.
  useEffect(() => {
    setShowPicker(false);
    setChecking(false);
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [station?.id, open]);

  useEffect(() => {
    if (!station || !open) return;
    return subscribeToReportResults((result) => {
      if (result.stationId !== station.id) return;
      setChecking(false);
      if (result.error) {
        setErrorMsg(result.error);
        return;
      }
      setSuccessMsg(
        result.outcome === "unchanged"
          ? "You already reported this recently."
          : "Thanks, your report was saved.",
      );
    });
  }, [station, open]);

  async function handleYes() {
    if (!station) return;
    setChecking(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    const geo = await checkNearStation(station);
    setChecking(false);
    if (!geo.ok || geo.lat == null || geo.lng == null) {
      setErrorMsg(geo.message ?? PROXIMITY_ERROR_MESSAGE);
      return;
    }
    onConfirm?.(station.id, geo.lat, geo.lng);
    setSuccessMsg("Thanks for confirming!");
  }

  async function handleSelectStatus(status: ReportedStatus) {
    if (!station) return;
    setChecking(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    const geo = await checkNearStation(station);
    setChecking(false);
    if (!geo.ok || geo.lat == null || geo.lng == null) {
      setErrorMsg(geo.message ?? PROXIMITY_ERROR_MESSAGE);
      return;
    }
    if (!onReport) {
      setErrorMsg("Couldn't submit your report. Please try again.");
      return;
    }
    setChecking(true);
    onReport(station.id, status, geo.lat, geo.lng);
    setShowPicker(false);
  }

  async function handleCopyCoordinates() {
    if (!station) return;
    const text = `${station.lat}, ${station.lng}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Coordinates copied", { description: text });
    } catch {
      toast.error("Couldn't copy coordinates");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-bold tracking-tight">
            {station?.name ?? "Station"}
          </DialogTitle>
          <DialogDescription className="font-sans text-xs font-medium uppercase tracking-wide">
            Charging Station · Details
          </DialogDescription>
        </DialogHeader>

        {station && (
          <dl className="grid grid-cols-1 gap-x-3 gap-y-2 border-y border-border py-3 font-sans text-sm sm:grid-cols-3">
            <Row k="Name" v={station.name} />
            <Row k="Operator" v={station.operator} />
            <Row
              k="Connectors"
              v={
                station.connectors && station.connectors.length > 0
                  ? station.connectors
                      .map((c) => `${c.connectorType} (${c.powerRatingKW} kW)`)
                      .join(", ")
                  : `${station.connectorType || "Unknown"} (${station.powerRatingKW || 22} kW)`
              }
            />
            <Row k="Status" v={station.currentStatus} />
            <Row k="Source" v={station.source} />
            {station.address && <Row k="Address" v={station.address} fullWidth />}
            {station.amenityTags && station.amenityTags.length > 0 && (
              <div className="col-span-full flex flex-col gap-1 pt-1">
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">Amenities</dt>
                <dd className="flex flex-wrap gap-1.5 pt-0.5">
                  {station.amenityTags.map((tag) => {
                    const isConfirmed = tag.startsWith("onsite:");
                    const isNearby = tag.startsWith("nearby:");
                    const label = tag.replace(/^(onsite|nearby|inferred):/, "");
                    const formattedLabel = label.charAt(0).toUpperCase() + label.slice(1);

                    const badgeClass = "bg-secondary text-secondary-foreground border-border";
                    let prefix = "Inferred ";
                    if (isConfirmed) {
                      prefix = "Onsite ";
                    } else if (isNearby) {
                      prefix = "Nearby ";
                    }

                    return (
                      <span
                        key={tag}
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 font-sans text-xs font-semibold ${badgeClass}`}
                      >
                        {prefix}
                        {formattedLabel}
                      </span>
                    );
                  })}
                </dd>
              </div>
            )}
          </dl>
        )}

        {station && (
          <div className="glass-sm flex flex-col gap-3 rounded-xl px-3 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Coordinates
              </span>
              <code className="select-all font-mono text-sm text-foreground">
                {station.lat.toFixed(6)}, {station.lng.toFixed(6)}
              </code>
            </div>
            <p className="font-sans text-xs text-muted-foreground">
              Position reported by Open Charge Map contributors; it can be a few tens of metres from
              the charger.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyCoordinates}
                className="glass-sm flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors hover:bg-secondary"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy coordinates
              </button>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${station.lat}%2C${station.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="glass-sm flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 font-sans text-xs font-semibold transition-colors hover:bg-secondary"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open in Google Maps
              </a>
            </div>
          </div>
        )}

        {station && (
          <div className="glass-sm rounded-xl bg-primary/15 px-3 py-3 font-sans text-sm font-semibold text-foreground">
            {isLoading && "Checking availability…"}
            {!isLoading &&
              prediction &&
              (prediction.estimatedWaitMinutes > 0
                ? `Estimated wait: ${formatDuration(prediction.estimatedWaitMinutes)}`
                : "Estimated wait: none — station is free")}
          </div>
        )}

        <DialogFooter className="flex-col items-stretch gap-2 sm:flex-col sm:items-stretch">
          {station && (
            <div className="glass-sm flex flex-col gap-3 rounded-xl px-3 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-sans text-sm font-semibold text-muted-foreground">
                  Is &ldquo;{station.currentStatus}&rdquo; accurate?
                </p>
                {confidence && confidence.count > 0 && (
                  <span className="whitespace-nowrap font-sans text-xs text-muted-foreground">
                    {confidence.count} confirmed recently
                  </span>
                )}
              </div>

              {!showPicker && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleYes}
                    disabled={checking}
                    className="glass-sm flex-1 rounded-lg bg-status-available/10 px-3 py-2 font-sans text-sm font-semibold text-foreground transition-colors hover:bg-status-available/20 disabled:opacity-50"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPicker(true);
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    disabled={checking}
                    className="glass-sm flex-1 rounded-lg bg-status-fault/10 px-3 py-2 font-sans text-sm font-semibold text-foreground transition-colors hover:bg-status-fault/20 disabled:opacity-50"
                  >
                    No
                  </button>
                </div>
              )}

              {showPicker && (
                <div className="flex flex-col gap-2">
                  <p className="font-sans text-xs font-medium text-muted-foreground">
                    What&apos;s the actual status?
                  </p>
                  <ReportStatusButtons onReport={handleSelectStatus} disabled={checking} />
                </div>
              )}

              {checking && (
                <p className="font-sans text-xs text-muted-foreground">Checking your location…</p>
              )}
              {errorMsg && (
                <p className="font-sans text-xs font-semibold text-status-fault">{errorMsg}</p>
              )}
              {successMsg && (
                <p className="font-sans text-xs font-semibold text-status-available">
                  {successMsg}
                </p>
              )}
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({ k, v, fullWidth }: { k: string; v: string; fullWidth?: boolean }) {
  if (fullWidth) {
    // Addresses run much longer than the other fields here and are useful
    // in full — wrapping the whole row across the grid instead of sharing a
    // truncated column keeps it fully legible instead of cut off.
    return (
      <div className="col-span-full flex flex-col gap-0.5">
        <dt className="text-xs uppercase tracking-wide text-muted-foreground">{k}</dt>
        <dd className="break-words font-semibold capitalize">{v}</dd>
      </div>
    );
  }

  return (
    <>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{k}</dt>
      <dd className="break-words font-semibold capitalize sm:col-span-2 sm:truncate" title={v}>
        {v}
      </dd>
    </>
  );
}
