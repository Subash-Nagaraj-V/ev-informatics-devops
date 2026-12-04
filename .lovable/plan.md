## Overview

Build a modular, API-ready UI shell for an EV Charging Informatics Platform. All data will be mocked/local state so you can wire real APIs later. Uses the existing TanStack Start + Tailwind v4 + shadcn stack already in the project.

## Routes

- `/` (Live Map view) — `src/routes/index.tsx`
- `/planner` (Trip Planner view) — `src/routes/planner.tsx`

The navbar toggle switches between these two routes so each has its own URL and metadata.

## Component structure

```text
src/components/ev/
  TopNavbar.tsx        // "EV Informatics" brand + Live Map / Trip Planner toggle
  FilterSidebar.tsx    // operator + connector checkboxes, controlled via props
  StatusLegend.tsx     // green / orange / red legend chips
  MapPlaceholder.tsx   // empty div with data-map-root for later map wiring
  StationDetailModal.tsx // shadcn Dialog: name, operator, connector, Report Status
  ReportStatusButtons.tsx // Free / Occupied / Out of Order group
  TripPlannerForm.tsx  // Start, Destination, Range (km), Plan Trip button
  types.ts             // Operator, Connector, StationStatus, Station types
  mock-stations.ts     // small sample list to preview the modal
```

Each component takes plain props (values + onChange/onSubmit callbacks) so swapping in real data/API calls later is a one-file change.

## Page composition

**Live Map (`/`)**

- `<TopNavbar activeView="map" />`
- Two-column layout: `<FilterSidebar />` on the left (collapsible on mobile), `<MapPlaceholder />` filling the rest with `<StatusLegend />` overlaid bottom-left.
- A "View sample station" button opens `<StationDetailModal />` so the modal is testable without a real map.

**Trip Planner (`/planner`)**

- `<TopNavbar activeView="planner" />`
- Centered `<TripPlannerForm />` card; on submit, logs values (placeholder for routing API).

## Filter + station data contracts

```ts
type Operator = "Tata Power" | "Jio-bp" | "Zeon" | "Ather Grid" | "Statiq";
type Connector = "CCS2" | "Type2" | "CHAdeMO";
type StationStatus = "available" | "charging" | "fault";

interface Filters {
  operators: Operator[];
  connectors: Connector[];
}
interface Station {
  id: string;
  name: string;
  operator: Operator;
  connector: Connector;
  status: StationStatus;
}
```

Filters live in the page via `useState` and are passed down; `onFiltersChange` is the single mutation point.

## Styling

- Uses existing semantic tokens from `src/styles.css` (background, foreground, muted, border, primary).
- Status colors added as three new tokens (`--status-available`, `--status-charging`, `--status-fault`) in `:root` and `.dark`, registered in `@theme inline`, so legend + future map markers stay themeable.

## Metadata

Update `__root.tsx` head defaults to "EV Informatics" title/description, and give `/planner` its own `head()` with a planner-specific title and description.

## GitHub export

I can't push to GitHub for you, but after the build you can connect the repo from the Lovable editor: Plus (+) menu → GitHub → Connect project → Create Repository. Two-way sync then keeps Lovable and GitHub aligned. I'll call this out at the end with the docs link.

## Out of scope (explicitly deferred)

- Real map library (Mapbox/Leaflet/Google) — placeholder div only.
- Real geocoding / routing for Trip Planner — form logs values.
- Persistence of "Report Status" — button calls an `onReport(status)` prop stub.
- Auth, backend, Lovable Cloud — not enabled.
