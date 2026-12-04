import { useEffect, useState, type FormEvent } from "react";
import { Bike, Car } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { GeocodeResult } from "@/lib/api";
import { PlaceCombobox } from "./PlaceCombobox";

export type VehicleType = "car" | "bike";

export interface TripPlan {
  start: GeocodeResult;
  destination: GeocodeResult;
  rangeKm: number;
  vehicleType: VehicleType;
}

interface Props {
  vehicleType: VehicleType;
  onVehicleTypeChange?: (vehicleType: VehicleType) => void;
  onPlan?: (plan: TripPlan) => void;
  /** True while a plan request is in flight — disables the submit button so
   * rapid re-clicks don't fire multiple concurrent route computations
   * against the real (rate-limited) OSRM routing API. */
  loading?: boolean;
  initialStart?: GeocodeResult | null;
  initialDestination?: GeocodeResult | null;
}

// Typical usable range per charge for each vehicle class in the Indian
// market — cars (e.g. Tata Nexon EV, MG ZS EV) commonly quote 250-400km,
// while e-scooters/bikes (e.g. Ather 450, Ola S1, TVS iQube) commonly quote
// 80-150km. Only used to prefill a sensible starting point; the user can
// always override it with their specific vehicle's real range.
const DEFAULT_RANGE_KM: Record<VehicleType, number> = { car: 300, bike: 100 };

export function TripPlannerForm({
  vehicleType,
  onVehicleTypeChange,
  onPlan,
  loading,
  initialStart,
  initialDestination,
}: Props) {
  const [start, setStart] = useState<GeocodeResult | null>(initialStart ?? null);
  const [destination, setDestination] = useState<GeocodeResult | null>(initialDestination ?? null);
  const [rangeKm, setRangeKm] = useState(String(DEFAULT_RANGE_KM[vehicleType]));
  const [rangeTouched, setRangeTouched] = useState(false);

  useEffect(() => {
    if (initialStart) setStart(initialStart);
  }, [initialStart]);

  useEffect(() => {
    if (initialDestination) setDestination(initialDestination);
  }, [initialDestination]);

  const canSubmit = !!start && !!destination && Number(rangeKm) > 0 && !loading;

  const handleVehicleChange = (next: VehicleType) => {
    onVehicleTypeChange?.(next);
    // Re-prime the range field with the new vehicle's typical default —
    // but only if the user hasn't already typed their own value, so we
    // never clobber a real number they entered.
    if (!rangeTouched) setRangeKm(String(DEFAULT_RANGE_KM[next]));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!start || !destination) return;
    const plan: TripPlan = { start, destination, rangeKm: Number(rangeKm) || 0, vehicleType };
    onPlan?.(plan);
  };

  return (
    <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-lg shadow-black/20">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="inline-block rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-sans text-xs font-semibold uppercase tracking-wide text-primary">
          {vehicleType === "bike" ? "Bike Trip Planner" : "Car Trip Planner"} · India
        </div>
        <div className="inline-flex rounded-full border border-border bg-secondary/40 p-1">
          <VehicleToggleButton
            active={vehicleType === "car"}
            onClick={() => handleVehicleChange("car")}
            icon={<Car className="h-3.5 w-3.5" />}
            label="Car"
          />
          <VehicleToggleButton
            active={vehicleType === "bike"}
            onClick={() => handleVehicleChange("bike")}
            icon={<Bike className="h-3.5 w-3.5" />}
            label="Bike"
          />
        </div>
      </div>
      <h1 className="mb-6 font-display text-2xl font-bold tracking-tight sm:text-3xl">
        {vehicleType === "bike" ? "Plan Your EV Bike Route" : "Plan Your EV Car Route"}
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

        <Field label="Destination" htmlFor="destination">
          <PlaceCombobox
            id="destination"
            value={destination}
            onChange={setDestination}
            placeholder="Search destination…"
          />
        </Field>

        <Field
          label={vehicleType === "bike" ? "EV Bike Range (km)" : "EV Car Range (km)"}
          htmlFor="range"
        >
          <Input
            id="range"
            type="number"
            min={1}
            value={rangeKm}
            onChange={(e) => {
              setRangeTouched(true);
              setRangeKm(e.target.value);
            }}
            placeholder={vehicleType === "bike" ? "e.g. 100" : "e.g. 300"}
            required
            className="h-11 rounded-xl border-border bg-background font-sans text-base focus-visible:ring-2 focus-visible:ring-primary/40"
          />
        </Field>

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full rounded-xl bg-primary px-4 py-3 font-sans text-base font-semibold text-primary-foreground shadow-md shadow-primary/20 transition-all hover:brightness-110 disabled:pointer-events-none disabled:opacity-50"
        >
          {loading ? "Planning…" : "Plan Trip →"}
        </button>
        {!canSubmit && !loading && (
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

function VehicleToggleButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 font-sans text-xs font-semibold transition-colors ${
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
