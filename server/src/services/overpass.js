import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "db");
const OVERPASS_CACHE_PATH = path.join(DATA_DIR, "overpass-cache.json");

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

export function getHeuristicAmenities(stationName, address = "") {
  const text = `${stationName} ${address}`.toLowerCase();
  const tags = [];

  if (/hotel|resort|inn|guest\s*house/i.test(text)) tags.push("inferred:hotel");
  if (/restaurant|dhaba|food\s*court|diner/i.test(text)) tags.push("inferred:restaurant");
  if (/cafe|coffee|tea/i.test(text)) tags.push("inferred:cafe");

  return tags;
}

function mapOsmCategory(tags) {
  if (!tags) return null;
  if (tags.tourism && /hotel|guest_house|motel|resort/i.test(tags.tourism)) return "hotel";
  if (tags.amenity && /restaurant|fast_food|food_court/i.test(tags.amenity)) return "restaurant";
  if (tags.amenity === "cafe") return "cafe";
  return null;
}

async function fetchOverpassBatch(stationsBatch) {
  const clauses = stationsBatch
    .map(
      (s) => `
    nwr(around:300,${s.lat},${s.lng})[tourism~"hotel|guest_house|motel|resort"];
    nwr(around:300,${s.lat},${s.lng})[amenity~"restaurant|fast_food|food_court|cafe"];
  `,
    )
    .join("\n");

  const query = `[out:json][timeout:15];(${clauses});out center;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) EV-Charging-App/1.0",
    },
    body: "data=" + encodeURIComponent(query),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
  const data = await res.json();
  return data.elements || [];
}

export async function computeAmenityTagsForStations(stations) {
  if (fs.existsSync(OVERPASS_CACHE_PATH)) {
    console.log("Loading amenity data from disk cache (overpass-cache.json)...");
    try {
      const cached = JSON.parse(fs.readFileSync(OVERPASS_CACHE_PATH, "utf-8"));
      return stations.map((s) => ({
        ...s,
        amenityTags: cached[s.externalId || s.id] ?? getHeuristicAmenities(s.name, s.address),
      }));
    } catch (err) {
      console.warn("Failed to read overpass cache, re-querying:", err.message);
    }
  }

  console.log(`Computing amenity tags for ${stations.length} stations via Overpass API...`);
  const resultMap = {};
  const BATCH_SIZE = 40;
  let consecutiveFailures = 0;

  for (let i = 0; i < stations.length; i += BATCH_SIZE) {
    const batch = stations.slice(i, i + BATCH_SIZE);
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;
    const totalBatches = Math.ceil(stations.length / BATCH_SIZE);

    let elements = [];
    if (consecutiveFailures >= 3) {
      // Overpass is unreachable or blocking, use heuristic fallbacks directly
      for (const station of batch) {
        resultMap[station.externalId || station.id] = getHeuristicAmenities(
          station.name,
          station.address,
        );
      }
      continue;
    }

    console.log(`Overpass batch ${batchNum}/${totalBatches} (${batch.length} stations)...`);
    try {
      elements = await fetchOverpassBatch(batch);
      consecutiveFailures = 0;
      // Brief pause between requests to respect public server limits
      await new Promise((r) => setTimeout(r, 1000));
    } catch (err) {
      consecutiveFailures++;
      console.warn(
        `Overpass batch ${batchNum} failed (${err.message}). Using heuristic fallbacks.`,
      );
      if (consecutiveFailures >= 3) {
        console.warn(
          "Overpass API unavailable/rate-limited. Switching to fast heuristic fallbacks for remaining stations.",
        );
      }
    }

    for (const station of batch) {
      const tagSet = new Set();

      for (const el of elements) {
        const elLat = el.lat ?? el.center?.lat;
        const elLng = el.lon ?? el.center?.lon;
        if (elLat == null || elLng == null) continue;

        const category = mapOsmCategory(el.tags);
        if (!category) continue;

        const dist = getDistanceMeters(station.lat, station.lng, elLat, elLng);
        if (dist <= 50) {
          tagSet.add(`onsite:${category}`);
        } else if (dist <= 300) {
          tagSet.add(`nearby:${category}`);
        }
      }

      let tags = Array.from(tagSet);
      if (tags.length === 0) {
        tags = getHeuristicAmenities(station.name, station.address);
      }

      resultMap[station.externalId || station.id] = tags;
    }
  }

  try {
    fs.writeFileSync(OVERPASS_CACHE_PATH, JSON.stringify(resultMap, null, 2));
    console.log("Saved Overpass amenity cache to disk.");
  } catch (err) {
    console.warn("Could not save Overpass cache:", err.message);
  }

  return stations.map((s) => ({
    ...s,
    amenityTags: resultMap[s.externalId || s.id] ?? getHeuristicAmenities(s.name, s.address),
  }));
}
