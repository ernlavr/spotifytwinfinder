// Twin matching.
//
// Every profile has two halves:
//   self – facts about the person (where they are, age, star sign, ...)
//   twin – the clues Spotify Wrapped showed them about their audio twin
//
// If A and B are each other's Spotify twin, then
//   A.twin should describe B.self   (forward)
//   B.twin should describe A.self   (reverse)
//   A.twin and B.twin share the same "How you're connected" story (shared)
//
// Each agreeing field adds evidence (in bits: roughly log2 of how rare the
// coincidence is), each contradicting field removes some. The total is turned
// into a confidence that this candidate is *the* twin among everyone in the
// database.

import { normalizeName } from './normalize.js';
import { parsePlace } from './geo.js';
import { distanceKm, levenshtein } from './gazetteer.js';

// Kept for callers/tests: city key + canonical country (or '').
export function splitPlace(place) {
  const p = parsePlace(place);
  return { city: p.city, country: p.country ?? '' };
}

const has = (v) => v !== undefined && v !== null && v !== '';

// --- per-field comparisons. Each returns { status, bits } or null if not comparable.

// Spotify only says the twin is *close to* a city, and people describe their own
// location in many ways ("Round Rock, TX" for a clue of "Austin, United States").
// Both are looked up in a world city list and compared by distance; without
// coordinates we fall back to names. Only clearly different countries count
// against a match, and a state is never mistaken for a country.
function minDistance(a, b) {
  let best = Infinity;
  for (const p of a) for (const q of b) best = Math.min(best, distanceKm(p, q));
  return best;
}

function comparePlace(clue, actual) {
  if (!has(clue) || !has(actual)) return null;
  const a = parsePlace(clue, { cityFirst: true }); // Spotify's "close to <City, Country>"
  const b = parsePlace(actual);
  const d = a.points.length && b.points.length ? minDistance(a.points, b.points) : null;
  if (d !== null && d <= 30) return { status: 'match', bits: 10 };
  // Same city name: a match unless both people actually wrote different countries
  // (a guessed country, e.g. for a cut-off clue like "Birmingham,", doesn't count).
  const statedConflict = a.countryGiven && b.countryGiven && a.country !== b.country;
  if (a.city && a.city === b.city && !statedConflict) return { status: 'match', bits: 10 };
  if (d !== null && d <= 80) return { status: 'close', bits: 6 }; // suburb or nearby town
  if (a.country && b.country && a.country !== b.country) {
    return { status: 'mismatch', bits: a.countryGiven && b.countryGiven ? -10 : -4 }; // a guessed country is weaker evidence
  }
  if (a.region && b.region && a.region === b.region) return { status: 'close', bits: 4 }; // same state/province
  if (a.country && a.country === b.country) return { status: 'close', bits: 2 };
  return { status: 'unknown', bits: 0 };
}

function compareAge(clue, actual) {
  if (!has(clue) || !has(actual)) return null;
  const d = Math.abs(clue - actual);
  if (d === 0) return { status: 'match', bits: 5 };
  if (d === 1) return { status: 'close', bits: 2 }; // birthday since Wrapped was made
  return { status: 'mismatch', bits: -8 };
}

function compareExact(bitsMatch, bitsMismatch) {
  return (clue, actual) => {
    if (!has(clue) || !has(actual)) return null;
    return normalizeName(clue) === normalizeName(actual)
      ? { status: 'match', bits: bitsMatch }
      : { status: 'mismatch', bits: bitsMismatch };
  };
}

function compareJoined(clue, actual) {
  if (!has(clue) || !has(actual)) return null;
  if (clue === actual) return { status: 'match', bits: 7 };
  if (clue.slice(0, 4) === actual.slice(0, 4)) return { status: 'close', bits: 1.5 };
  return { status: 'mismatch', bits: -6 };
}

// One key per artist spelling: "| Prevail" (OCR for "I Prevail"), "$uicideBoy$" =
// "Suicideboy$", "HUNTR/X" = "Huntrx", "J Balvin" = "JBalvin",
// "Florence + The Machine" = "Florence and the Machine".
export function artistKey(name) {
  const s = String(name ?? '')
    .replace(/^\s*\|\s+/, 'I ')
    .replace(/\$/g, 's')
    .replace(/\+/g, ' and ')
    .replace(/[\/\\]/g, '');
  return normalizeName(s).replace(/ /g, '');
}

// Every results page compares one person with everyone, so the work per pair
// has to stay tiny: keys are worked out once per artist list (profiles in the
// in-memory list keep the same objects between requests) and typo checks are
// remembered per pair of names.
const listKeys = new WeakMap();
export function artistKeys(list) {
  let keys = listKeys.get(list);
  if (!keys) {
    keys = [...new Set(list.map(artistKey).filter(Boolean))];
    listKeys.set(list, keys);
  }
  return keys;
}

const typoPairs = new Map(); // name -> Map<other name, one typo apart?>
let typoPairCount = 0;
export function sameArtist(a, b) { // "Huntrix" = "Huntrx"
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false;
  let row = typoPairs.get(a);
  if (!row) {
    if (typoPairCount > 200_000) { typoPairs.clear(); typoPairCount = 0; }
    typoPairs.set(a, (row = new Map()));
  }
  let hit = row.get(b);
  if (hit === undefined) {
    hit = levenshtein(a, b, 1) <= 1;
    row.set(b, hit);
    typoPairCount++;
  }
  return hit;
}

function compareArtists(a, b) {
  if (!a?.length || !b?.length) return null;
  const ka = artistKeys(a);
  const kb = artistKeys(b);
  let overlap = 0;
  for (const x of ka) if (kb.some((y) => sameArtist(x, y))) overlap++;
  if (overlap >= 2) return { status: 'match', bits: 14 };
  if (overlap === 1) return { status: 'close', bits: 5 };
  return { status: 'mismatch', bits: -8 };
}

// "Hip Hop" = "hip-hop" = "HipHop"; "R&B" = "RnB".
const genreKeys = new Map();
export function genreKey(g) {
  let k = genreKeys.get(g);
  if (k === undefined) {
    if (genreKeys.size > 10_000) genreKeys.clear();
    k = normalizeName(g).replace(/\br (and|n) b\b|\brnb\b/g, 'rnb').replace(/ /g, '');
    genreKeys.set(g, k);
  }
  return k;
}
function compareGenre(a, b) {
  if (!has(a) || !has(b)) return null;
  return genreKey(a) === genreKey(b) ? { status: 'match', bits: 5 } : { status: 'mismatch', bits: -4 };
}

function comparePercent(a, b) {
  if (!has(a) || !has(b)) return null;
  return Number(a) === Number(b) ? { status: 'match', bits: 2 } : { status: 'mismatch', bits: -2 };
}

const PERSON_FIELDS = [
  ['place', 'Location', comparePlace],
  ['age', 'Age', compareAge],
  ['starSign', 'Star sign', compareExact(3.5, -8)],
  ['joined', 'Joined Spotify', compareJoined],
  ['listens', 'Usually listens', compareExact(2, -1)],
];

const SHARED_FIELDS = [
  ['artists', 'Connecting artists', compareArtists],
  ['genre', 'Shared top genre', compareGenre],
  ['topPercent', 'Top % of listeners', comparePercent],
];

// Compare from `me`'s point of view. Symmetric in total bits.
// `withChecks: false` skips the per-field list (used when scanning everyone).
export function compareProfiles(me, other, { withChecks = true } = {}) {
  const checks = withChecks ? [] : null;
  let bits = 0;
  const add = (side, key, label, result) => {
    if (!result) return;
    bits += result.bits;
    if (checks) checks.push({ side, field: key, label, status: result.status });
  };

  for (const [key, label, fn] of PERSON_FIELDS) {
    add('theirs', key, label, fn(me.twin?.[key], other.self?.[key])); // my clues vs them
  }
  for (const [key, label, fn] of PERSON_FIELDS) {
    add('mine', key, label, fn(other.twin?.[key], me.self?.[key])); // their clues vs me
  }
  for (const [key, label, fn] of SHARED_FIELDS) {
    add('shared', key, label, fn(me.twin?.[key], other.twin?.[key]));
  }
  return { bits, checks };
}

// Probability that `other` is the twin, assuming one of the N people in the
// database is, and a random non-twin matches each field by chance.
export function confidence(bits, poolSize) {
  const others = Math.max(1, poolSize - 1);
  const p = 1 / (1 + others * 2 ** -bits);
  return Math.min(0.99, p);
}

export function labelFor(conf) {
  if (conf >= 0.95) return 'Almost certainly your twin';
  if (conf >= 0.75) return 'Very likely your twin';
  if (conf >= 0.4) return 'Possibly your twin';
  return 'Long shot';
}

export const MIN_BITS = 6;

export function findCandidates(me, everyone, { limit = 5, always = new Set() } = {}) {
  const N = everyone.length;
  // Score everyone cheaply, then build the full check list only for those shown.
  const kept = [];
  for (const o of everyone) {
    if (o.id === me.id) continue;
    const { bits } = compareProfiles(me, o, { withChecks: false });
    if (bits >= MIN_BITS || always.has(o.id)) kept.push({ o, bits });
  }
  kept.sort((a, b) => b.bits - a.bits);
  return kept.slice(0, Math.max(limit, always.size)).map(({ o, bits }) => {
    const conf = confidence(bits, N);
    return { profile: o, bits, confidence: conf, label: labelFor(conf), checks: compareProfiles(me, o).checks };
  });
}
