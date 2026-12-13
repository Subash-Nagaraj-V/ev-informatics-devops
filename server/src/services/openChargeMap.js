import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "db");
const RAW_CACHE_PATH = path.join(DATA_DIR, "ocm-raw-cache.json");
const REJECTED_COORDS_PATH = path.join(DATA_DIR, "rejected-coordinates.json");
const REVIEW_MATCHES_PATH = path.join(DATA_DIR, "review-near-matches.json");

const OCM_BASE_URL =
  "https://api.openchargemap.io/v3/poi/?output=json&countrycode=IN&compact=false&verbose=false";

const DEFAULT_POWER_KW = {
  CCS2: 50,
  Type2: 22,
  CHAdeMO: 50,
  Type1: 7,
  "GB/T": 60,
  Tesla: 150,
  "15A/Light EV": 3.3,
  Unknown: 22,
};

function cleanOperatorName(title) {
  if (!title) return "Independent";
  if (/unknown operator/i.test(title)) return "Independent";
  if (/business owner at location/i.test(title)) return "Independent";
  return title.replace(/\s*\((IN|India)\)\s*$/i, "").trim();
}

function normalizeConnectorType(title = "") {
  const t = title.toLowerCase();
  if (t.includes("ccs")) return "CCS2";
  if (t.includes("chademo")) return "CHAdeMO";
  if (t.includes("type 2") || t.includes("type2")) return "Type2";
  if (t.includes("type 1") || t.includes("type1")) return "Type1";
  if (t.includes("gb")) return "GB/T";
  if (t.includes("tesla")) return "Tesla";
  if (
    t.includes("cee") ||
    t.includes("15a") ||
    t.includes("3-pin") ||
    t.includes("light ev") ||
    t.includes("socket")
  ) {
    return "15A/Light EV";
  }
  if (t.includes("unknown") || !title) return "Unknown";
  return title.trim();
}

function buildAddress(addressInfo) {
  const parts = [addressInfo.AddressLine1, addressInfo.Town, addressInfo.StateOrProvince].filter(
    Boolean,
  );
  return parts.join(", ") || null;
}

function getDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function levenshteinDistance(a, b) {
  const str1 = a.toLowerCase().trim();
  const str2 = b.toLowerCase().trim();
  const matrix = [];
  for (let i = 0; i <= str2.length; i++) matrix[i] = [i];
  for (let j = 0; j <= str1.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= str2.length; i++) {
    for (let j = 1; j <= str1.length; j++) {
      if (str2.charAt(i - 1) === str1.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1,
        );
      }
    }
  }
  return matrix[str2.length][str1.length];
}

function stringSimilarity(str1, str2) {
  const s1 = str1.toLowerCase().trim();
  const s2 = str2.toLowerCase().trim();
  if (s1 === s2) return 1.0;
  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 1.0;
  const lev = levenshteinDistance(s1, s2);
  return 1 - lev / maxLen;
}

function tokenSimilarity(str1, str2) {
  const tokens1 = new Set(str1.toLowerCase().split(/\s+/).filter(Boolean));
  const tokens2 = new Set(str2.toLowerCase().split(/\s+/).filter(Boolean));
  if (tokens1.size === 0 || tokens2.size === 0) return 0;
  let intersection = 0;
  for (const t of tokens1) {
    if (tokens2.has(t)) intersection++;
  }
  const union = new Set([...tokens1, ...tokens2]).size;
  return intersection / union;
}

function getSimilarity(name1, name2) {
  return Math.max(stringSimilarity(name1, name2), tokenSimilarity(name1, name2));
}

export function getConnectorVehicleTypes(connectorType, powerKW) {
  const t = (connectorType || "").toLowerCase();
  if (t.includes("ccs") || t.includes("chademo") || t.includes("gb") || t.includes("tesla")) {
    return ["car"];
  }
  if (
    t.includes("cee") ||
    t.includes("15a") ||
    t.includes("3-pin") ||
    t.includes("light ev") ||
    t.includes("socket")
  ) {
    return ["bike"];
  }
  if (t.includes("type 2") || t.includes("type2") || t.includes("type 1") || t.includes("type1")) {
    if (powerKW <= 3.3) return ["car", "bike"];
    return ["car"];
  }
  // Unknown or unrecognized connectors shouldn't be guessed as bike-compatible
  // just because they are low power, since they could be incompatible.
  return ["car"];
}

export function getStationVehicleTypes(connectors) {
  const types = new Set();
  for (const c of connectors || []) {
    const vTypes = getConnectorVehicleTypes(c.connectorType, c.powerRatingKW);
    for (const vt of vTypes) types.add(vt);
  }
  return Array.from(types);
}

function normalizePoi(poi, rejectedLog) {
  const addressInfo = poi.AddressInfo;
  if (!addressInfo?.Latitude || !addressInfo?.Longitude) return null;

  const isoCode = addressInfo.Country?.ISOCode;
  if (isoCode && isoCode !== "IN") return null;

  const { Latitude: lat, Longitude: lng } = addressInfo;
  const isLatValid = lat >= 6.0 && lat <= 37.5;
  const isLngValid = lng >= 68.0 && lng <= 97.5;

  if (!isLatValid || !isLngValid) {
    rejectedLog.push({
      id: poi.ID,
      name: addressInfo.Title || "Charging Station",
      coordinates: { lat, lng },
      reason: `Coordinates outside India bounding box (6.0–37.5°N, 68.0–97.5°E): lat=${lat}, lng=${lng}`,
    });
    return null;
  }

  const rawConnections = poi.Connections && poi.Connections.length > 0 ? poi.Connections : [{}];
  const connectors = rawConnections.map((conn) => {
    const connectorType = normalizeConnectorType(conn?.ConnectionType?.Title);
    const powerRatingKW = conn?.PowerKW
      ? Math.round(conn.PowerKW)
      : (DEFAULT_POWER_KW[connectorType] ?? 22);
    return { connectorType, powerRatingKW };
  });

  return {
    externalId: poi.ID,
    name: addressInfo.Title || "Charging Station",
    operator: cleanOperatorName(poi.OperatorInfo?.Title),
    lat,
    lng,
    connectors,
    address: buildAddress(addressInfo),
    isOperational: poi.StatusType ? poi.StatusType.IsOperational !== false : true,
  };
}

// Drops fields that can identify people (contributor usernames, photos, contact
// emails and phone numbers) and free-text comments. The pipeline never reads them,
// and stripping them keeps the committed cache free of personal data.
export function sanitizeRawRecord(poi) {
  const out = { ...poi };
  for (const key of ["UserComments", "MediaItems", "GeneralComments"]) delete out[key];
  if (out.AddressInfo) {
    out.AddressInfo = { ...out.AddressInfo };
    for (const key of ["ContactEmail", "ContactTelephone1", "ContactTelephone2", "AccessComments"])
      delete out.AddressInfo[key];
  }
  if (out.OperatorInfo) {
    out.OperatorInfo = { ...out.OperatorInfo };
    for (const key of ["ContactEmail", "PhonePrimaryContact", "PhoneSecondaryContact", "Comments"])
      delete out.OperatorInfo[key];
  }
  if (Array.isArray(out.Connections)) {
    out.Connections = out.Connections.map((conn) => {
      const c = { ...conn };
      delete c.Comments;
      return c;
    });
  }
  return out;
}

export function processRawPois(rawPois) {
  const rejectedLog = [];
  const validPois = [];

  for (const poi of rawPois) {
    const normalized = normalizePoi(poi, rejectedLog);
    if (normalized) validPois.push(normalized);
  }

  fs.writeFileSync(REJECTED_COORDS_PATH, JSON.stringify(rejectedLog, null, 2));

  const autoMergedCount = { val: 0 };
  let bikeOnlyExcluded = 0;
  const reviewLog = [];
  const mergedIds = new Set();
  const finalStations = [];

  for (let i = 0; i < validPois.length; i++) {
    if (mergedIds.has(validPois[i].externalId)) continue;
    const base = { ...validPois[i] };

    for (let j = i + 1; j < validPois.length; j++) {
      if (mergedIds.has(validPois[j].externalId)) continue;
      const target = validPois[j];
      const dist = getDistanceMeters(base.lat, base.lng, target.lat, target.lng);

      if (dist <= 50) {
        const sim = getSimilarity(base.name, target.name);
        if (sim >= 0.75) {
          mergedIds.add(target.externalId);
          // Combine connectors array, preventing exact duplicates
          for (const tc of target.connectors) {
            const exists = base.connectors.some(
              (bc) =>
                bc.connectorType === tc.connectorType && bc.powerRatingKW === tc.powerRatingKW,
            );
            if (!exists) {
              base.connectors.push(tc);
            }
          }
          autoMergedCount.val++;
        } else if (sim >= 0.65) {
          reviewLog.push({
            station1: { id: base.externalId, name: base.name, lat: base.lat, lng: base.lng },
            station2: {
              id: target.externalId,
              name: target.name,
              lat: target.lat,
              lng: target.lng,
            },
            distanceMeters: Math.round(dist),
            similarity: Number(sim.toFixed(3)),
          });
        }
      }
    }

    if (!getStationVehicleTypes(base.connectors).includes("car")) {
      bikeOnlyExcluded++;
      continue;
    }
    finalStations.push(base);
  }

  fs.writeFileSync(REVIEW_MATCHES_PATH, JSON.stringify(reviewLog, null, 2));

  console.log(`[OCM Processing Report]`);
  console.log(`- Raw fetched records: ${rawPois.length}`);
  console.log(`- Valid stations parsed: ${validPois.length}`);
  console.log(`- Rejected coordinates: ${rejectedLog.length}`);
  console.log(`- Auto-merged stations (similarity >= 0.75): ${autoMergedCount.val}`);
  console.log(`- Flagged for review (similarity 0.65–0.75): ${reviewLog.length}`);
  console.log(`- Excluded bike-only stations: ${bikeOnlyExcluded}`);
  console.log(`- Final seeded station count: ${finalStations.length}`);

  return {
    stations: finalStations,
    metrics: {
      rawCount: rawPois.length,
      validCount: validPois.length,
      rejectedCount: rejectedLog.length,
      autoMergedCount: autoMergedCount.val,
      reviewCount: reviewLog.length,
      finalCount: finalStations.length,
    },
  };
}

export async function fetchIndiaStations() {
  const apiKey = process.env.OCM_API_KEY;
  if (!apiKey) {
    if (fs.existsSync(RAW_CACHE_PATH)) {
      console.log("OCM_API_KEY not set, using cached station data.");
      const rawRecords = JSON.parse(fs.readFileSync(RAW_CACHE_PATH, "utf-8"));
      const { stations } = processRawPois(rawRecords);
      return stations;
    }
    throw new Error("OCM_API_KEY is not set. Add it to server/.env");
  }

  const seenIds = new Set();
  const rawRecords = [];
  const pageSize = 2000;
  let offset = 0;
  let pageNum = 1;
  const MAX_PAGES = 40;

  try {
    while (pageNum <= MAX_PAGES) {
      const url = `${OCM_BASE_URL}&maxresults=${pageSize}&offset=${offset}`;
      const res = await fetch(url, {
        headers: { "X-API-Key": apiKey },
        signal: AbortSignal.timeout(25_000),
      });

      if (!res.ok) throw new Error(`Open Charge Map responded ${res.status}`);
      const pageData = await res.json();

      if (!Array.isArray(pageData) || pageData.length === 0) {
        console.log(`Page ${pageNum}: empty response. Finishing pagination.`);
        break;
      }

      let duplicateCount = 0;
      for (const item of pageData) {
        if (seenIds.has(item.ID)) duplicateCount++;
      }

      const duplicateRatio = duplicateCount / pageData.length;
      console.log(
        `Page ${pageNum} (offset ${offset}): fetched ${pageData.length} records (${duplicateCount} duplicate IDs, ratio ${(duplicateRatio * 100).toFixed(1)}%).`,
      );

      if (duplicateRatio >= 0.5) {
        console.log(
          `Stopping pagination: Page ${pageNum} contains ${(duplicateRatio * 100).toFixed(1)}% duplicate records (>= 50%).`,
        );
        for (const item of pageData) {
          if (!seenIds.has(item.ID)) {
            seenIds.add(item.ID);
            rawRecords.push(item);
          }
        }
        break;
      }

      for (const item of pageData) {
        if (!seenIds.has(item.ID)) {
          seenIds.add(item.ID);
          rawRecords.push(item);
        }
      }

      if (pageData.length < pageSize) break;
      offset += pageSize;
      pageNum++;
    }

    fs.writeFileSync(RAW_CACHE_PATH, JSON.stringify(rawRecords.map(sanitizeRawRecord)));
    console.log(`Cached ${rawRecords.length} RAW records to disk.`);
    const { stations } = processRawPois(rawRecords);
    return stations;
  } catch (err) {
    if (fs.existsSync(RAW_CACHE_PATH)) {
      console.warn(
        `Open Charge Map fetch failed (${err.message}) — using cached RAW data from disk.`,
      );
      const rawRecords = JSON.parse(fs.readFileSync(RAW_CACHE_PATH, "utf-8"));
      const { stations } = processRawPois(rawRecords);
      return stations;
    }
    throw new Error(`Could not fetch station data and no RAW cache exists: ${err.message}`);
  }
}
