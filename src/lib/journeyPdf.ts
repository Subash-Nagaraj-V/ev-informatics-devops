import { formatDuration } from "./formatDuration";

// Generates a downloadable "offline journey" PDF for a planned trip.
//
// The map snapshot is drawn from scratch on a plain <canvas> using the route
// coordinates and stop positions already in memory — not a live Leaflet
// render or a fetched map-tile image. Both of those alternatives depend on
// third-party tile servers at export time (and OSM's tiles are not
// CORS-enabled, so drawing them into a canvas throws a "tainted canvas"
// security error on export) — which defeats the point of a PDF meant for
// offline use anyway. Drawing our own schematic keeps generation instant
// and fully network-independent.

export interface JourneyStop {
  name: string;
  operator: string;
  lat: number;
  lng: number;
  connectorType?: string;
  powerRatingKW?: number;
  connectors?: { connectorType: string; powerRatingKW: number }[];
  amenityTags?: string[];
  estimatedWaitMinutes?: number;
  /** Live status as of when the route was planned — a static PDF can't show
   * a live value, so this is always labeled "at time of planning". */
  currentStatus: string;
}

export interface JourneyPdfInput {
  start: string;
  destination: string;
  rangeKm: number;
  distanceKm: number;
  durationMin: number;
  /** Whether distanceKm/durationMin came from real driving directions (OSRM)
   * or a straight-line fallback — the PDF must disclose the latter, since a
   * straight-line estimate is not turn-by-turn driving distance/time. */
  source: "osrm" | "straight-line";
  routeCoordinates: [number, number][];
  stops: JourneyStop[];
  endpoints: {
    start: { lat: number; lng: number };
    end: { lat: number; lng: number };
  };
  /** True count of stops this range needs for the full distance — can exceed
   * `stops.length` when the route needed more stops than are practical to
   * display (see MAX_DISPLAYABLE_STOPS in routes/planner.tsx). Without this,
   * the PDF's "stops needed" line would understate a genuinely incomplete
   * plan with no indication anything was left out. */
  stopsNeeded: number;
  routeFullyCovered: boolean;
}

const CANVAS_WIDTH = 900;
const CANVAS_HEIGHT = 560;
const BG_COLOR = "#0f1220";
const LABEL_TEXT_COLOR = "#f8fafc";

const MARKER_COLOR = {
  source: "#7c3aed",
  destination: "#db2777",
  stop: "#facc15",
} as const;

/** First comma-separated segment of a full "City, District, State" label —
 * used only for on-map text so callouts stay short and legible; the full
 * name is still shown in the header and the stop list below the map. */
function primaryName(label: string): string {
  return label.split(",")[0].trim();
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}…`;
}

function drawDiamondMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  size = 14,
) {
  ctx.beginPath();
  ctx.moveTo(x, y - size);
  ctx.lineTo(x + size, y);
  ctx.lineTo(x, y + size);
  ctx.lineTo(x - size, y);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = BG_COLOR;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

function drawTriangleMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  size = 15,
) {
  ctx.beginPath();
  ctx.moveTo(x, y + size); // point faces down, like a map pin
  ctx.lineTo(x - size, y - size * 0.7);
  ctx.lineTo(x + size, y - size * 0.7);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = BG_COLOR;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

function drawCircleMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  label: string,
  radius = 13,
) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = BG_COLOR;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  if (label) {
    ctx.fillStyle = BG_COLOR;
    ctx.font = "bold 12px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x, y + 1);
  }
}

// Depending on a route's actual geography, a source/destination/stop label
// can land on top of the legend — drawLabelCallout checks against its chosen
// rect and moves itself out of the way rather than silently overlapping it.
const LEGEND_MARGIN = 14;
const LEGEND_WIDTH = 168;
const LEGEND_ROW_HEIGHT = 22;
const LEGEND_ITEM_COUNT = 3;
const LEGEND_HEIGHT = LEGEND_ITEM_COUNT * LEGEND_ROW_HEIGHT + 14;
const BOTTOM_LEFT_LEGEND_RECT = {
  x: LEGEND_MARGIN,
  y: CANVAS_HEIGHT - LEGEND_HEIGHT - LEGEND_MARGIN,
  w: LEGEND_WIDTH,
  h: LEGEND_HEIGHT,
};
const MARKER_CLEARANCE = 14;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function markerClearanceRect(x: number, y: number, size: number): Rect {
  const radius = size + 1.25 + MARKER_CLEARANCE;
  return { x: x - radius, y: y - radius, w: radius * 2, h: radius * 2 };
}

/** Draws a "Source: X" / "Destination: X" / "Stop N: X" text callout next
 * to a marker, in a filled box so it stays legible over the route line or
 * background grid. Nudges itself clear of the legend box if the two would
 * otherwise overlap. */
function drawLabelCallout(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  accentColor: string,
  anchor: "above" | "below",
  legendRect: Rect,
) {
  ctx.font = "bold 12px monospace";
  const clipped = truncateToWidth(ctx, text, 220);
  const textWidth = ctx.measureText(clipped).width;
  const paddingX = 7;
  const boxW = textWidth + paddingX * 2;
  const boxH = 20;
  const boxX = Math.min(Math.max(x - boxW / 2, 6), CANVAS_WIDTH - boxW - 6);

  const above = Math.min(Math.max(y - 22 - boxH, 4), CANVAS_HEIGHT - boxH - 4);
  const below = Math.min(Math.max(y + 22, 4), CANVAS_HEIGHT - boxH - 4);
  let boxY = anchor === "above" ? above : below;

  let box: Rect = { x: boxX, y: boxY, w: boxW, h: boxH };
  if (rectsOverlap(box, legendRect)) {
    // Try the opposite side first...
    const alt = anchor === "above" ? below : above;
    box = { ...box, y: alt };
    if (rectsOverlap(box, legendRect)) {
      // ...and if that's still blocked, sit directly above the legend.
      boxY = legendRect.y - boxH - 6;
      box = { ...box, y: boxY };
    }
  }

  ctx.fillStyle = "rgba(10,12,22,0.92)";
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(box.x, box.y, box.w, box.h);

  ctx.fillStyle = LABEL_TEXT_COLOR;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(clipped, box.x + box.w / 2, box.y + box.h / 2 + 1);
}

function drawLegend(ctx: CanvasRenderingContext2D, legendRect: Rect) {
  const items: { draw: (x: number, y: number) => void; text: string }[] = [
    { draw: (x, y) => drawDiamondMarker(ctx, x, y, MARKER_COLOR.source, 8), text: "Source" },
    {
      draw: (x, y) => drawTriangleMarker(ctx, x, y, MARKER_COLOR.destination, 9),
      text: "Destination",
    },
    {
      draw: (x, y) => drawCircleMarker(ctx, x, y, MARKER_COLOR.stop, "", 8),
      text: "Charging stop",
    },
  ];

  ctx.fillStyle = "rgba(10,12,22,0.88)";
  ctx.fillRect(legendRect.x, legendRect.y, legendRect.w, legendRect.h);
  ctx.strokeStyle = "rgba(255,255,255,0.25)";
  ctx.lineWidth = 1;
  ctx.strokeRect(legendRect.x, legendRect.y, legendRect.w, legendRect.h);

  items.forEach((item, i) => {
    const iy = legendRect.y + 15 + i * LEGEND_ROW_HEIGHT;
    const ix = legendRect.x + 18;
    item.draw(ix, iy);
    ctx.fillStyle = "#e5e7eb";
    ctx.font = "11px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(item.text, ix + 20, iy + 1);
  });
}

function drawRouteSnapshot(input: JourneyPdfInput): string {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  ctx.fillStyle = BG_COLOR;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  const points: [number, number][] = [
    ...input.routeCoordinates,
    [input.endpoints.start.lat, input.endpoints.start.lng],
    [input.endpoints.end.lat, input.endpoints.end.lng],
    ...input.stops.map((s): [number, number] => [s.lat, s.lng]),
  ];
  const lats = points.map((p) => p[0]);
  const lngs = points.map((p) => p[1]);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const padLat = (maxLat - minLat) * 0.12 || 0.05;
  const padLng = (maxLng - minLng) * 0.12 || 0.05;
  const bounds = {
    minLat: minLat - padLat,
    maxLat: maxLat + padLat,
    minLng: minLng - padLng,
    maxLng: maxLng + padLng,
  };

  const margin = 36;
  const w = CANVAS_WIDTH - margin * 2;
  const h = CANVAS_HEIGHT - margin * 2;

  function project([lat, lng]: [number, number]): [number, number] {
    const x = margin + ((lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * w;
    const y = margin + (1 - (lat - bounds.minLat) / (bounds.maxLat - bounds.minLat)) * h;
    return [x, y];
  }

  const [sx, sy] = project([input.endpoints.start.lat, input.endpoints.start.lng]);
  const [dx, dy] = project([input.endpoints.end.lat, input.endpoints.end.lng]);
  const stopPositions = input.stops.map((s) => project([s.lat, s.lng]));
  const markerRects = [
    markerClearanceRect(sx, sy, 14),
    markerClearanceRect(dx, dy, 15),
    ...stopPositions.map(([x, y]) => markerClearanceRect(x, y, 13)),
  ];
  const legendCandidates: Rect[] = [
    BOTTOM_LEFT_LEGEND_RECT,
    {
      ...BOTTOM_LEFT_LEGEND_RECT,
      x: CANVAS_WIDTH - LEGEND_WIDTH - LEGEND_MARGIN,
    },
    { ...BOTTOM_LEFT_LEGEND_RECT, y: LEGEND_MARGIN },
    {
      ...BOTTOM_LEFT_LEGEND_RECT,
      x: CANVAS_WIDTH - LEGEND_WIDTH - LEGEND_MARGIN,
      y: LEGEND_MARGIN,
    },
  ];
  const legendRect =
    legendCandidates.find(
      (candidate) => !markerRects.some((marker) => rectsOverlap(candidate, marker)),
    ) ?? BOTTOM_LEFT_LEGEND_RECT;

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 8; i++) {
    const x = margin + (i / 8) * w;
    ctx.beginPath();
    ctx.moveTo(x, margin);
    ctx.lineTo(x, CANVAS_HEIGHT - margin);
    ctx.stroke();
    const y = margin + (i / 8) * h;
    ctx.beginPath();
    ctx.moveTo(margin, y);
    ctx.lineTo(CANVAS_WIDTH - margin, y);
    ctx.stroke();
  }

  if (input.routeCoordinates.length > 1) {
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    input.routeCoordinates.forEach((p, i) => {
      const [x, y] = project(p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  drawDiamondMarker(ctx, sx, sy, MARKER_COLOR.source);
  drawLabelCallout(
    ctx,
    sx,
    sy,
    `Source: ${primaryName(input.start)}`,
    MARKER_COLOR.source,
    "above",
    legendRect,
  );

  drawTriangleMarker(ctx, dx, dy, MARKER_COLOR.destination);
  drawLabelCallout(
    ctx,
    dx,
    dy,
    `Destination: ${primaryName(input.destination)}`,
    MARKER_COLOR.destination,
    "below",
    legendRect,
  );

  input.stops.forEach((s, i) => {
    const [x, y] = stopPositions[i];
    drawCircleMarker(ctx, x, y, MARKER_COLOR.stop, String(i + 1));
    drawLabelCallout(ctx, x, y, `Stop ${i + 1}: ${s.name}`, MARKER_COLOR.stop, "above", legendRect);
  });

  drawLegend(ctx, legendRect);

  return canvas.toDataURL("image/png");
}

function sanitizeFilename(text: string): string {
  return text.replace(/[^\w.-]+/g, "_").slice(0, 60);
}

export async function downloadJourneyPdf(input: JourneyPdfInput): Promise<void> {
  const { default: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 40;
  let y = 50;

  doc.setFont("courier", "bold");
  doc.setFontSize(20);
  doc.text("EV JOURNEY PLAN", marginX, y);
  y += 22;

  doc.setFont("courier", "normal");
  doc.setFontSize(12);
  doc.text(`From: ${input.start}    To: ${input.destination}`, marginX, y);
  y += 18;

  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text("Generated offline for areas with no internet connectivity", marginX, y);
  doc.setTextColor(0);
  y += 20;

  if (input.source === "straight-line") {
    doc.setFont("courier", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(180, 120, 0);
    const noteLines = doc.splitTextToSize(
      "Note: live routing was unreachable when this was generated - distance and duration below are a straight-line estimate, not turn-by-turn driving directions.",
      pageWidth - marginX * 2,
    );
    doc.text(noteLines, marginX, y);
    y += noteLines.length * 12 + 6;
    doc.setTextColor(0);
  }

  doc.setFont("courier", "bold");
  doc.setFontSize(11);
  doc.text(
    `Total distance: ${input.distanceKm.toFixed(1)} km | Est. driving time: ${formatDuration(input.durationMin)}`,
    marginX,
    y,
  );
  y += 14;
  doc.text(`Charging stops shown: ${input.stops.length}`, marginX, y);
  y += 16;
  doc.setFont("courier", "normal");
  doc.setFontSize(10);
  doc.text(`EV range: ${input.rangeKm} km`, marginX, y);
  y += 18;

  if (!input.routeFullyCovered) {
    doc.setFont("courier", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(180, 120, 0);
    const warnLines = doc.splitTextToSize(
      `Note: a ${input.rangeKm}km range needs roughly ${input.stopsNeeded} charging stop(s) to cover this ${Math.round(input.distanceKm)}km trip — the ${input.stops.length} stop(s) listed below aren't enough to complete it. This trip may not be practical at this range.`,
      pageWidth - marginX * 2,
    );
    doc.text(warnLines, marginX, y);
    y += warnLines.length * 12 + 6;
    doc.setTextColor(0);
  }

  const mapDataUrl = drawRouteSnapshot(input);
  if (mapDataUrl) {
    const imgWidth = pageWidth - marginX * 2;
    const imgHeight = (imgWidth * CANVAS_HEIGHT) / CANVAS_WIDTH;
    doc.addImage(mapDataUrl, "PNG", marginX, y, imgWidth, imgHeight);
    y += imgHeight + 20;
  }

  doc.setFont("courier", "bold");
  doc.setFontSize(13);
  doc.text("CHARGING STOPS", marginX, y);
  y += 8;
  doc.setLineWidth(1);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 18;

  const pageHeight = doc.internal.pageSize.getHeight();
  input.stops.forEach((stop, i) => {
    const blockHeight = 91;
    if (y + blockHeight > pageHeight - 40) {
      doc.addPage();
      y = 50;
    }

    doc.setFont("courier", "bold");
    doc.setFontSize(11);
    doc.text(`${i + 1}. ${stop.name}`, marginX, y);
    y += 15;

    doc.setFont("courier", "normal");
    doc.setFontSize(9.5);
    doc.text(`Operator: ${stop.operator}`, marginX + 12, y);
    y += 13;

    const connStr =
      stop.connectors && stop.connectors.length > 0
        ? stop.connectors.map((c) => `${c.connectorType} (${c.powerRatingKW}kW)`).join(", ")
        : `${stop.connectorType || "Unknown"} (${stop.powerRatingKW || 22}kW)`;
    doc.text(`Connectors: ${connStr}`, marginX + 12, y);
    y += 13;

    if (stop.amenityTags && stop.amenityTags.length > 0) {
      const amenitiesStr = stop.amenityTags
        .map((t) => t.replace(/^(onsite|nearby|inferred):/, ""))
        .join(", ");
      doc.text(`Amenities: ${amenitiesStr}`, marginX + 12, y);
      y += 13;
    }
    doc.text(`Coordinates: ${stop.lat.toFixed(6)}, ${stop.lng.toFixed(6)}`, marginX + 12, y);
    y += 13;
    doc.text(`Status at time of planning: ${stop.currentStatus}`, marginX + 12, y);
    y += 13;
    doc.text(
      `Predicted wait: ${stop.estimatedWaitMinutes != null ? formatDuration(stop.estimatedWaitMinutes) : "unknown"}`,
      marginX + 12,
      y,
    );
    y += 16;
    doc.setDrawColor(200);
    doc.line(marginX, y, pageWidth - marginX, y);
    doc.setDrawColor(0);
    y += 14;
  });

  const filename = `journey_${sanitizeFilename(input.start)}_to_${sanitizeFilename(input.destination)}.pdf`;
  doc.save(filename);
}
