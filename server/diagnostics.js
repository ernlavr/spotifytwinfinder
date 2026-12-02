// Admin-only health report for the matching. Aggregates only: no names,
// contacts or individual profiles leave this function, and any text bucket
// with fewer than 3 people is dropped.

import { compareProfiles, MIN_BITS } from './twins.js';
import { parsePlace } from './geo.js';
import { buildTasteIndex, countPossibleMatches } from './taste.js';

const TWIN_FIELDS = ['place', 'age', 'starSign', 'joined', 'listens', 'artists', 'genre', 'topPercent', 'song'];
const SELF_FIELDS = ['place', 'age', 'starSign', 'joined', 'listens'];

const pct = (n, total) => (total ? Math.round((n / total) * 1000) / 10 : 0);

function topTails(places, min = 3, limit = 25) {
  // What follows the last comma ("Texas", "United States", "TX"...), to see the formats in use.
  const counts = new Map();
  for (const p of places) {
    const s = String(p ?? '');
    const i = s.lastIndexOf(',');
    const tail = i === -1 ? '(no comma)' : s.slice(i + 1).trim() || '(empty)';
    counts.set(tail, (counts.get(tail) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1]).slice(0, limit)
    .map(([tail, count]) => ({ tail, count }));
}

export function computeDiagnostics(db, { sampleSize = Infinity } = {}) {
  const profiles = db.allProfiles();
  const total = profiles.length;
  const filled = (half, fields) => Object.fromEntries(fields.map((f) => {
    const n = profiles.filter((p) => {
      const v = p[half]?.[f];
      return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== '';
    }).length;
    return [f, { count: n, pct: pct(n, total) }];
  }));

  const resolved = (half) => {
    const n = profiles.filter((p) => parsePlace(p[half]?.place).country).length;
    return { count: n, pct: pct(n, total) };
  };

  // Best candidate per person, using the live algorithm, over every pair. That
  // grows with the square of the pool (12M pairs at 3,500 people), so the server
  // runs this in a worker thread (diagnostics-worker.js). `sampleSize` can limit
  // it to a random subset of people for quick local checks.
  const buckets = { 'below 0': 0, '0-6': 0, '6-12': 0, '12-20': 0, '20-30': 0, '30+': 0 };
  const statusCounts = {};
  let withCandidate = 0;
  const best = new Map();
  const sample = profiles.length > sampleSize
    ? [...profiles].sort(() => Math.random() - 0.5).slice(0, sampleSize)
    : profiles;
  for (const me of sample) {
    let top = null;
    for (const other of profiles) {
      if (other.id === me.id) continue;
      const r = compareProfiles(me, other, { withChecks: false });
      if (!top || r.bits > top.bits) top = { id: other.id, other, bits: r.bits };
    }
    if (!top) continue;
    top.checks = compareProfiles(me, top.other).checks;
    best.set(me.id, top);
    const b = top.bits;
    buckets[b < 0 ? 'below 0' : b < 6 ? '0-6' : b < 12 ? '6-12' : b < 20 ? '12-20' : b < 30 ? '20-30' : '30+']++;
    if (b >= MIN_BITS) {
      withCandidate++;
      for (const c of top.checks) {
        const k = `${c.side}.${c.field}`;
        statusCounts[k] ??= { match: 0, close: 0, mismatch: 0, unknown: 0 };
        statusCounts[k][c.status]++;
      }
    }
  }
  // Pairs that are each other's best candidate with strong evidence.
  let mutualBestStrong = 0;
  for (const [id, top] of best) {
    if (top.bits >= 20 && best.get(top.id)?.id === id && id < top.id) mutualBestStrong++;
  }

  const requests = db.raw.prepare('SELECT COUNT(*) AS n FROM twin_requests').get().n;
  const createdLast24h = db.raw.prepare("SELECT COUNT(*) AS n FROM twin_profiles WHERE created_at > datetime('now', '-1 day')").get().n;

  return {
    total,
    createdLast24h,
    twinClueFilled: filled('twin', TWIN_FIELDS),
    selfFilled: filled('self', SELF_FIELDS),
    countryResolved: { self: resolved('self'), twin: resolved('twin') },
    placeFormats: { self: topTails(profiles.map((p) => p.self?.place)), twin: topTails(profiles.map((p) => p.twin?.place)) },
    peopleCompared: sample.length, // the best-candidate figures below cover this many people (everyone by default)
    bestCandidateBits: buckets,
    peopleWithAShownCandidate: { count: withCandidate, pct: pct(withCandidate, sample.length) },
    checkResultsForShownCandidates: statusCounts,
    mutualBestStrongPairs: mutualBestStrong,
    twinRequests: { total: requests, confirmedPairs: db.countMutualPairs() },
    shares: db.shareStats(),
    musicFriends: {
      open: db.tasteOpenIds().size,
      requests: db.countFriendRequests(),
      connectedPairs: db.countFriendPairs(),
      ...(() => {
        const index = buildTasteIndex(db.allProfiles());
        const twins = db.twinPairs();
        return {
          possibleMatches: countPossibleMatches(index, twins), // both artists, or one + same genre
          shareBothArtists: countPossibleMatches(index, twins, { bothArtists: true }),
        };
      })(),
    },
  };
}
