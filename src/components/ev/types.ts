export type Operator = string;
export type Connector = string;

export type StationStatus = "Available" | "Charging" | "Fault" | "Offline";
export type StationSource = "simulated" | "user-reported";
export type ReportedStatus = "free" | "occupied" | "out_of_order" | "offline";

export interface ConnectorInfo {
  connectorType: Connector;
  powerRatingKW: number;
}

export interface Filters {
  operators: Operator[];
  connectors: Connector[];
  vehicleType: "all" | "car" | "bike";
  amenities: string[];
}

export interface Station {
  id: string;
  name: string;
  operator: Operator;
  lat: number;
  lng: number;
  connectors: ConnectorInfo[];
  supportedVehicles: string[];
  amenityTags: string[];
  currentStatus: StationStatus;
  source: StationSource;
  lastUpdated: string;
  reportExpiresAt: string | null;
  address: string | null;
  // Legacy / convenience fallbacks if single fields referenced:
  connectorType?: Connector;
  powerRatingKW?: number;
}
