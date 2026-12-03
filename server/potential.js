// "Potential matches": pairs who would each see the other as their likely twin
// ("Very likely" or better) but haven't both confirmed yet.
//
// Checking every pair grows with the square of the pool, so only people who
// share a connecting artist are compared (twins see the same "How you're
// connected" screen), plus everyone with no artists entered.

import { compareProfiles, confidence } from './twins.js';
import { buildTasteIndex } from './taste.js';

export const LIKELY = 0.75;

export function countPotentialPairs(profiles, twinPairs, index) {
  const steps = potentialPairSteps(profiles, twinPairs, index);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

// Same count, pausing (yield) every `every` people so the server can answer
// requests in between; the return value is the count.
export function* potentialPairSteps(profiles, twinPairs = new Set(), index = buildTasteIndex(profiles), every = 50) {
  const people = index.people; // may be a few minutes older than `profiles`; use its own list
  const N = people.length;
  const noArtists = [];
  people.forEach((p, i) => { if (!p.artists.length) noArtists.push(i); });
  const top = new Array(N).fill(null); // best { j, bits } per person
  const seenBy = new Int32Array(N).fill(-1);
  const consider = (i, j) => {
    if (j <= i || seenBy[j] === i) return; // each pair once (the score is symmetric)
    seenBy[j] = i;
    const { bits } = compareProfiles(people[i].profile, people[j].profile, { withChecks: false });
    if (!top[i] || bits > top[i].bits) top[i] = { j, bits };
    if (!top[j] || bits > top[j].bits) top[j] = { j: i, bits };
  };
  for (let i = 0; i < N; i++) {
    if (i % every === 0) yield;
    if (!people[i].artists.length) {
      for (let j = i + 1; j < N; j++) consider(i, j);
      continue;
    }
    for (const a of people[i].artists) for (const j of index.byArtist.get(a)) consider(i, j);
    for (const j of noArtists) consider(i, j);
  }
  let pairs = 0;
  for (let i = 0; i < N; i++) {
    const t = top[i];
    if (!t || t.j < i || top[t.j]?.j !== i || confidence(t.bits, N) < LIKELY) continue;
    if (twinPairs.has(`${people[i].profile.id}|${people[t.j].profile.id}`)) continue;
    pairs++;
  }
  return pairs;
}
