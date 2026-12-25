// Indian place names are transliterated inconsistently across data sources
// and by users typing from memory — double vs. single consonants
// (Tiruchirappalli/Tiruchirapalli, Puducherry/Poducherry) and full renames
// (Bangalore/Bengaluru, Madras/Chennai). A plain substring search misses both,
// which is why searching a city could silently return far fewer stations than
// actually exist there. This module normalizes both the query and the
// searchable text the same way so those variants line up.

// Groups of names that refer to the same place — old name, new name, common
// short forms. Add to a group; matching is symmetric within it.
const PLACE_ALIAS_GROUPS: string[][] = [
  ["bangalore", "bengaluru"],
  ["bombay", "mumbai"],
  ["madras", "chennai"],
  ["calcutta", "kolkata"],
  ["trichy", "tiruchirappalli", "tiruchirapalli", "tiruchi", "tiruchinapalli"],
  ["pondicherry", "puducherry", "pondichery"],
  ["mysore", "mysuru"],
  ["cochin", "kochi"],
  ["baroda", "vadodara"],
  ["poona", "pune"],
  ["gurgaon", "gurugram"],
  ["simla", "shimla"],
  ["cannanore", "kannur"],
  ["calicut", "kozhikode"],
  ["allahabad", "prayagraj"],
  ["orissa", "odisha"],
  ["ooty", "udhagamandalam", "udagamandalam"],
  ["trivandrum", "thiruvananthapuram"],
  ["vizag", "visakhapatnam", "vishakapatnam"],
  ["belgaum", "belagavi"],
  ["bellary", "ballari"],
  ["hubli", "hubballi"],
  ["mangalore", "mangaluru"],
  ["gulbarga", "kalaburagi"],
  ["bharuch", "broach"],
];

/** Collapses runs of the same letter ("pp" -> "p") so single/double
 * consonant transliteration variants (Tiruchirappalli vs Tiruchirapalli)
 * compare equal. */
function collapseDuplicateLetters(s: string): string {
  return s.replace(/([a-z])\1+/g, "$1");
}

export function normalizeForSearch(s: string): string {
  return collapseDuplicateLetters(s.toLowerCase().trim());
}

/** Given a normalized query, returns every normalized alias term that should
 * also be treated as a match (including the query itself). */
export function expandQueryAliases(normalizedQuery: string): string[] {
  if (!normalizedQuery) return [];
  const terms = new Set([normalizedQuery]);
  for (const group of PLACE_ALIAS_GROUPS) {
    const normalizedGroup = group.map(normalizeForSearch);
    const hit = normalizedGroup.some(
      (name) => name.includes(normalizedQuery) || normalizedQuery.includes(name),
    );
    if (hit) {
      for (const name of normalizedGroup) terms.add(name);
    }
  }
  return [...terms];
}

// A single character is too short to mean anything as a substring check —
// almost every station's combined name/operator/address text contains any
// given letter somewhere, so a 1-character token would match indiscriminately
// (this includes tokens that only end up this short after collapsing repeated
// letters, e.g. a query of "zzz" collapsing to "z"). Below this length, a
// token is dropped rather than treated as a real constraint.
const MIN_TOKEN_LENGTH = 2;

/** True if `haystack` (e.g. a station's name/operator/address, un-normalized)
 * matches the given search query under place-name-aware fuzzy matching.
 *
 * Multi-word queries are matched word-by-word (every word must appear
 * somewhere in the haystack, in any order) rather than as one contiguous
 * phrase — a real station's name/operator/address rarely puts the words a
 * user types in the same order (e.g. "chennai relux hotel" won't appear
 * verbatim anywhere, even though a station matching all three words does
 * exist). Matching whole-phrase-only was the reason short multi-word
 * searches returned few or no results despite real matches existing.
 *
 * Each word is normalized (and alias-collapsed) independently, on its own —
 * not on the full query before splitting — so collapsing doubled letters
 * within one word can't bleed across word boundaries. */
export function matchesPlaceQuery(haystack: string, query: string): boolean {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) return true;

  const normalizedHaystack = normalizeForSearch(haystack);
  const words = trimmedQuery
    .split(/\s+/)
    .map(normalizeForSearch)
    .filter((word) => word.length >= MIN_TOKEN_LENGTH);

  // Every real word was too short to use as a constraint (e.g. a query of
  // only 1-letter tokens, or gibberish that collapses down to nothing
  // meaningful) — fall back to a plain whole-query substring check rather
  // than treating it as an unconstrained match against every station.
  if (words.length === 0) return normalizedHaystack.includes(normalizeForSearch(trimmedQuery));

  return words.every((word) =>
    expandQueryAliases(word).some((term) => normalizedHaystack.includes(term)),
  );
}
