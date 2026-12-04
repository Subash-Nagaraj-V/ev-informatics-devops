import { useState } from "react";
import { ChevronDown, Car, Bike } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { StatusLegend } from "./StatusLegend";
import type { Filters } from "./types";

interface Props {
  filters: Filters;
  onFiltersChange: (next: Filters) => void;
  operators: string[];
  connectors: string[];
}

const AMENITY_OPTIONS: { id: string; label: string }[] = [
  { id: "hotel", label: "Hotel / Lodging" },
  { id: "restaurant", label: "Restaurant" },
  { id: "cafe", label: "Cafe" },
];

function slugify(value: string) {
  return value.replace(/[^a-zA-Z0-9]+/g, "-");
}

export function FilterBar({ filters, onFiltersChange, operators, connectors }: Props) {
  const toggle = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  return (
    <div className="glass-sm flex flex-wrap items-center gap-3 px-4 py-2.5">
      {/* Vehicle Type Toggle */}
      <div className="flex items-center rounded-xl bg-secondary/60 p-1 font-sans">
        <button
          type="button"
          onClick={() => onFiltersChange({ ...filters, vehicleType: "all" })}
          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
            filters.vehicleType === "all"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          All Vehicles
        </button>
        <button
          type="button"
          onClick={() => onFiltersChange({ ...filters, vehicleType: "car" })}
          className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
            filters.vehicleType === "car"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Car className="h-3.5 w-3.5" />
          Car
        </button>
        <button
          type="button"
          onClick={() => onFiltersChange({ ...filters, vehicleType: "bike" })}
          className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
            filters.vehicleType === "bike"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Bike className="h-3.5 w-3.5" />
          Bike
        </button>
      </div>

      {/* Operator Dropdown */}
      <FilterDropdown
        label="Operator"
        selected={filters.operators}
        options={operators}
        onToggle={(op) => onFiltersChange({ ...filters, operators: toggle(filters.operators, op) })}
        onAll={() => onFiltersChange({ ...filters, operators: [...operators] })}
        onNone={() => onFiltersChange({ ...filters, operators: [] })}
      />

      {/* Connector Dropdown */}
      <FilterDropdown
        label="Connector"
        selected={filters.connectors}
        options={connectors}
        onToggle={(c) => onFiltersChange({ ...filters, connectors: toggle(filters.connectors, c) })}
        onAll={() => onFiltersChange({ ...filters, connectors: [...connectors] })}
        onNone={() => onFiltersChange({ ...filters, connectors: [] })}
      />

      {/* Amenity Filter Dropdown */}
      <AmenityFilterDropdown
        selected={filters.amenities || []}
        onToggle={(amenityId) =>
          onFiltersChange({ ...filters, amenities: toggle(filters.amenities || [], amenityId) })
        }
        onNone={() => onFiltersChange({ ...filters, amenities: [] })}
      />

      <div className="flex items-center sm:ml-auto sm:border-l sm:border-border sm:pl-4">
        <StatusLegend />
      </div>
    </div>
  );
}

function FilterDropdown({
  label,
  selected,
  options,
  onToggle,
  onAll,
  onNone,
}: {
  label: string;
  selected: string[];
  options: string[];
  onToggle: (value: string) => void;
  onAll: () => void;
  onNone: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="glass-sm flex items-center gap-2 rounded-xl px-3 py-1.5 font-sans text-sm font-semibold text-foreground transition-colors hover:bg-secondary"
        >
          {label}
          <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-bold text-primary">
            {selected.length}/{options.length}
          </span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 rounded-xl p-3" align="start">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-sans text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {label}
          </span>
          <div className="flex gap-2 font-sans text-xs font-medium">
            <button type="button" onClick={onAll} className="text-primary hover:underline">
              All
            </button>
            <button
              type="button"
              onClick={onNone}
              className="text-muted-foreground hover:underline"
            >
              None
            </button>
          </div>
        </div>
        <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
          {options.map((opt) => {
            const id = `filt-${slugify(label)}-${slugify(opt)}`;
            return (
              <div key={opt} className="flex items-center gap-2">
                <Checkbox
                  id={id}
                  checked={selected.includes(opt)}
                  onCheckedChange={() => onToggle(opt)}
                />
                <Label
                  htmlFor={id}
                  title={opt}
                  className="cursor-pointer truncate font-sans text-sm font-normal"
                >
                  {opt}
                </Label>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function AmenityFilterDropdown({
  selected,
  onToggle,
  onNone,
}: {
  selected: string[];
  onToggle: (value: string) => void;
  onNone: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="glass-sm flex items-center gap-2 rounded-xl px-3 py-1.5 font-sans text-sm font-semibold text-foreground transition-colors hover:bg-secondary"
        >
          Amenities
          <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-bold text-primary">
            {selected.length === 0 ? "All" : `${selected.length} selected`}
          </span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 rounded-xl p-3" align="start">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-sans text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Amenities Filter
          </span>
          {selected.length > 0 && (
            <button
              type="button"
              onClick={onNone}
              className="font-sans text-xs font-medium text-muted-foreground hover:underline"
            >
              Clear
            </button>
          )}
        </div>
        <div className="space-y-1.5 pr-1">
          {AMENITY_OPTIONS.map((opt) => {
            const id = `filt-amenity-${opt.id}`;
            return (
              <div key={opt.id} className="flex items-center gap-2">
                <Checkbox
                  id={id}
                  checked={selected.includes(opt.id)}
                  onCheckedChange={() => onToggle(opt.id)}
                />
                <Label
                  htmlFor={id}
                  className="cursor-pointer truncate font-sans text-sm font-normal"
                >
                  {opt.label}
                </Label>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
