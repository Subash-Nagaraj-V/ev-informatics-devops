import { useEffect, useState, type FormEvent } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { GeocodeResult } from "@/lib/api";
import { PlaceCombobox } from "./PlaceCombobox";

export interface TripPlan {
  start: GeocodeResult;
  destination: GeocodeResult;
  rangeKm: number;
}

interface Props {
  onPlan?: (plan: TripPlan) => void;
  /** True while a plan request is in flight — disables the submit button so
   * rapid re-clicks don't fire multiple concurrent route computations
   * against the real (rate-limited) OSRM routing API. */
  loading?: boolean;
  initialStart?: GeocodeResult | null;
  initialDestination?: GeocodeResult | null;
}

// Typical usable range per charge for cars (e.g. Tata Nexon EV, MG ZS EV)
// in the Indian market is commonly 250-400km. Only used to prefill a
// sensible starting point; the user can always override it with their
// specific car's real range.
const DEFAULT_RANGE_KM = 300;

export function TripPlannerForm({ onPlan, loading, initialStart, initialDestination }: Props) {
  const [start, setStart] = useState<GeocodeResult | null>(initialStart ?? null);
  const [destination, setDestination] = useState<GeocodeResult | null>(initialDestination ?? null);
  const [rangeKm, setRangeKm] = useState(String(DEFAULT_RANGE_KM));

  useEffect(() => {
    if (initialStart) setStart(initialStart);
  }, [initialStart]);

  useEffect(() => {
    if (initialDestination) setDestination(initialDestination);
  }, [initialDestination]);

  const canSubmit = !!start && !!destination && Number(rangeKm) > 0 && !loading;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!start || !destination) return;
    const plan: TripPlan = { start, destination, rangeKm: Number(rangeKm) || 0 };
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

        <Field label="Destination" htmlFor="destination">
          <PlaceCombobox
            id="destination"
            value={destination}
            onChange={setDestination}
            placeholder="Search destination…"
          />
        </Field>

        <Field label="EV Range (km)" htmlFor="range">
          <Input
            id="range"
            type="number"
            min={1}
            value={rangeKm}
            onChange={(e) => setRangeKm(e.target.value)}
            placeholder="e.g. 300"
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
