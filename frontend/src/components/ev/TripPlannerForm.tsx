import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import type { GeocodeResult } from "@/lib/api";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { vehiclePresets } from "@/lib/vehicles";
import { PlaceCombobox } from "./PlaceCombobox";

export interface TripPlan {
  start: GeocodeResult;
  destination: GeocodeResult;
  rangeKm: number;
  corridorKm: number;
}

interface Props {
  onPlan?: (plan: TripPlan) => void;
  /** True while a plan request is in flight — disables the submit button so
   * rapid re-clicks don't fire multiple concurrent route computations
   * against the real (rate-limited) OSRM routing API. */
  loading?: boolean;
  initialStart?: GeocodeResult | null;
  initialDestination?: GeocodeResult | null;
  initialRangeKm?: number;
  initialCorridorKm?: number;
}

const DEFAULT_RANGE_KM = 300;

export function isTooClose(a: GeocodeResult, b: GeocodeResult): boolean {
  const normalizeLabel = (label: string) => label.trim().toLowerCase();
  if (normalizeLabel(a.label) === normalizeLabel(b.label)) return true;

  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(b.lat - a.lat);
  const longitudeDelta = toRadians(b.lng - a.lng);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(longitudeDelta / 2) ** 2;
  const distanceKm = 2 * 6371 * Math.asin(Math.sqrt(haversine));

  return distanceKm < 1;
}

export function normalizeCorridor(value: unknown): "7" | "15" | "25" {
  if (value === 7 || value === "7") return "7";
  if (value === 15 || value === "15") return "15";
  if (value === 25 || value === "25") return "25";
  return "7";
}

export function TripPlannerForm({
  onPlan,
  loading,
  initialStart,
  initialDestination,
  initialRangeKm,
  initialCorridorKm,
}: Props) {
  const [start, setStart] = useState<GeocodeResult | null>(initialStart ?? null);
  const [destination, setDestination] = useState<GeocodeResult | null>(initialDestination ?? null);
  const [rangeKm, setRangeKm] = useState(() => String(initialRangeKm ?? DEFAULT_RANGE_KM));
  const [corridorKm, setCorridorKm] = useState(() => normalizeCorridor(initialCorridorKm));
  const vehicleId =
    vehiclePresets.find((preset) => preset.rangeKm === Number(rangeKm))?.id ?? "custom";
  const sameLabel =
    !!start &&
    !!destination &&
    start.label.trim().toLowerCase() === destination.label.trim().toLowerCase();
  const placesTooClose = !!start && !!destination && isTooClose(start, destination);

  useEffect(() => {
    if (initialStart) setStart(initialStart);
  }, [initialStart]);

  useEffect(() => {
    if (initialDestination) setDestination(initialDestination);
  }, [initialDestination]);

  useEffect(() => {
    if (initialRangeKm !== undefined) {
      setRangeKm(String(initialRangeKm));
    }
  }, [initialRangeKm]);

  useEffect(() => {
    if (initialCorridorKm !== undefined) setCorridorKm(normalizeCorridor(initialCorridorKm));
  }, [initialCorridorKm]);

  const canSubmit = !!start && !!destination && Number(rangeKm) > 0 && !loading && !placesTooClose;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!start || !destination || isTooClose(start, destination)) return;
    const plan: TripPlan = {
      start,
      destination,
      rangeKm: Number(rangeKm) || 0,
      corridorKm: Number(normalizeCorridor(corridorKm)),
    };
    onPlan?.(plan);
  };

  return (
    <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-lg shadow-foreground/5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="inline-block rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-sans text-xs font-semibold uppercase tracking-wide text-primary">
          Trip Planner · India
        </div>
      </div>
      <h1 className="mb-6 font-display text-2xl font-bold tracking-tight sm:text-3xl">
        Plan Your EV Route
      </h1>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Start location" htmlFor="start">
          <PlaceCombobox
            id="start"
            value={start}
            onChange={setStart}
            placeholder="Search start city or state…"
          />
        </Field>

        <div className="-my-2 flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-10 w-10 rounded-full"
            aria-label="Swap start and destination"
            title="Swap"
            disabled={!start && !destination}
            onClick={() => {
              setStart(destination);
              setDestination(start);
            }}
          >
            <ArrowUpDown aria-hidden="true" />
          </Button>
        </div>

        <Field label="Destination" htmlFor="destination">
          <PlaceCombobox
            id="destination"
            value={destination}
            onChange={setDestination}
            placeholder="Search destination…"
          />
          {placesTooClose && (
            <p role="alert" className="font-sans text-sm text-destructive">
              {sameLabel
                ? "Start and destination are the same place. Choose a different destination."
                : "Start and destination are less than 1 km apart. Choose places further apart."}
            </p>
          )}
        </Field>

        <Field label="Vehicle" htmlFor="vehicle">
          <Select
            value={vehicleId}
            onValueChange={(id) => {
              const preset = vehiclePresets.find((item) => item.id === id);
              if (preset) setRangeKm(String(preset.rangeKm));
            }}
          >
            <SelectTrigger
              id="vehicle"
              className="h-11 rounded-xl border-border bg-background font-sans text-base"
            >
              <SelectValue placeholder="Choose a vehicle" />
            </SelectTrigger>
            <SelectContent>
              {vehiclePresets.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  {preset.label}
                </SelectItem>
              ))}
              <SelectItem value="custom">Custom</SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <Field label="EV Range (km)" htmlFor="range">
          <Input
            id="range"
            type="number"
            min={1}
            value={rangeKm}
            onChange={(e) => {
              setRangeKm(e.target.value);
            }}
            placeholder="e.g. 300"
            required
            className="h-11 rounded-xl border-border bg-background font-sans text-base focus-visible:ring-2 focus-visible:ring-primary/40"
          />
          <p className="font-sans text-xs text-muted-foreground">
            Real-world range is lower than the claimed range; the planner already keeps a 15% safety
            margin.
          </p>
        </Field>

        <Field label="Search corridor" htmlFor="corridor">
          <Select
            value={normalizeCorridor(corridorKm)}
            onValueChange={(value) => setCorridorKm(normalizeCorridor(value))}
          >
            <SelectTrigger
              id="corridor"
              className="h-11 rounded-xl border-border bg-background font-sans text-base"
            >
              <SelectValue placeholder="Choose a search corridor" />
            </SelectTrigger>
            <SelectContent>
              {[7, 15, 25].map((width) => (
                <SelectItem key={width} value={String(width)}>
                  {width} km either side of the road
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full rounded-xl bg-primary px-4 py-3 font-sans text-base font-semibold text-primary-foreground shadow-md shadow-primary/20 transition-all hover:brightness-110 disabled:pointer-events-none disabled:opacity-50"
        >
          {loading ? "Planning…" : "Plan Trip →"}
        </button>
        {!canSubmit && !loading && !placesTooClose && (
          <p className="text-center font-sans text-xs text-muted-foreground">
            Pick a start and destination from the dropdown, and enter a range, to continue.
          </p>
        )}
      </form>
    </div>
  );
}
function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="font-sans text-xs font-semibold uppercase tracking-wide">
        {label}
      </Label>
      {children}
    </div>
  );
}
