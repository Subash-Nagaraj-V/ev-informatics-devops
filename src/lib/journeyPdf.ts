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
  legs: {
    from: string;
    to: string;
    distanceKm: number;
    exceedsSafeRange: boolean;
    overageKm: number;
  }[];
  safeRangeKm: number;
  endpoints: {
    start: { lat: number; lng: number };
    end: { lat: number; lng: number };
  };
}

const CANVAS_WIDTH = 900;
const CANVAS_HEIGHT = 476;
const MAP_BG_COLOR = "#F4F2EC";
const TEXT_COLOR = "#1A1D1A";
const MUTED_COLOR = "#5C635C";
const BORDER_COLOR = "#E4E2DC";

const MARKER_COLOR = {
  source: "#1B4D3E",
  destination: "#B4501B",
  stop: "#D9A21B",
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
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 2.5;
  ctx.stroke();
  if (label) {
    ctx.fillStyle = TEXT_COLOR;
    ctx.font = "bold 12px Arial";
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
const LABEL_CARD_INSET = 12;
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

/** Draws a marker callout and nudges it clear of the legend when needed. */
function drawLabelCallout(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  anchor: "above" | "below",
  legendRect: Rect,
) {
  ctx.font = "12px Arial";
  const clipped = truncateToWidth(ctx, text, 220);
  const textWidth = ctx.measureText(clipped).width;
  const paddingX = 7;
  const boxW = textWidth + paddingX * 2;
  const boxH = 20;
  const clampBox = (rect: Rect): Rect => ({
    ...rect,
    x: Math.min(Math.max(rect.x, LABEL_CARD_INSET), CANVAS_WIDTH - rect.w - LABEL_CARD_INSET),
    y: Math.min(Math.max(rect.y, LABEL_CARD_INSET), CANVAS_HEIGHT - rect.h - LABEL_CARD_INSET),
  });
  const boxX = Math.min(
    Math.max(x - boxW / 2, LABEL_CARD_INSET),
    CANVAS_WIDTH - boxW - LABEL_CARD_INSET,
  );
  const above = y - 22 - boxH;
  const below = y + 22;
  let box = clampBox({
    x: boxX,
    y: anchor === "above" ? above : below,
    w: boxW,
    h: boxH,
  });
  if (rectsOverlap(box, legendRect)) {
    const alt = clampBox({ ...box, y: anchor === "above" ? below : above });
    box = alt;
    if (rectsOverlap(box, legendRect)) {
      box = clampBox({ ...box, y: legendRect.y - boxH - 6 });
    }
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.strokeStyle = TEXT_COLOR;
  ctx.lineWidth = 0.8;
  ctx.strokeRect(box.x, box.y, box.w, box.h);

  ctx.fillStyle = TEXT_COLOR;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(clipped, box.x + box.w / 2, box.y + box.h / 2 + 1);
}

function drawLegend(ctx: CanvasRenderingContext2D, legendRect: Rect) {
  const items: { draw: (x: number, y: number) => void; text: string }[] = [
    { draw: (x, y) => drawCircleMarker(ctx, x, y, MARKER_COLOR.source, "", 8), text: "Source" },
    {
      draw: (x, y) => drawCircleMarker(ctx, x, y, MARKER_COLOR.destination, "", 8),
      text: "Destination",
    },
    {
      draw: (x, y) => drawCircleMarker(ctx, x, y, MARKER_COLOR.stop, "", 8),
      text: "Charging stop",
    },
  ];

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(legendRect.x, legendRect.y, legendRect.w, legendRect.h);
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1;
  ctx.strokeRect(legendRect.x, legendRect.y, legendRect.w, legendRect.h);

  items.forEach((item, i) => {
    const iy = legendRect.y + 15 + i * LEGEND_ROW_HEIGHT;
    const ix = legendRect.x + 18;
    item.draw(ix, iy);
    ctx.fillStyle = TEXT_COLOR;
    ctx.font = "11px Arial";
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

  ctx.fillStyle = MAP_BG_COLOR;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  const points: [number, number][] = [
    ...input.routeCoordinates,
    [input.endpoints.start.lat, input.endpoints.start.lng],
    [input.endpoints.end.lat, input.endpoints.end.lng],
    ...input.stops.map((s): [number, number] => [s.lat, s.lng]),
  ];
  const meanLatRadians =
    (points.reduce((sum, [lat]) => sum + lat, 0) / points.length) * (Math.PI / 180);
  const lonMin = Math.min(...points.map(([, lon]) => lon));
  const latMax = Math.max(...points.map(([lat]) => lat));
  const projected = points.map(([lat, lon]) => ({
    x: (lon - lonMin) * Math.cos(meanLatRadians),
    y: latMax - lat,
  }));
  const xMin = Math.min(...projected.map(({ x }) => x));
  const xMax = Math.max(...projected.map(({ x }) => x));
  const yMin = Math.min(...projected.map(({ y }) => y));
  const yMax = Math.max(...projected.map(({ y }) => y));
  const routeWidth = xMax - xMin;
  const routeHeight = yMax - yMin;
  const padding = 54;
  const availableWidth = CANVAS_WIDTH - padding * 2;
  const availableHeight = CANVAS_HEIGHT - padding * 2;
  const scale = Math.min(
    availableWidth / Math.max(routeWidth, 1e-9),
    availableHeight / Math.max(routeHeight, 1e-9),
  );
  const fittedWidth = routeWidth * scale;
  const fittedHeight = routeHeight * scale;
  const offsetX = (CANVAS_WIDTH - fittedWidth) / 2;
  const offsetY = (CANVAS_HEIGHT - fittedHeight) / 2;

  function project([lat, lng]: [number, number]): [number, number] {
    const rawX = (lng - lonMin) * Math.cos(meanLatRadians);
    const rawY = latMax - lat;
    return [offsetX + (rawX - xMin) * scale, offsetY + (rawY - yMin) * scale];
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

  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 8; i++) {
    const x = padding + (i / 8) * availableWidth;
    ctx.beginPath();
    ctx.moveTo(x, padding);
    ctx.lineTo(x, CANVAS_HEIGHT - padding);
    ctx.stroke();
    const y = padding + (i / 8) * availableHeight;
    ctx.beginPath();
    ctx.moveTo(padding, y);
    ctx.lineTo(CANVAS_WIDTH - padding, y);
    ctx.stroke();
  }

  if (input.routeCoordinates.length > 1) {
    ctx.strokeStyle = "#1B4D3E";
    ctx.lineWidth = 4.2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    input.routeCoordinates.forEach((p, i) => {
      const [x, y] = project(p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  drawCircleMarker(ctx, sx, sy, MARKER_COLOR.source, "");
  drawLabelCallout(ctx, sx, sy, `Source: ${primaryName(input.start)}`, "above", legendRect);

  drawCircleMarker(ctx, dx, dy, MARKER_COLOR.destination, "");
  drawLabelCallout(
    ctx,
    dx,
    dy,
    `Destination: ${primaryName(input.destination)}`,
    "below",
    legendRect,
  );

  input.stops.forEach((s, i) => {
    const [x, y] = stopPositions[i];
    drawCircleMarker(ctx, x, y, MARKER_COLOR.stop, String(i + 1));
    drawLabelCallout(ctx, x, y, `Stop ${i + 1}: ${s.name}`, "above", legendRect);
  });

  drawLegend(ctx, legendRect);

  return canvas.toDataURL("image/jpeg", 0.86);
}

function sanitizeFilename(text: string): string {
  return text.replace(/[^\w.-]+/g, "_").slice(0, 60);
}

interface PdfLogo {
  dataUrl: string;
  width: number;
  height: number;
}

async function loadPdfLogo(): Promise<PdfLogo | null> {
  let blobUrl: string | undefined;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetch("/logo-mark.svg", { signal: controller.signal });
    if (!response.ok) throw new Error(`Logo request failed with status ${response.status}`);

    const svgText = await response.text();
    const root = svgText.match(/<svg\b([^>]*)>/i);
    const viewBox = root?.[1].match(/\bviewBox\s*=\s*(["'])(.*?)\1/i)?.[2];
    if (!root || !viewBox) throw new Error("Logo SVG is missing its root viewBox");

    const [, , viewBoxWidth, viewBoxHeight] = viewBox
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (
      !Number.isFinite(viewBoxWidth) ||
      !Number.isFinite(viewBoxHeight) ||
      viewBoxWidth <= 0 ||
      viewBoxHeight <= 0
    ) {
      throw new Error("Logo SVG has an invalid viewBox");
    }

    const sizedSvg = svgText.replace(/<svg\b([^>]*)>/i, (_match, attributes: string) => {
      const withoutDimensions = attributes.replace(
        /\s+(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
        "",
      );
      return `<svg${withoutDimensions} width="${viewBoxWidth}px" height="${viewBoxHeight}px">`;
    });
    blobUrl = URL.createObjectURL(new Blob([sizedSvg], { type: "image/svg+xml" }));

    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Logo SVG could not be decoded"));
      image.src = blobUrl!;
    });

    const height = (12 * 72) / 25.4;
    const width = (height * viewBoxWidth) / viewBoxHeight;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * 3);
    canvas.height = Math.round(height * 3);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Logo canvas context is unavailable");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    return { dataUrl: canvas.toDataURL("image/png"), width, height };
  } catch (error) {
    console.warn("Could not include the optional journey PDF logo.", error);
    return null;
  } finally {
    window.clearTimeout(timeoutId);
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}

export async function downloadJourneyPdf(input: JourneyPdfInput): Promise<void> {
  const { default: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 38;
  const marginTop = 34;
  const contentWidth = pageWidth - marginX * 2;
  const contentBottom = pageHeight - 55;
  const logo = await loadPdfLogo();
  const shortStart = primaryName(input.start);
  const shortDestination = primaryName(input.destination);
  const titleX = marginX + (logo ? logo.width + 10 : 0);
  const titleWidth = pageWidth - marginX - titleX;
  if (logo) doc.addImage(logo.dataUrl, "PNG", marginX, marginTop, logo.width, logo.height);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(26, 29, 26);
  const titleLines = doc.splitTextToSize(`${shortStart} -> ${shortDestination}`, titleWidth);
  doc.text(titleLines, titleX, marginTop + 20);

  let y = marginTop + Math.max(logo?.height ?? 0, 20 + titleLines.length * 22);
  if (shortStart !== input.start.trim() || shortDestination !== input.destination.trim()) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(92, 99, 92);
    const fullNameLines = doc.splitTextToSize(
      `From: ${input.start} -> To: ${input.destination}`,
      contentWidth,
    );
    doc.text(fullNameLines, marginX, y + 10);
    y += fullNameLines.length * 12 + 15;
  } else {
    y += 8;
  }

  const stats = [
    { label: "Distance", value: `${input.distanceKm.toFixed(1)} km` },
    { label: "Est. driving time", value: formatDuration(input.durationMin) },
    { label: "EV range", value: `${input.rangeKm} km` },
    { label: "Charging stops", value: `${input.stops.length} shown` },
  ];
  const statGap = 6;
  const statWidth = (contentWidth - statGap * (stats.length - 1)) / stats.length;
  const statLayouts = stats.map((stat) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    const labelLines = doc.splitTextToSize(stat.label, statWidth - 14);
    doc.setFontSize(9.5);
    const valueLines = doc.splitTextToSize(stat.value, statWidth - 14);
    return { labelLines, valueLines };
  });
  const statHeight =
    14 +
    Math.max(...statLayouts.map((stat) => stat.labelLines.length)) * 9 +
    4 +
    Math.max(...statLayouts.map((stat) => stat.valueLines.length)) * 11 +
    8;

  stats.forEach((stat, index) => {
    const x = marginX + index * (statWidth + statGap);
    const layout = statLayouts[index];
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 226, 220);
    doc.setLineWidth(0.75);
    doc.rect(x, y, statWidth, statHeight, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(92, 99, 92);
    doc.text(layout.labelLines, x + 7, y + 12);
    doc.setFontSize(9.5);
    doc.setTextColor(26, 29, 26);
    doc.text(layout.valueLines, x + 7, y + 14 + layout.labelLines.length * 9 + 9);
  });
  y += statHeight + 10;

  const unsafeLegCount = input.legs.filter((leg) => leg.exceedsSafeRange).length;
  if (unsafeLegCount > 0) {
    const warning =
      `Warning: ${unsafeLegCount} ${unsafeLegCount === 1 ? "leg exceeds" : "legs exceed"} ` +
      `the safe range of ${input.safeRangeKm} km ` +
      `(85% of your ${input.rangeKm} km range). No charging station was found within reach ` +
      "on that stretch, so this trip is not safe at this range.";
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const warningLines = doc.splitTextToSize(warning, contentWidth - 16);
    const warningHeight = warningLines.length * 11 + 16;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(180, 80, 27);
    doc.setLineWidth(1);
    doc.rect(marginX, y, contentWidth, warningHeight, "FD");
    doc.setTextColor(180, 80, 27);
    doc.text(warningLines, marginX + 8, y + 13);
    y += warningHeight + 8;
  }

  const drawNote = (text: string) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(92, 99, 92);
    const lines = doc.splitTextToSize(text, contentWidth);
    doc.text(lines, marginX, y);
    y += lines.length * 11 + 5;
  };

  if (input.source === "straight-line") {
    drawNote(
      "Live routing was unreachable when this was generated. Distance and duration are straight-line estimates, not turn-by-turn driving directions.",
    );
  }

  const mapDataUrl = drawRouteSnapshot(input);
  if (mapDataUrl) {
    const imgWidth = contentWidth;
    const imgHeight = (imgWidth * CANVAS_HEIGHT) / CANVAS_WIDTH;
    if (y + imgHeight > contentBottom) {
      doc.addPage();
      y = marginTop;
    }
    doc.setFillColor(244, 242, 236);
    doc.rect(marginX, y, imgWidth, imgHeight, "F");
    doc.addImage(mapDataUrl, "JPEG", marginX, y, imgWidth, imgHeight);
    doc.setDrawColor(228, 226, 220);
    doc.setLineWidth(0.75);
    doc.rect(marginX, y, imgWidth, imgHeight, "D");
    y += imgHeight + 20;
  }

  y += 14;
  const auditRows = input.legs.map((leg, index) => {
    const label = `Leg ${index + 1}: ${primaryName(leg.from)} -> ${primaryName(leg.to)}`;
    const status = leg.exceedsSafeRange ? `+${leg.overageKm} km over the safe range` : "OK";
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const labelLines = doc.splitTextToSize(label, contentWidth * 0.53);
    doc.setFont("helvetica", leg.exceedsSafeRange ? "bold" : "normal");
    doc.setFontSize(8);
    const statusLines = doc.splitTextToSize(status, contentWidth * 0.28);
    return {
      leg,
      labelLines,
      status,
      statusLines,
      rowHeight: Math.max(labelLines.length, statusLines.length) * 10 + 7,
    };
  });
  const auditHeadingHeight = 34;
  const firstAuditRowHeight = auditRows[0]?.rowHeight ?? 0;
  if (y + auditHeadingHeight + firstAuditRowHeight > contentBottom) {
    doc.addPage();
    y = marginTop;
  }

  const drawAuditHeading = (continued = false) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(26, 29, 26);
    doc.text(
      continued ? "Leg-by-leg safety audit (continued)" : "Leg-by-leg safety audit",
      marginX,
      y + 12,
    );
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(92, 99, 92);
    doc.text(
      `Safe limit per leg: ${input.safeRangeKm} km (85% of ${input.rangeKm} km range)`,
      marginX,
      y + 25,
    );
    y += auditHeadingHeight;
  };
  drawAuditHeading();

  auditRows.forEach(({ leg, labelLines, status, statusLines, rowHeight }) => {
    if (y + rowHeight > contentBottom) {
      doc.addPage();
      y = marginTop;
      drawAuditHeading(true);
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(26, 29, 26);
    doc.text(labelLines, marginX + 4, y + 9);
    doc.text(`${leg.distanceKm.toFixed(1)} km`, marginX + contentWidth * 0.58, y + 9);
    doc.setFont("helvetica", leg.exceedsSafeRange ? "bold" : "normal");
    doc.setFontSize(8);
    if (leg.exceedsSafeRange) doc.setTextColor(180, 80, 27);
    else doc.setTextColor(92, 99, 92);
    doc.text(statusLines, marginX + contentWidth * 0.72, y + 9);
    doc.setDrawColor(228, 226, 220);
    doc.setLineWidth(0.5);
    doc.line(marginX, y + rowHeight, pageWidth - marginX, y + rowHeight);
    y += rowHeight;
  });
  y += 26;

  if (y + 22 > contentBottom) {
    doc.addPage();
    y = marginTop;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(26, 29, 26);
  doc.text("Charging stops", marginX, y);
  y += 7;
  doc.setDrawColor(228, 226, 220);
  doc.setLineWidth(0.75);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 14;

  input.stops.forEach((stop, i) => {
    const connStr =
      stop.connectors && stop.connectors.length > 0
        ? stop.connectors.map((c) => `${c.connectorType} (${c.powerRatingKW}kW)`).join(", ")
        : `${stop.connectorType || "Unknown"} (${stop.powerRatingKW || 22}kW)`;
    const amenities =
      stop.amenityTags && stop.amenityTags.length > 0
        ? stop.amenityTags.map((tag) => tag.replace(/^(onsite|nearby|inferred):/, "")).join(", ")
        : "None listed";
    const fields = [
      { text: `${i + 1}. ${stop.name}`, fontSize: 10.5, bold: true },
      { text: `Operator: ${stop.operator}`, fontSize: 8.5, bold: false },
      { text: `Connectors: ${connStr}`, fontSize: 8.5, bold: false },
      { text: `Amenities: ${amenities}`, fontSize: 8.5, bold: false },
      {
        text: `Coordinates: ${stop.lat.toFixed(6)}, ${stop.lng.toFixed(6)}`,
        fontSize: 8.5,
        bold: false,
      },
      {
        text: `Status at time of planning: ${stop.currentStatus}`,
        fontSize: 8.5,
        bold: false,
      },
      {
        text: `Predicted wait: ${stop.estimatedWaitMinutes != null ? formatDuration(stop.estimatedWaitMinutes) : "unknown"}`,
        fontSize: 8.5,
        bold: false,
      },
    ];
    const cardPadding = 10;
    const textWidth = contentWidth - cardPadding * 2;
    const layouts = fields.map((field) => {
      doc.setFont("helvetica", field.bold ? "bold" : "normal");
      doc.setFontSize(field.fontSize);
      return {
        ...field,
        lines: doc.splitTextToSize(field.text, textWidth),
      };
    });
    const cardHeight =
      cardPadding * 2 +
      layouts.reduce((height, field) => height + field.lines.length * field.fontSize * 1.3, 0);

    if (y + cardHeight > contentBottom) {
      doc.addPage();
      y = marginTop;
    }
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 226, 220);
    doc.setLineWidth(0.75);
    doc.rect(marginX, y, contentWidth, cardHeight, "FD");

    let textY = y + cardPadding;
    layouts.forEach((field) => {
      doc.setFont("helvetica", field.bold ? "bold" : "normal");
      doc.setFontSize(field.fontSize);
      doc.setTextColor(26, 29, 26);
      textY += field.fontSize;
      doc.text(field.lines, marginX + cardPadding, textY);
      textY += field.lines.length * field.fontSize * 1.3 - field.fontSize;
    });
    y += cardHeight + 9;
  });

  const footerLine1 =
    "Generated by EV Informatics. Status data is simulated unless reported by a driver.";
  const footerLine2 =
    "Station data © Open Charge Map (CC BY 4.0). Map data © OpenStreetMap contributors.";
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.4);
    doc.setTextColor(92, 99, 92);
    const pageLabel = `Page ${page} of ${totalPages}`;
    const footerY = pageHeight - 27;
    doc.text(footerLine1, marginX, footerY);
    doc.text(pageLabel, pageWidth - marginX, footerY, { align: "right" });
    doc.text(footerLine2, marginX, footerY + 9);
  }

  const filename = `journey_${sanitizeFilename(input.start)}_to_${sanitizeFilename(input.destination)}.pdf`;
  doc.save(filename);
}
