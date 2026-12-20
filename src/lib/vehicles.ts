export interface VehiclePreset {
  id: string;
  label: string;
  rangeKm: number;
  note: string;
}

// Add real models only with the manufacturer's official claimed range and a source link.
export const vehiclePresets: VehiclePreset[] = [
  {
    id: "compact-city",
    label: "Compact city car (about 200 km)",
    rangeKm: 200,
    note: "Typical class value, not a specific model",
  },
  {
    id: "mid-size",
    label: "Mid-size hatchback or SUV (about 300 km)",
    rangeKm: 300,
    note: "Typical class value, not a specific model",
  },
  {
    id: "long-range",
    label: "Long-range SUV (about 400 km)",
    rangeKm: 400,
    note: "Typical class value, not a specific model",
  },
];
