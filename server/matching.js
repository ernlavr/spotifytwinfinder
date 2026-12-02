import { normalizeName, normalizeTitle, primaryArtist } from './normalize.js';

// How much each part of a Wrapped profile counts toward the twin score.
// Components that one of the two profiles is missing are left out and the
// remaining weights are rescaled.
export const WEIGHTS = { artists: 0.45, tracks: 0.3, genres: 0.15, minutes: 0.1 };

// Your #1 counts more than your #5. Weight decays gently with rank.
const rankWeight = (rank) => 1 / (1 + 0.3 * rank);

function weightedList(items, keyFn) {
  const out = [];
  const seen = new Set();
  items.forEach((item) => {
    const key = keyFn(item);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ key, item, weight: rankWeight(out.length) });
  });
  return out;
}

// Cosine similarity between two rank-weighted lists, using `same` to decide
// whether two entries refer to the same thing.
function rankedCosine(a, b, same) {
  if (!a.length || !b.length) return { score: null, shared: [] };
  let dot = 0;
  const shared = [];
  const usedB = new Set();
  for (const x of a) {
    const j = b.findIndex((y, idx) => !usedB.has(idx) && same(x, y));
    if (j === -1) continue;
    usedB.add(j);
    dot += x.weight * b[j].weight;
    shared.push(x.item);
  }
  const norm = (list) => Math.sqrt(list.reduce((s, x) => s + x.weight ** 2, 0));
  return { score: dot / (norm(a) * norm(b)), shared };
}

// 1.0 for identical minutes, 0 once one person listens 4x as much as the other.
function minutesSimilarity(a, b) {
  if (!a || !b) return null;
  const diff = Math.abs(Math.log(a) - Math.log(b));
  return Math.max(0, 1 - diff / Math.log(4));
}

// Precompute the normalized keys once per profile.
export function prepare(profile) {
  return {
    ...profile,
    _artists: weightedList(profile.artists ?? [], normalizeName),
    _tracks: weightedList(profile.tracks ?? [], (t) => normalizeTitle(t.title)).map((t) => ({
      ...t,
      artistKey: primaryArtist(t.item.artist),
    })),
    _genres: weightedList(profile.genres ?? [], normalizeName),
  };
}

const sameKey = (x, y) => x.key === y.key;
// Same title AND same primary artist. If either side left the artist blank we
// fall back to the title alone.
const sameTrack = (x, y) =>
  x.key === y.key && (!x.artistKey || !y.artistKey || x.artistKey === y.artistKey);

export function compare(a, b) {
  const artists = rankedCosine(a._artists, b._artists, sameKey);
  const tracks = rankedCosine(a._tracks, b._tracks, sameTrack);
  const genres = rankedCosine(a._genres, b._genres, sameKey);
  const minutes = minutesSimilarity(a.minutes, b.minutes);

  const parts = { artists: artists.score, tracks: tracks.score, genres: genres.score, minutes };
  let total = 0;
  let weightSum = 0;
  for (const [name, value] of Object.entries(parts)) {
    if (value === null) continue;
    total += WEIGHTS[name] * value;
    weightSum += WEIGHTS[name];
  }
  const raw = weightSum ? total / weightSum : 0;
  // A raw cosine of 0.25 already means real overlap between two top-5 lists,
  // so the displayed score uses a square-root curve.
  const score = Math.round(100 * Math.sqrt(raw));

  return {
    score,
    label: labelFor(score),
    breakdown: Object.fromEntries(
      Object.entries(parts).map(([k, v]) => [k, v === null ? null : Math.round(v * 100)]),
    ),
    shared: {
      artists: artists.shared,
      tracks: tracks.shared,
      genres: genres.shared,
    },
  };
}

export function labelFor(score) {
  if (score >= 85) return 'Audio Twin';
  if (score >= 65) return 'Musical Sibling';
  if (score >= 40) return 'Kindred Ears';
  if (score >= 15) return 'Distant Cousin';
  return 'Opposite Ends of the Aux';
}

export function findMatches(me, others, limit = 10) {
  const mine = prepare(me);
  return others
    .filter((o) => o.id !== me.id)
    .map((o) => ({ profile: o, ...compare(mine, prepare(o)) }))
    .filter((m) => m.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit);
}
