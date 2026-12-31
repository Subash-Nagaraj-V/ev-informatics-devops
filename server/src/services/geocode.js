const GEOCODER_URL = (
  process.env.GEOCODER_URL || "https://nominatim.openstreetmap.org/search"
).replace(/\/+$/, "");
// Nominatim's usage policy requires a descriptive User-Agent identifying the
// application — browsers refuse to let client-side JS set this header at
// all, which is exactly why this call lives on the server instead of being
// made directly from the Trip Planner's UI.
const CONTACT_EMAIL = (process.env.NOMINATIM_CONTACT_EMAIL || "").trim();
const USER_AGENT = CONTACT_EMAIL
  ? `ev-informatics-india/1.0 (student project; contact: ${CONTACT_EMAIL})`
  : "ev-informatics-india/1.0 (student project)";
if (!CONTACT_EMAIL) {
  console.warn(
    "NOMINATIM_CONTACT_EMAIL is not set. Set it so Nominatim can reach you if your usage causes problems.",
  );
}

// Nominatim's policy caps public usage at ~1 request/second and asks
// callers to cache results rather than re-request the same query.
const MIN_REQUEST_INTERVAL_MS = 1100;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const LATIN_LETTER_RE = /\p{Script=Latin}/u;

const cache = new Map();
let lastRequestAt = 0;

async function throttle() {
  const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
}

// Qualifier appended to the primary name when a result IS an administrative
// area rather than a settlement — otherwise a district and the city inside
// it can produce the exact same-looking label (see comment below).
const TYPE_QUALIFIER = {
  state: "State",
  state_district: "District",
  county: "District",
};

// A Trip Planner start/destination should be a place you can actually drive
// to and arrive at — a settlement or an administrative area (city, district,
// state, ...). Nominatim's plain text search also matches unrelated POIs
// with the same name (a railway station, a shop) that can rank above the
// real place by "importance" — e.g. searching "Balasore" returns a railway
// station ahead of the town itself. Filtering to this allowlist keeps only
// place types that make sense as a route endpoint.
const ALLOWED_ADDRESS_TYPES = new Set([
  "city",
  "town",
  "village",
  "hamlet",
  "suburb",
  "quarter",
  "municipality",
  "city_district",
  "borough",
  "isolated_dwelling",
  "state_district",
  "county",
  "state",
  "region",
  "union_territory",
]);

// Settlement-type results rank ahead of same-named administrative regions
// (state/district/union_territory) below — otherwise a query like
// "Puducherry" or "Vellore" can surface the whole state/district as the
// top (or only) suggestion, and picking it silently routes a trip to that
// region's boundary centroid instead of the actual city, producing a wildly
// wrong distance with no indication anything is off. Administrative areas
// are still valid, selectable results (e.g. for "Kerala" or "The Nilgiris")
// — they just sort after any settlement that shares relevance for the query.
const SETTLEMENT_TYPES = new Set([
  "city",
  "town",
  "village",
  "hamlet",
  "suburb",
  "quarter",
  "municipality",
  "city_district",
  "borough",
  "isolated_dwelling",
]);

// Nominatim's plain free-text search ranks an exact name match (a tiny
// hamlet literally named "Ban") above a prefix match against a much larger,
// more likely-intended place ("Bangalore") — searching "ban" or "ben" never
// surfaces Bangalore/Bengaluru at all, at any result depth, because
// Nominatim's own candidate set for that query doesn't include it. This list
// of major, commonly-searched Indian cities (including old/renamed variants)
// lets us detect that intent ourselves — a short prefix or a typo close to
// one of these runs an additional, corrected Nominatim query for the real
// city name, rather than relying on Nominatim to guess it from a 3-letter or
// misspelled query alone.
const MAJOR_INDIAN_CITIES = [
  "Mumbai",
  "Bombay",
  "Delhi",
  "New Delhi",
  "Bengaluru",
  "Bangalore",
  "Hyderabad",
  "Ahmedabad",
  "Chennai",
  "Madras",
  "Kolkata",
  "Calcutta",
  "Surat",
  "Pune",
  "Poona",
  "Jaipur",
  "Lucknow",
  "Kanpur",
  "Nagpur",
  "Indore",
  "Thane",
  "Bhopal",
  "Visakhapatnam",
  "Vizag",
  "Vadodara",
  "Baroda",
  "Ghaziabad",
  "Ludhiana",
  "Agra",
  "Nashik",
  "Faridabad",
  "Meerut",
  "Rajkot",
  "Kalyan",
  "Vasai",
  "Varanasi",
  "Banaras",
  "Srinagar",
  "Aurangabad",
  "Dhanbad",
  "Amritsar",
  "Navi Mumbai",
  "Allahabad",
  "Prayagraj",
  "Howrah",
  "Ranchi",
  "Gwalior",
  "Jabalpur",
  "Coimbatore",
  "Vijayawada",
  "Jodhpur",
  "Madurai",
  "Raipur",
  "Kota",
  "Guwahati",
  "Chandigarh",
  "Solapur",
  "Hubli",
  "Hubballi",
  "Mysore",
  "Mysuru",
  "Tiruchirappalli",
  "Trichy",
  "Bareilly",
  "Aligarh",
  "Tiruppur",
  "Gurgaon",
  "Gurugram",
  "Moradabad",
  "Jalandhar",
  "Bhubaneswar",
  "Salem",
  "Warangal",
  "Guntur",
  "Bhiwandi",
  "Saharanpur",
  "Gorakhpur",
  "Bikaner",
  "Amravati",
  "Noida",
  "Jamshedpur",
  "Bhilai",
  "Cuttack",
  "Firozabad",
  "Kochi",
  "Cochin",
  "Nellore",
  "Bhavnagar",
  "Dehradun",
  "Durgapur",
  "Asansol",
  "Rourkela",
  "Nanded",
  "Kolhapur",
  "Ajmer",
  "Akola",
  "Gulbarga",
  "Kalaburagi",
  "Jamnagar",
  "Ujjain",
  "Loni",
  "Siliguri",
  "Jhansi",
  "Ulhasnagar",
  "Jammu",
  "Sangli",
  "Mangalore",
  "Mangaluru",
  "Erode",
  "Belgaum",
  "Belagavi",
  "Ambattur",
  "Tirunelveli",
  "Malegaon",
  "Gaya",
  "Jalgaon",
  "Udaipur",
  "Maheshtala",
  "Tirupati",
  "Davanagere",
  "Kozhikode",
  "Calicut",
  "Akbarpur",
  "Kurnool",
  "Rajpur Sonarpur",
  "Rajahmundry",
  "Bokaro",
  "South Dumdum",
  "Bellary",
  "Ballari",
  "Patiala",
  "Gopalpur",
  "Agartala",
  "Bhagalpur",
  "Muzaffarnagar",
  "Bhatpara",
  "Panihati",
  "Latur",
  "Dhule",
  "Rohtak",
  "Korba",
  "Bhilwara",
  "Berhampur",
  "Muzaffarpur",
  "Ahmednagar",
  "Mathura",
  "Kollam",
  "Avadi",
  "Kadapa",
  "Kamarhati",
  "Sambalpur",
  "Bilaspur",
  "Shahjahanpur",
  "Satara",
  "Bijapur",
  "Vijayapura",
  "Rampur",
  "Shimoga",
  "Shivamogga",
  "Chandrapur",
  "Junagadh",
  "Thrissur",
  "Alwar",
  "Bardhaman",
  "Kulti",
  "Kakinada",
  "Nizamabad",
  "Parbhani",
  "Tumkur",
  "Tumakuru",
  "Khammam",
  "Ozhukarai",
  "Bihar Sharif",
  "Panipat",
  "Darbhanga",
  "Bally",
  "Aizawl",
  "Dewas",
  "Ichalkaranji",
  "Karnal",
  "Bathinda",
  "Jalna",
  "Eluru",
  "Kirari Suleman Nagar",
  "Barabanki",
  "Purnia",
  "Satna",
  "Mau",
  "Sonipat",
  "Farrukhabad",
  "Sagar",
  "Rourkela",
  "Durg",
  "Imphal",
  "Ratlam",
  "Hapur",
  "Arrah",
  "Anantapur",
  "Karimnagar",
  "Etawah",
  "Ambernath",
  "North Dumdum",
  "Bharatpur",
  "Begusarai",
  "New Delhi",
  "Gandhidham",
  "Baranagar",
  "Tiruvottiyur",
  "Puducherry",
  "Pondicherry",
  "Sikar",
  "Thoothukudi",
  "Tuticorin",
  "Rewa",
  "Mirzapur",
  "Raichur",
  "Pali",
  "Ramagundam",
  "Haridwar",
  "Vijayanagaram",
  "Katihar",
  "Nagarcoil",
  "Sri Ganganagar",
  "Karawal Nagar",
  "Mango",
  "Thanjavur",
  "Bulandshahr",
  "Uluberia",
  "Murwara",
  "Sambhal",
  "Singrauli",
  "Nadiad",
  "Secunderabad",
  "Naihati",
  "Yamunanagar",
  "Bidhannagar",
  "Pallavaram",
  "Bidar",
  "Munger",
  "Panchkula",
  "Burhanpur",
  "Raurkela Industrial Township",
  "Kharagpur",
  "Dindigul",
  "Gandhinagar",
  "Hospet",
  "Hosapete",
  "Nangloi Jat",
  "Malda",
  "Ongole",
  "Deoghar",
  "Chapra",
  "Haldia",
  "Khandwa",
  "Nandyal",
  "Morena",
  "Amroha",
  "Anand",
  "Bhind",
  "Bhalswa Jahangir Pur",
  "Madhyamgram",
  "Bhiwani",
  "Berhampore",
  "Ambala",
  "Morbi",
  "Fatehpur",
  "Rae Bareli",
  "Khora, Ghaziabad",
  "Bhusawal",
  "Orai",
  "Bahraich",
  "Vellore",
  "Mahesana",
  "Sambalpur",
  "Raiganj",
  "Sirsa",
  "Danapur",
  "Serampore",
  "Sultan Pur Majra",
  "Guna",
  "Jaunpur",
  "Panvel",
  "Shivpuri",
  "Surendranagar Dudhrej",
  "Unnao",
  "Chinsurah",
  "Alappuzha",
  "Kottayam",
  "Machilipatnam",
  "Shimla",
  "Adoni",
  "Udupi",
  "Katni",
  "Sambhajinagar",
  "Guntakal",
  "Motihari",
  "Dharmavaram",
  "Gudivada",
  "Phagwara",
  "Rajnandgaon",
  "Sirsa",
  "Kishanganj",
  "Nokha",
  "Bagaha",
  "Baleshwar",
  "Palakkad",
  "Palghat",
  "Adityapur",
  "Bhimavaram",
  "Malerkotla",
  "Baharampur",
  "Ballia",
  "Puri",
  "Nalgonda",
  "Vidisha",
  "Bahadurgarh",
  "Ambikapur",
  "Buxar",
  "Modinagar",
  "Panaji",
  "Panjim",
  "Itanagar",
  "Kavali",
  "Tadepalligudem",
  "Amaravati",
  "Chittoor",
  "Hindupur",
  "Machilipatnam",
  "Proddatur",
  "Naidupet",
  "Bapatla",
  "Narasaraopet",
  "Tenali",
  "Chilakaluripet",
  "Markapur",
  "Ongole",
  "Kadiri",
  "Kohima",
  "Dimapur",
  "Shillong",
  "Gangtok",
  "Aizawl",
  "Kavaratti",
  "Silvassa",
  "Daman",
  "Diu",
  "Leh",
  "Kargil",
  "Port Blair",
];

const COMBINING_MARKS_RE = new RegExp("[\\u0300-\\u036f]", "g");

function normalizeForCompare(s) {
  return s
    .normalize("NFD")
    .replace(COMBINING_MARKS_RE, "") // strip combining accents/diacritics
    .toLowerCase()
    .trim();
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

// India place names commonly appear under multiple transliterations of the
// same underlying word (e.g. "Tiruchirappalli" vs "Tiruchchirāppalli" — a
// district named after its headquarters city, tagged in OSM with a slightly
// different romanization). A plain string-equality check misses these, so
// two fuzzy-equivalent segments would both show up in a "disambiguating"
// label — which reads as a confusing duplicate rather than useful context.
function isSamePlace(a, b) {
  const na = normalizeForCompare(a);
  const nb = normalizeForCompare(b);
  if (na === nb) return true;
  const maxLen = Math.max(na.length, nb.length);
  if (maxLen === 0) return true;
  return levenshtein(na, nb) / maxLen <= 0.3;
}

const MAX_FUZZY_CITY_MATCHES = 3;

/**
 * Finds major cities that the query is either a prefix of ("ban" -> Bangalore)
 * or a close typo of ("banglaore" -> Bangalore), so the caller can run an
 * additional, corrected Nominatim query for the city the user most likely
 * meant. Prefix matching alone doesn't cover typos (very different lengths
 * defeat the edit-distance check below), and edit-distance alone doesn't
 * cover short prefixes (too different in length to be "close") — both checks
 * are needed to cover both cases.
 */
function findFuzzyCityMatches(query) {
  const q = normalizeForCompare(query);
  if (q.length < 3) return [];

  const matches = [];
  for (const city of MAJOR_INDIAN_CITIES) {
    const normalizedCity = normalizeForCompare(city);
    const isPrefixMatch = normalizedCity.startsWith(q);
    // Edit distance only means something when the two strings are close in
    // length to begin with — skip it for short queries so e.g. "ban" isn't
    // compared letter-for-letter against a much longer city name.
    const isTypoMatch = q.length >= 5 && isSamePlace(q, normalizedCity);
    if (isPrefixMatch || isTypoMatch) matches.push(city);
    if (matches.length >= MAX_FUZZY_CITY_MATCHES) break;
  }
  return matches;
}

async function fetchNominatim(query) {
  const url = `${GEOCODER_URL}?q=${encodeURIComponent(query)}&format=json&countrycodes=in&limit=10&addressdetails=1&namedetails=1`;
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Nominatim responded ${res.status}`);
  return res.json();
}

function formatResult(raw) {
  const addr = raw.address || {};
  const nameTags = raw.namedetails || {};
  const readableName = [raw.name, nameTags["name:en"], nameTags["int_name"]].find(
    (n) => n && LATIN_LETTER_RE.test(n),
  );
  // The place's own name must be readable. If it only has a non-Latin name, skip it
  // instead of falling back to a parent area, which would show another place's name
  // at this place's coordinates.
  if (raw.name && !readableName) return null;

  let primary =
    readableName ||
    addr.city ||
    addr.town ||
    addr.village ||
    addr.county ||
    addr.state ||
    raw.display_name.split(",")[0].trim();

  const qualifier = TYPE_QUALIFIER[raw.addresstype];
  if (qualifier && !primary.toLowerCase().includes(qualifier.toLowerCase())) {
    primary = `${primary} ${qualifier}`;
  }

  // Build disambiguating context from Nominatim's structured address fields
  // rather than parsing display_name, then drop any segment that's a
  // fuzzy-duplicate of the primary name or an already-added segment.
  const included = [primary, raw.name || ""];
  const secondaryParts = [];
  for (const part of [addr.state_district, addr.county, addr.state]) {
    if (!part) continue;
    if (included.some((existing) => isSamePlace(existing, part))) continue;
    included.push(part);
    secondaryParts.push(part);
  }
  const secondary = secondaryParts.slice(0, 2).join(", ");

  return {
    label: secondary ? `${primary}, ${secondary}` : primary,
    lat: parseFloat(raw.lat),
    lng: parseFloat(raw.lon),
    type: raw.addresstype || raw.type || null,
  };
}

const RESULTS_LIMIT = 5;

const CITY_SUGGESTIONS = [
  { name: "Mumbai", state: "Maharashtra", lat: 19.076, lng: 72.8777, aliases: ["Bombay"] },
  { name: "Delhi", state: "Delhi", lat: 28.6139, lng: 77.209, aliases: ["New Delhi"] },
  { name: "Bengaluru", state: "Karnataka", lat: 12.9716, lng: 77.5946, aliases: ["Bangalore"] },
  { name: "Hyderabad", state: "Telangana", lat: 17.385, lng: 78.4867, aliases: [] },
  { name: "Ahmedabad", state: "Gujarat", lat: 23.0225, lng: 72.5714, aliases: [] },
  { name: "Chennai", state: "Tamil Nadu", lat: 13.0827, lng: 80.2707, aliases: ["Madras"] },
  { name: "Kolkata", state: "West Bengal", lat: 22.5726, lng: 88.3639, aliases: ["Calcutta"] },
  { name: "Surat", state: "Gujarat", lat: 21.1702, lng: 72.8311, aliases: [] },
  { name: "Pune", state: "Maharashtra", lat: 18.5204, lng: 73.8567, aliases: ["Poona"] },
  { name: "Jaipur", state: "Rajasthan", lat: 26.9124, lng: 75.7873, aliases: [] },
  { name: "Lucknow", state: "Uttar Pradesh", lat: 26.8467, lng: 80.9462, aliases: [] },
  { name: "Kanpur", state: "Uttar Pradesh", lat: 26.4499, lng: 80.3319, aliases: [] },
  { name: "Nagpur", state: "Maharashtra", lat: 21.1458, lng: 79.0882, aliases: [] },
  { name: "Indore", state: "Madhya Pradesh", lat: 22.7196, lng: 75.8577, aliases: [] },
  { name: "Bhopal", state: "Madhya Pradesh", lat: 23.2599, lng: 77.4126, aliases: [] },
  {
    name: "Visakhapatnam",
    state: "Andhra Pradesh",
    lat: 17.6868,
    lng: 83.2185,
    aliases: ["Vizag"],
  },
  { name: "Vadodara", state: "Gujarat", lat: 22.3072, lng: 73.1812, aliases: ["Baroda"] },
  { name: "Coimbatore", state: "Tamil Nadu", lat: 11.0168, lng: 76.9558, aliases: [] },
  {
    name: "Tiruchirappalli",
    state: "Tamil Nadu",
    lat: 10.7905,
    lng: 78.7047,
    aliases: ["Trichy"],
  },
  { name: "Vellore", state: "Tamil Nadu", lat: 12.9165, lng: 79.1325, aliases: [] },
  { name: "Madurai", state: "Tamil Nadu", lat: 9.9252, lng: 78.1198, aliases: [] },
  { name: "Kochi", state: "Kerala", lat: 9.9312, lng: 76.2673, aliases: ["Cochin"] },
  { name: "Mysuru", state: "Karnataka", lat: 12.2958, lng: 76.6394, aliases: ["Mysore"] },
  { name: "Mangaluru", state: "Karnataka", lat: 12.9141, lng: 74.856, aliases: ["Mangalore"] },
  { name: "Bhubaneswar", state: "Odisha", lat: 20.2961, lng: 85.8245, aliases: [] },
  { name: "Chandigarh", state: "Chandigarh", lat: 30.7333, lng: 76.7794, aliases: [] },
];

export function suggestPlaces(query) {
  const normalizedQuery = normalizeForCompare(query);
  if (!normalizedQuery) return [];

  return CITY_SUGGESTIONS.filter((city) =>
    [city.name, ...city.aliases].some((name) =>
      normalizeForCompare(name).includes(normalizedQuery),
    ),
  )
    .slice(0, RESULTS_LIMIT)
    .map((city) => ({
      label: `${city.name}, ${city.state}`,
      lat: city.lat,
      lng: city.lng,
      type: "city",
    }));
}

/**
 * Geocodes a free-text place query against Nominatim, biased to India, and
 * returns up to 5 disambiguated {label, lat, lng, type} results — covering
 * any real place in the country (city, town, village, district, state...),
 * not a fixed list. Cached in-memory per unique query for a day, and
 * requests are throttled to respect Nominatim's free-tier usage policy.
 */
export async function geocodePlace(query) {
  const key = query.trim().toLowerCase();
  if (!key) return [];

  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.results;

  // A short prefix ("ban") or a typo ("banglaore") of a major city returns
  // nothing (or irrelevant tiny hamlets) from Nominatim's plain free-text
  // search on the raw query alone — see findFuzzyCityMatches for why. Query
  // the corrected city name(s) too and merge them in ahead of the raw
  // query's own results, so the place the user almost certainly meant
  // actually shows up.
  const fuzzyCities = findFuzzyCityMatches(query);
  const queriesToRun = [...new Set([...fuzzyCities, query])];

  const raw = [];
  for (const q of queriesToRun) {
    await throttle();
    raw.push(...(await fetchNominatim(q)));
  }

  const formatted = raw
    .filter((r) => ALLOWED_ADDRESS_TYPES.has(r.addresstype || r.type))
    .map(formatResult)
    .filter((r) => r && Number.isFinite(r.lat) && Number.isFinite(r.lng));

  // Stable sort: settlements first, administrative regions after — preserves
  // Nominatim's own relevance order within each group (Array.sort is stable),
  // just demotes states/districts below any same-named city/town/village.
  formatted.sort(
    (a, b) => (SETTLEMENT_TYPES.has(a.type) ? 0 : 1) - (SETTLEMENT_TYPES.has(b.type) ? 0 : 1),
  );

  // Different OSM boundary relations occasionally represent the same real
  // district (e.g. one tagged state_district, another legacy-tagged
  // county) — both format to an identical label, which just looks like a
  // buggy duplicate in the dropdown. Keep the first (Nominatim's own
  // relevance order is preserved by filter/map above).
  const seenLabels = new Set();
  const results = [];
  for (const r of formatted) {
    if (seenLabels.has(r.label)) continue;
    seenLabels.add(r.label);
    results.push(r);
    if (results.length >= RESULTS_LIMIT) break;
  }

  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key, { results, expiresAt: Date.now() + CACHE_TTL_MS });
  return results;
}
